import { resilientFetch, readBodyWithin } from "@/lib/http";
import { logger } from "@/lib/log";
import { normDoi } from "@/lib/canonical/duplicates";
import { asRecord, type CrossrefWork } from "@/lib/crossref/record";

/**
 * Crossref work records by DOI, many per request.
 *
 * A sync asks Crossref several things about the same works (missing journal or
 * abstract, relations, retraction, CRediT roles). Asking per work and per
 * question cost up to ~450 requests and most of a large preview's minute, so the
 * works route is queried once for all of them: `filter=doi:a,doi:b,…` with
 * `select` naming every field the readers in `crossref/record.ts` use.
 *
 * `select` exists on this LIST route only. `/works/<doi>?select=…` answers 400
 * ("This route does not support select", checked live 2026-12-24), so a single
 * record is always fetched whole.
 */

const CROSSREF_API = "https://api.crossref.org/works";
/** A DOI is "10.<registrant>/<suffix>". Reject anything else before building a URL. */
const DOI_RE = /^10\.\d{4,9}\/\S+$/;

/** DOIs per request: 100 take ~4 s against ~3 s for 50 (measured), in a ~4 kB URL. */
export const CROSSREF_BATCH_SIZE = 100;
/** Crossref allows its polite pool 3 list queries at once; one is left to others. */
const BATCH_CONCURRENCY = 2;
const SINGLE_CONCURRENCY = 5;
/** Wall-clock budget of one `load`: nothing further is requested past it. */
export const CROSSREF_LOAD_BUDGET_MS = 30_000;
const TIMEOUT_MS = 12_000;
/**
 * Crossref answers 429, with no `Retry-After`, to a list query it counts as one too
 * many at once, and accepts it a second or two later: 0.4 + 0.8 + 1.6 s of patience.
 */
const RETRIES = 3;
/** A batch of consortium papers can list thousands of authors per work. */
const MAX_BATCH_BYTES = 8_000_000;
const MAX_SINGLE_BYTES = 2_000_000;

const LIGHT_FIELDS =
  "DOI,container-title,volume,issue,page,ISSN,publisher,abstract,relation,updated-by";
const ALL_FIELDS = `${LIGHT_FIELDS},author`;

/**
 * What Crossref said about each DOI: its record, or `null` when Crossref
 * answered and holds none. A DOI Crossref did NOT answer for (outage, budget
 * spent, malformed) is absent, so a caller can tell "nothing there" from
 * "not known" and leave the work to be asked again.
 */
export type CrossrefWorks = ReadonlyMap<string, CrossrefWork | null>;

export interface CrossrefLookup {
  /** The records for `dois`, requesting only those not already asked for. */
  load: (dois: readonly string[]) => Promise<CrossrefWorks>;
}

/** The key a DOI is looked up under, or undefined for a malformed one. */
function crossrefKey(doi: string): string | undefined {
  const bare = normDoi(doi);
  return bare && DOI_RE.test(bare) ? bare : undefined;
}

type Answer = { status: "ok"; message: CrossrefWork } | { status: "refused" | "absent" | "failed" };
type Outcome = Answer | { status: "oversized" };

async function request(url: URL, maxBytes: number): Promise<Outcome> {
  try {
    const res = await resilientFetch(url, {
      next: { revalidate: 86_400 },
      timeoutMs: TIMEOUT_MS,
      retries: RETRIES,
    });
    if (res.status === 404) return { status: "absent" };
    if (res.status === 400 || res.status === 414) return { status: "refused" };
    if (!res.ok) return { status: "failed" };
    const deadline = Date.now() + TIMEOUT_MS;
    const body = await readBodyWithin(res, deadline, maxBytes);
    if (body === undefined) return { status: Date.now() < deadline ? "oversized" : "failed" };
    const message = asRecord(asRecord(JSON.parse(body))?.message);
    return message ? { status: "ok", message } : { status: "failed" };
  } catch (err) {
    logger.warn("crossref.works_fetch_failed", { err });
    return { status: "failed" };
  }
}

function batchUrl(dois: readonly string[], fields: string, mailto: string): URL {
  const url = new URL(CROSSREF_API);
  url.searchParams.set("filter", dois.map((d) => `doi:${d}`).join(","));
  url.searchParams.set("rows", String(dois.length));
  url.searchParams.set("select", fields);
  url.searchParams.set("mailto", mailto);
  return url;
}

/** One batch, without its author lists when they make the answer too large. */
async function requestBatch(dois: readonly string[], mailto: string): Promise<Outcome> {
  const full = await request(batchUrl(dois, ALL_FIELDS, mailto), MAX_BATCH_BYTES);
  return full.status === "oversized"
    ? request(batchUrl(dois, LIGHT_FIELDS, mailto), MAX_BATCH_BYTES)
    : full;
}

/** Run `fn` over `items`, `limit` at a time, starting none past `deadline`. */
async function eachWithin<T>(
  items: readonly T[],
  limit: number,
  deadline: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < items.length && Date.now() < deadline) await fn(items[cursor++] as T);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

async function fetchWorks(dois: readonly string[], mailto: string): Promise<CrossrefWorks> {
  const out = new Map<string, CrossrefWork | null>();
  const deadline = Date.now() + CROSSREF_LOAD_BUDGET_MS;
  // A comma separates filters and cannot be escaped, so such a DOI goes alone.
  const singles = dois.filter((d) => d.includes(","));
  const batchable = dois.filter((d) => !d.includes(","));
  const batches: string[][] = [];
  for (let i = 0; i < batchable.length; i += CROSSREF_BATCH_SIZE) {
    batches.push(batchable.slice(i, i + CROSSREF_BATCH_SIZE));
  }

  await eachWithin(batches, BATCH_CONCURRENCY, deadline, async (batch) => {
    const answer = await requestBatch(batch, mailto);
    // One DOI Crossref will not parse refuses the whole batch: ask one by one.
    if (answer.status === "refused") singles.push(...batch);
    if (answer.status !== "ok" || !Array.isArray(answer.message.items)) return;
    const asked = new Set(batch);
    for (const item of answer.message.items) {
      const work = asRecord(item);
      const key = typeof work?.DOI === "string" ? normDoi(work.DOI) : undefined;
      if (work && key && asked.has(key)) out.set(key, work);
    }
    // The filter matches primary DOIs only, while /works/<doi> also answers for an
    // alias (a journal that changed publisher). Taking a left-out DOI for "none"
    // would miss that record, and with it a retraction.
    singles.push(...batch.filter((doi) => !out.has(doi)));
  });

  await eachWithin(singles, SINGLE_CONCURRENCY, deadline, async (doi) => {
    const url = new URL(`${CROSSREF_API}/${encodeURIComponent(doi)}`);
    url.searchParams.set("mailto", mailto);
    const answer = await request(url, MAX_SINGLE_BYTES);
    if (answer.status === "ok") out.set(doi, answer.message);
    if (answer.status === "absent" || answer.status === "refused") out.set(doi, null);
  });

  if (out.size < dois.length) {
    logger.warn("crossref.works_unanswered", { asked: dois.length, answered: out.size });
  }
  return out;
}

/**
 * A lookup shared by the passes of ONE build. Each DOI is requested at most once,
 * whether or not Crossref answered: during an outage the first pass pays for
 * finding out and the others go without.
 */
export function createCrossrefLookup(mailto: string): CrossrefLookup {
  const asked = new Map<string, Promise<CrossrefWorks>>();
  return {
    async load(dois) {
      const keys = [...new Set(dois.map(crossrefKey).filter((k): k is string => Boolean(k)))];
      const missing = keys.filter((k) => !asked.has(k));
      if (missing.length > 0) {
        const pending = fetchWorks(missing, mailto);
        for (const k of missing) asked.set(k, pending);
      }
      const out = new Map<string, CrossrefWork | null>();
      for (const k of keys) {
        const work = (await asked.get(k))?.get(k);
        if (work !== undefined) out.set(k, work);
      }
      return out;
    },
  };
}

/** The record held for `doi` in a loaded result: undefined when unanswered. */
export function workFor(works: CrossrefWorks, doi: string): CrossrefWork | null | undefined {
  const key = crossrefKey(doi);
  return key ? works.get(key) : null;
}
