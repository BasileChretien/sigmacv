import { resilientFetch, readBodyWithin } from "@/lib/http";
import { logger } from "@/lib/log";
import { normDoi } from "@/lib/canonical/duplicates";
import { asRecord, type CrossrefWork } from "@/lib/crossref/record";
import { createListSlots, type ListSlots } from "@/lib/crossref/listSlots";
import { createPace, SPACING_MS } from "@/lib/crossref/pace";
import { mayBeInCrossref } from "@/lib/crossref/prefixes";
import { waitAtMost } from "@/lib/crossref/wait";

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

/** DOIs per request: 1 takes as long as 100, 3 to 13 s (measured), in a ~4 kB URL. */
export const CROSSREF_BATCH_SIZE = 100;
/**
 * Crossref allows its polite pool 3 single records at a time and 10 a second, but while
 * a list query of ours is running it refused half of them at 8 a second and none but the
 * first at 4 (measured 2026-12-29).
 */
const SINGLE_CONCURRENCY = 3;
const SPACING_BESIDE_A_LIST_MS = 250;
/**
 * A load of this many works or fewer asks for each record on its own: one takes 0.1 to
 * 0.3 s, against the 3 to 13 s of a list query. Not more of them, because Crossref
 * refuses a list query while they are being asked for, and `RETRIES` waits 2.8 s.
 */
const FEW = 10;
/**
 * Wall-clock budget of one `load`, from its first request: nothing further is
 * requested past it.
 */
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

/** Puts into `out` what Crossref says about each DOI, as the answers come. */
async function fetchWorks(
  out: Map<string, CrossrefWork | null>,
  dois: readonly string[],
  mailto: string,
  slots: ListSlots,
  pace: () => Promise<void>,
  oneByOne: boolean,
): Promise<void> {
  // Set by the first request: waiting for a slot is not Crossref being slow.
  let deadline: number | undefined;
  const inBudget = (): boolean => Date.now() < (deadline ??= Date.now() + CROSSREF_LOAD_BUDGET_MS);
  // A comma separates filters and cannot be escaped, so such a DOI goes alone.
  const alone = (doi: string): boolean => oneByOne || doi.includes(",");
  const singles = dois.filter(alone);
  // What the list route answered without: it would do so again.
  const leftOut = new Set<string>();
  const batchable = dois.filter((d) => !alone(d));
  const batches: string[][] = [];
  for (let i = 0; i < batchable.length; i += CROSSREF_BATCH_SIZE) {
    batches.push(batchable.slice(i, i + CROSSREF_BATCH_SIZE));
  }

  /** Stores the works of a list answer; false when it is not one. */
  const keepListed = (answer: Outcome, batch: readonly string[]): boolean => {
    if (answer.status !== "ok" || !Array.isArray(answer.message.items)) return false;
    const asked = new Set(batch);
    for (const item of answer.message.items) {
      const work = asRecord(item);
      const key = typeof work?.DOI === "string" ? normDoi(work.DOI) : undefined;
      if (work && key && asked.has(key)) out.set(key, work);
    }
    return true;
  };

  const loadBatch = async (batch: readonly string[]): Promise<void> => {
    if (!inBudget()) return;
    const answer = await requestBatch(batch, mailto);
    // One DOI Crossref will not parse refuses the whole batch: ask one by one.
    if (answer.status === "refused") singles.push(...batch);
    if (!keepListed(answer, batch)) return;
    // The filter matches primary DOIs only, while /works/<doi> also answers for an
    // alias (a journal that changed publisher). Taking a left-out DOI for "none"
    // would miss that record, and with it a retraction.
    for (const doi of batch) if (!out.has(doi)) leftOut.add(doi);
    singles.push(...batch.filter((doi) => leftOut.has(doi)));
  };
  await Promise.all(batches.map((batch) => slots(() => loadBatch(batch))));

  const loadSingle = async (doi: string): Promise<void> => {
    const url = new URL(`${CROSSREF_API}/${encodeURIComponent(doi)}`);
    url.searchParams.set("mailto", mailto);
    const answer = await request(url, MAX_SINGLE_BYTES);
    if (answer.status === "ok") out.set(doi, answer.message);
    if (answer.status === "absent" || answer.status === "refused") out.set(doi, null);
    // Only a list query can leave fields out (thousands of authors, the references).
    if (answer.status === "oversized" && !doi.includes(",") && !leftOut.has(doi)) {
      await slots(async () => {
        if (inBudget()) keepListed(await requestBatch([doi], mailto), [doi]);
      });
    }
  };
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < singles.length && inBudget()) {
      const doi = singles[cursor++] as string;
      await pace();
      if (inBudget()) await loadSingle(doi);
    }
  };
  await Promise.all(Array.from({ length: Math.min(SINGLE_CONCURRENCY, singles.length) }, worker));

  if (out.size < dois.length) {
    logger.warn("crossref.works_unanswered", { asked: dois.length, answered: out.size });
  }
}

export interface CrossrefLookupOptions {
  /** Loads of this many works or fewer ask for each record on its own. */
  few?: number;
  /** How long the loads wait in all (default: until answered). Past it they return what
   *  has been answered, and ask for nothing more. */
  waitMs?: number;
}

/**
 * A lookup shared by the passes of ONE build. Each DOI is asked about at most once,
 * whether or not Crossref answered: during an outage the first pass pays for
 * finding out and the others go without. A DOI Crossref cannot hold is answered without a
 * request. Its list queries wait for one of the build's `slots`; a load of `few` works or
 * fewer makes none, except for a record too large to be read on its own.
 */
export function createCrossrefLookup(
  mailto: string,
  slots: ListSlots = createListSlots(),
  { few = FEW, waitMs }: CrossrefLookupOptions = {},
): CrossrefLookup {
  const pace = createPace(() => (slots.busy() ? SPACING_BESIDE_A_LIST_MS : SPACING_MS));
  const asked = new Map<string, { answers: CrossrefWorks; done: Promise<void> }>();
  // Only the time a load spends waiting counts: the build does other things in between.
  let waitLeft = waitMs;
  const isOver = (): boolean => waitLeft !== undefined && waitLeft <= 0;
  /** Waits for every request `keys` depend on, for as long as the loads still may. */
  const settle = async (keys: readonly string[]): Promise<void> => {
    if (isOver()) return;
    const start = Date.now();
    const all = Promise.all(new Set(keys.map((k) => asked.get(k)?.done))).then(() => undefined);
    await waitAtMost(all, waitLeft, () =>
      logger.warn("crossref.works_wait_over", { asked: keys.length, waitMs }),
    );
    if (waitLeft !== undefined) waitLeft -= Date.now() - start;
  };
  return {
    async load(dois) {
      const keys = [...new Set(dois.map(crossrefKey).filter((k): k is string => Boolean(k)))];
      const missing = keys.filter((k) => !asked.has(k) && mayBeInCrossref(k));
      if (missing.length > 0 && !isOver()) {
        const answers = new Map<string, CrossrefWork | null>();
        const done = fetchWorks(answers, missing, mailto, slots, pace, missing.length <= few);
        for (const k of missing) asked.set(k, { answers, done });
      }
      await settle(keys);
      const out = new Map<string, CrossrefWork | null>();
      for (const k of keys) {
        const work = mayBeInCrossref(k) ? asked.get(k)?.answers.get(k) : null;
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
