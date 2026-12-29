import { resilientFetch } from "@/lib/http";
import { logger } from "@/lib/log";
import { stripInlineMarkup } from "@/lib/text/markup";
import { normalizeOrcid } from "@/lib/openalex/types";
import { normDoi } from "@/lib/canonical/duplicates";
import { mayBeInCrossref } from "@/lib/crossref/prefixes";
import { asRecord, findContributorByOrcid, firstString, relationDois } from "@/lib/crossref/record";

/**
 * Crossref REST API — the queries that are not a per-work lookup: a thesis's
 * title and year by DOI, and the grants and open peer reviews registered against
 * an ORCID iD. What a sync needs to know about the works themselves is read from
 * the batched records of `crossref/works.ts`.
 *
 * Free, no auth. We join the polite pool with a `mailto`. Every call fails soft
 * so a Crossref hiccup never breaks a sync.
 */

const CROSSREF_API = "https://api.crossref.org/works";
// A single CSL record is small; cap the body to reject a pathological response.
const MAX_BYTES = 200_000;

/**
 * How long a sync waits for the ORCID list query below, retries and further pages
 * included. It mostly answers in 3 to 13 s, and took up to 24 s on a slow day (measured
 * 2026-12-26 to 29). What a query past this budget would have brought is kept from the
 * previous sync (`cv/keepOnFailure.ts`).
 */
const LIST_BUDGET_MS = 20_000;
/**
 * One attempt's share, so a request that hangs is asked again. Above the usual 13 s:
 * giving up on an answer that is on its way means waiting for it all over again.
 */
const LIST_ATTEMPT_MS = 15_000;
/** Crossref refuses a list query while single records are asked for: 2.8 s of patience. */
const LIST_RETRIES = 3;

/** A list query's body, by `deadline` (epoch ms). Throws when Crossref does not answer. */
async function requestList(url: URL, deadline: number, maxBytes: number): Promise<string> {
  const left = Math.max(0, deadline - Date.now());
  const res = await resilientFetch(url, {
    next: { revalidate: 86_400 },
    timeoutMs: Math.min(LIST_ATTEMPT_MS, left),
    retries: LIST_RETRIES,
    totalMs: left,
  });
  if (!res.ok) throw new Error(`Crossref list request failed (${res.status})`);
  const body = await res.text();
  if (body.length > maxBytes) throw new Error("Crossref list answer too large");
  return body;
}

/** A DOI is "10.<registrant>/<suffix>". Reject anything else before building a URL. */
const DOI_RE = /^10\.\d{4,9}\/\S+$/;

// ── Thesis title/year by DOI (supervision-record gap-fill) ───────────────────

/** Title + year of a DOI-registered work, for the supervision record's thesis. */
export interface DoiTitleYear {
  title?: string;
  year?: number;
}

/** The first date-parts year of a CSL date object (`issued`, …), or undefined. */
function cslYear(value: unknown): number | undefined {
  const parts = (value as { "date-parts"?: unknown[][] } | undefined)?.["date-parts"];
  const y = Array.isArray(parts) ? parts[0]?.[0] : undefined;
  const n = typeof y === "string" ? Number.parseInt(y, 10) : y;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * Fetch a DOI's TITLE + publication YEAR from Crossref, for gap-filling
 * a supervision record's thesis fields. Crossref
 * registers a share of theses (publisher/university DOIs); the DataCite client
 * covers the repository-minted rest (`fetchDataciteTitleYear`). Same polite-pool,
 * size-capped, fail-soft (null) contract.
 *
 * Reads the API's own JSON: this route answers 406 to a CSL-JSON `Accept` header
 * (checked live 2026-12-24). The year is `issued`, falling back to
 * `published-print` / `published-online` / `created`; an odd shape is ignored.
 * `turn` is awaited before a request, and only when there is one to make.
 */
export async function fetchCrossrefTitleYear(
  doi: string,
  mailto: string,
  turn?: () => Promise<void>,
): Promise<DoiTitleYear | null> {
  const bare = doi
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  if (!DOI_RE.test(bare) || !mayBeInCrossref(bare)) return null;
  await turn?.();

  const url = new URL(`${CROSSREF_API}/${encodeURIComponent(bare)}`);
  url.searchParams.set("mailto", mailto);

  try {
    const res = await resilientFetch(url, {
      next: { revalidate: 86_400 },
      timeoutMs: 12_000,
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length"));
    if (Number.isFinite(len) && len > MAX_BYTES) return null;
    const body = await res.text();
    if (body.length > MAX_BYTES) return null;

    const data = asRecord(asRecord(JSON.parse(body))?.message) ?? {};
    const out: DoiTitleYear = {};
    const title = stripInlineMarkup(firstString(data.title) ?? "");
    if (title) out.title = title.slice(0, 300);
    const year =
      cslYear(data.issued) ??
      cslYear(data["published-print"]) ??
      cslYear(data["published-online"]) ??
      cslYear(data.created);
    if (year) out.year = year;
    return out.title || out.year ? out : null;
  } catch (err) {
    logger.warn("crossref.fetch_failed", { err });
    return null;
  }
}

// ── Grant Linking System: grants registered against a researcher's ORCID ─────

/** A registered grant from the Crossref Grant Linking System (`type:grant`). */
export interface CrossrefGrant {
  /** The grant's own DOI (e.g. "10.35802/218300"). */
  doi: string;
  /** The funder's award number, when present. */
  award?: string;
  title: string;
  funderName?: string;
  /** Open Funder Registry DOI (e.g. "10.13039/100010269"), when present. */
  funderId?: string;
  startYear?: number;
  endYear?: number;
}

/** Year from a Crossref `{ "date-parts": [[YYYY, MM, DD]] }` value. */
function firstYearFromDateParts(v: unknown): number | undefined {
  const dateParts = asRecord(v)?.["date-parts"];
  const first = Array.isArray(dateParts) ? dateParts[0] : undefined;
  const year = Array.isArray(first) ? first[0] : undefined;
  return typeof year === "number" ? year : undefined;
}

/** Map one Crossref `type:grant` work to a normalized {@link CrossrefGrant}. */
function parseGrantItem(raw: unknown): CrossrefGrant | null {
  const work = asRecord(raw);
  const doi = typeof work?.DOI === "string" ? work.DOI : undefined;
  if (!work || !doi) return null;
  // `project` is an array (always one element in practice); its fields optional.
  const project = Array.isArray(work.project) ? asRecord(work.project[0]) : undefined;
  const titleEntry =
    project && Array.isArray(project["project-title"])
      ? asRecord(project["project-title"][0])
      : undefined;
  const title = typeof titleEntry?.title === "string" ? titleEntry.title : undefined;
  if (!title) return null;
  const funding =
    project && Array.isArray(project.funding) ? asRecord(project.funding[0]) : undefined;
  const funder = asRecord(funding?.funder);
  const funderName = typeof funder?.name === "string" ? funder.name : undefined;
  const funderIds = Array.isArray(funder?.id) ? funder.id : [];
  const funderDoiEntry = funderIds.map(asRecord).find((e) => e?.["id-type"] === "DOI");
  const funderId = typeof funderDoiEntry?.id === "string" ? funderDoiEntry.id : undefined;
  return {
    doi,
    award: typeof work.award === "string" ? work.award : undefined,
    title,
    funderName,
    funderId,
    startYear:
      firstYearFromDateParts(project?.["award-start"]) ?? firstYearFromDateParts(work.issued),
    endYear: firstYearFromDateParts(project?.["award-end"]),
  };
}

// ── Open peer reviews registered against a researcher's ORCID ────────────────

/**
 * The answer to
 *   GET https://api.crossref.org/works?filter=orcid:<iD>,type:grant,type:peer-review&rows=200&cursor=*
 * read live on 2026-12-29: `message["total-results"]`, `message["next-cursor"]`, and
 * `message.items[]`, where `type` ("grant" or "peer-review") tells the two kinds apart.
 * A review carries DOI, title[], URL, issued / created { "date-parts": [[YYYY, M, D]] },
 * review { type, stage } and relation { "is-review-of": [{ id, "id-type": "doi" }] }.
 * `author[]` and `container-title[]` can be absent. `review.recommendation` is in
 * Crossref's documentation and was not in the records read. Every field is read
 * defensively: a missing or odd one is left undefined, and only the DOI is required.
 */

/** Rows per page; Crossref caps `rows` at 1000, 200 keeps each body small. */
const BY_ORCID_ROWS = 200;
/** Deep-paging guard (200 × 3 = 600 records — far beyond any real reviewer). */
const BY_ORCID_MAX_PAGES = 3;
/** Cap on one LIST page (≤200 small records). */
const MAX_BY_ORCID_BYTES = 4_000_000;

/** A DOI-bearing open peer review from Crossref (`type:peer-review`). */
export interface CrossrefPeerReview {
  /** The review's own DOI (bare, lower-cased). */
  doi: string;
  title?: string;
  /** The venue / platform the review was published on (`container-title`). */
  venue?: string;
  year?: number;
  url?: string;
  /** `review.type` (e.g. "referee-report", "editor-report"), when present. */
  reviewType?: string;
  /** `review.stage` ("pre-publication" / "post-publication"), when present. */
  stage?: string;
  /** `review.recommendation` ("major-revision", "accept", …), when present. */
  recommendation?: string;
  /** DOI of the work reviewed (`relation["is-review-of"]`), bare + lower-cased. */
  reviewOf?: string;
  /** The account holder's name as printed on the review (matched by ORCID). */
  reviewer?: { given?: string; family?: string };
}

/** The first DOI-typed target of a Crossref `relation[<key>]` list, normalized. */
function firstRelationDoi(relation: unknown, key: string): string | undefined {
  return relationDois(asRecord(relation)?.[key])[0];
}

/** Map one Crossref `type:peer-review` work to a {@link CrossrefPeerReview}. */
function parsePeerReviewItem(raw: unknown, bareOrcid: string): CrossrefPeerReview | null {
  const work = asRecord(raw);
  const doi = typeof work?.DOI === "string" ? normDoi(work.DOI) : undefined;
  if (!work || !doi) return null;
  const review = asRecord(work.review);
  const self = findContributorByOrcid(work.author, bareOrcid);
  const given = typeof self?.given === "string" ? self.given.trim() : "";
  const family = typeof self?.family === "string" ? self.family.trim() : "";
  const out: CrossrefPeerReview = {
    doi,
    title: firstString(work.title),
    venue: firstString(work["container-title"]),
    year: firstYearFromDateParts(work.issued) ?? firstYearFromDateParts(work.created),
    url: typeof work.URL === "string" && /^https?:\/\//i.test(work.URL) ? work.URL : undefined,
    reviewType: firstString(review?.type),
    stage: firstString(review?.stage),
    recommendation: firstString(review?.recommendation),
    reviewOf: firstRelationDoi(work.relation, "is-review-of"),
  };
  if (given || family) {
    out.reviewer = { ...(given ? { given } : {}), ...(family ? { family } : {}) };
  }
  return out;
}

/** What Crossref holds against an ORCID iD, besides the works themselves. */
export interface CrossrefByOrcid {
  grants: CrossrefGrant[];
  reviews: CrossrefPeerReview[];
}

/**
 * Hands `take` the records of these types registered against the iD, page by page.
 * "partial" when a page after the first fails or `maxPages` leaves records unread.
 */
async function readByOrcid(
  bareOrcid: string,
  mailto: string,
  types: readonly string[],
  maxPages: number,
  take: (item: unknown) => void,
): Promise<"complete" | "partial" | "none"> {
  let cursor: string | null = "*";
  let read = 0;
  let total = Infinity;
  let page = 0;
  const deadline = Date.now() + LIST_BUDGET_MS;
  try {
    for (; page < maxPages && cursor; page += 1) {
      const url = new URL(CROSSREF_API);
      const filters = [`orcid:${bareOrcid}`, ...types.map((type) => `type:${type}`)];
      url.searchParams.set("filter", filters.join(","));
      url.searchParams.set("rows", String(BY_ORCID_ROWS));
      url.searchParams.set("cursor", cursor);
      url.searchParams.set("mailto", mailto);
      const body = await requestList(url, deadline, MAX_BY_ORCID_BYTES);
      const message = asRecord((JSON.parse(body) as { message?: unknown }).message);
      const items = Array.isArray(message?.items) ? message.items : [];
      read += items.length;
      if (typeof message?.["total-results"] === "number") total = message["total-results"];
      items.forEach(take);
      const next = message?.["next-cursor"];
      // A short page is the last one; Crossref also keeps returning a cursor on
      // an exhausted result set, so the row count is the reliable stop signal.
      cursor = items.length >= BY_ORCID_ROWS && typeof next === "string" && next ? next : null;
    }
    return cursor && read < total ? "partial" : "complete";
  } catch (err) {
    logger.warn("crossref.by_orcid_fetch_failed", { err });
    return page > 0 ? "partial" : "none";
  }
}

/**
 * The grants (`type:grant`, from the Grant Linking System) and the DOI-bearing open peer
 * reviews (`type:peer-review`: eLife, PeerJ, F1000, BMC, MDPI …) registered against the
 * person's ORCID, in ONE query: Crossref reads two filters of the same name as "either",
 * and a list query takes seconds whatever it returns.
 *
 * ORCID-matched (the funder or the publisher deposited the iD), so both auto-include.
 * Coverage is small on both sides (few funders and publishers register them), so they
 * SUPPLEMENT the ORCID fundings, the OpenAlex grant fields and the ORCID per-venue
 * counts, and never replace them. Cursor-paginated (≤3 pages of 200), de-duplicated by
 * DOI.
 *
 * Fails soft → the pages read so far, and `onFailure` names each kind that may be
 * incomplete. When only part of the records was read (more than 200 of them), the grants
 * are asked for alone, so that a long list of reviews does not hide them. That query
 * comes after the others: Crossref often refuses a third list query at a time.
 */
export async function fetchCrossrefByOrcid(
  orcid: string,
  mailto: string,
  onFailure?: (kind: keyof CrossrefByOrcid) => void,
): Promise<CrossrefByOrcid> {
  const bare = normalizeOrcid(orcid);
  if (!bare) return { grants: [], reviews: [] };

  const grants = new Map<string, CrossrefGrant>();
  const reviews = new Map<string, CrossrefPeerReview>();
  const take = (item: unknown): void => {
    if (asRecord(item)?.type === "grant") {
      const grant = parseGrantItem(item);
      if (grant && !grants.has(grant.doi)) grants.set(grant.doi, grant);
    } else {
      const review = parsePeerReviewItem(item, bare);
      if (review && !reviews.has(review.doi)) reviews.set(review.doi, review);
    }
  };

  const both = await readByOrcid(bare, mailto, ["grant", "peer-review"], BY_ORCID_MAX_PAGES, take);
  if (both !== "complete") {
    onFailure?.("reviews");
    const alone = both === "partial" && (await readByOrcid(bare, mailto, ["grant"], 1, take));
    if (alone !== "complete") onFailure?.("grants");
  }
  return { grants: [...grants.values()], reviews: [...reviews.values()] };
}
