import { getEnv } from "@/lib/env";
import { resilientFetch, type ResilientFetchOptions } from "@/lib/http";
import { logger } from "@/lib/log";
import { normalizeWorkAuthors, type OwnerIdentity } from "./authorNames";
import {
  normalizeOrcid,
  shortId,
  type OpenAlexAuthor,
  type OpenAlexListResponse,
  type OpenAlexWork,
} from "./types";

// Overridable so E2E tests can point at a local fixture server (a server-side
// fetch is invisible to Playwright's page.route). Defaults to the real API.
// IGNORED in production: respecting it there would let a misconfigured/poisoned
// env exfiltrate users' OPENALEX_MAILTO + ORCID iDs to an arbitrary host.
const OPENALEX_API =
  process.env.NODE_ENV !== "production" && process.env.OPENALEX_API_BASE
    ? process.env.OPENALEX_API_BASE
    : "https://api.openalex.org";

// Only request the fields we need (smaller, faster responses).
const WORK_SELECT = [
  "id",
  "doi",
  "title",
  "display_name",
  "publication_year",
  "publication_date",
  // Inverted-index abstract — reconstructed into a bounded `csl.abstract` for the
  // public page's expandable-abstract affordance (toCsl.ts). Adds to the payload but
  // rides the existing request (no extra call).
  "abstract_inverted_index",
  "type",
  "type_crossref",
  "language",
  "cited_by_count",
  "fwci",
  "cited_by_percentile_year",
  "authorships",
  // Per-work assessment context stored on the item (build.ts): OpenAlex's own
  // retraction flag (unioned with Crossref's) and the reference list, kept only as
  // a total + self-reference COUNT. `referenced_works` is the one sizeable field.
  "is_retracted",
  "referenced_works",
  "open_access",
  "primary_location",
  "best_oa_location",
  "biblio",
  "ids",
  // OpenAlex replaced the old `grants` field with `awards` (award number + funder
  // id/name). Used to attach funder identifiers to a user's own ORCID grants
  // (build.ts `indexFundersByAward`) and stored per work as `meta.funders` for a
  // later funder join (`workFunders` in canonical/builders/workFunders.ts), never as a standalone source.
  "awards",
  // Primary research topic (field + domain), reduced and stored on the item for the
  // misattribution heuristic's cross-domain check. Rides the existing request (no
  // extra call); `select` keeps the payload small.
  "primary_topic",
].join(",");

/** How long a key OpenAlex refused is left out before it is tried again. */
const REFUSED_KEY_MS = 10 * 60_000;
let refusedKey: { key: string; until: number } | null = null;

/** The key to send, or null: none set, one no header can carry, or one just refused. */
function usableKey(): string | null {
  const key = getEnv().OPENALEX_API_KEY?.trim();
  if (!key) return null;
  // Printable ASCII only. `fetch` throws on anything else, quoting the value.
  if (!/^[\x21-\x7e]+$/.test(key)) {
    logger.error("openalex.key_malformed");
    return null;
  }
  return refusedKey?.key === key && Date.now() < refusedKey.until ? null : key;
}

/**
 * One GET against OpenAlex (key when there is one, mailto + User-Agent, the shared
 * timeout and retry), returning the raw Response so a caller can treat a status itself
 * — the institution fetchers (`institutions.ts`) need 404 as "no entity", not
 * an error. A caller on an interactive, time-budgeted path may tighten the
 * timeout / retry (`opts`); the defaults are the shared ones. Everything else
 * goes through {@link openAlexGet}.
 */
export async function openAlexResponse(
  path: string,
  params: Record<string, string>,
  opts: Pick<ResilientFetchOptions, "timeoutMs" | "retries" | "cache" | "next"> = {},
): Promise<Response> {
  const url = new URL(`${OPENALEX_API}${path}`);
  const mailto = getEnv().OPENALEX_MAILTO;
  // Polite pool: identify ourselves on every request.
  url.searchParams.set("mailto", mailto);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const get = (auth: Record<string, string>) =>
    resilientFetch(url, {
      headers: {
        Accept: "application/json",
        // Polite-pool identification (in addition to the mailto query param).
        "User-Agent": `SigmaCV (mailto:${mailto})`,
        ...auth,
      },
      // OpenAlex data changes slowly; let Next cache for an hour.
      next: { revalidate: 3600 },
      timeoutMs: 15_000,
      ...opts,
    });

  // In a header, not `?api_key=`: Next logs the URL of a fetch it cannot cache.
  const key = usableKey();
  if (!key) return get({});
  const res = await get({ Authorization: `Bearer ${key}` });
  if (res.status !== 401) return res;
  // A revoked or mistyped key must not take every CV down with it.
  refusedKey = { key, until: Date.now() + REFUSED_KEY_MS };
  logger.error("openalex.key_refused", { path });
  return get({});
}

/** The error a non-OK OpenAlex response is surfaced as. */
export function openAlexError(res: Response, path: string): Error {
  return new Error(`OpenAlex request failed (${res.status} ${res.statusText}) for ${path}`);
}

export async function openAlexGet<T>(
  path: string,
  params: Record<string, string>,
  opts: Parameters<typeof openAlexResponse>[2] = {},
): Promise<T> {
  const res = await openAlexResponse(path, params, opts);
  if (!res.ok) throw openAlexError(res, path);
  return (await res.json()) as T;
}

/** Find all OpenAlex author records carrying a given ORCID iD. */
export async function fetchAuthorsByOrcid(orcid: string): Promise<OpenAlexAuthor[]> {
  const bare = normalizeOrcid(orcid);
  const data = await openAlexGet<OpenAlexListResponse<OpenAlexAuthor>>("/authors", {
    filter: `orcid:${bare}`,
    "per-page": "50",
  });
  return data.results ?? [];
}

/**
 * One read of the works matching `filter`, by numbered pages, into `found`.
 * Returns how many OpenAlex says there are, and whether `maxPages` cut it short.
 *
 * Numbered pages because OpenAlex refuses a cursor past the first page without an
 * API key, and serves pages up to 10,000 results to anyone. They are offsets, so
 * the order is fixed and no page comes from the cache: pages of different ages
 * put together would leave a work out.
 */
async function readWorks(
  filter: string,
  maxPages: number,
  found: Map<string, OpenAlexWork>,
): Promise<{ count: number; truncated: boolean }> {
  let read = 0;
  for (let page = 1; page <= maxPages; page += 1) {
    const data = await openAlexGet<OpenAlexListResponse<OpenAlexWork>>(
      "/works",
      {
        filter,
        "per-page": "200",
        page: String(page),
        sort: "publication_date:desc",
        select: WORK_SELECT,
      },
      { cache: "no-store", next: undefined },
    );
    const results = data.results ?? [];
    for (const work of results) if (!found.has(work.id)) found.set(work.id, work);
    read += results.length;
    const count = data.meta?.count ?? read;
    if (results.length === 0 || read >= count) return { count, truncated: false };
  }
  return { count: found.size, truncated: true };
}

/**
 * Fetch every work attributed to any of the given OpenAlex author ids (OR, `|`).
 * A read that comes back short of OpenAlex's own count is done once more: the list
 * can move between two pages. `maxPages` guards against pathological accounts (and
 * stays under the 10,000 limit). Both shortfalls are logged, never silent.
 */
export async function fetchWorksByAuthorIds(
  authorIds: string[],
  maxPages = 25,
): Promise<OpenAlexWork[]> {
  const ids = authorIds.map(shortId).filter(Boolean);
  if (ids.length === 0) return [];

  const filter = `author.id:${ids.join("|")}`;
  const found = new Map<string, OpenAlexWork>();
  let read = await readWorks(filter, maxPages, found);
  if (!read.truncated && found.size < read.count) read = await readWorks(filter, maxPages, found);

  if (read.truncated) {
    logger.warn("openalex.works_truncated", {
      maxPages,
      authorCount: ids.length,
      fetched: found.size,
    });
  } else if (found.size < read.count) {
    logger.warn("openalex.works_incomplete", { expected: read.count, fetched: found.size });
  }
  // Author names repaired and a deposited-twice byline collapsed (authorNames.ts);
  // of two copies, the one carrying the account holder's id is kept.
  const owner: OwnerIdentity = { authorIds: ids };
  return [...found.values()].map((w) => normalizeWorkAuthors(w, owner));
}

/** Normalize a user-supplied DOI to its bare form ("10.xxxx/yyyy"): strip a
 *  scheme / doi.org / "doi:" prefix and lower-case. Returns null if it doesn't
 *  look like a DOI, so a junk lookup never hits the API. */
export function bareDoiInput(input: string): string | null {
  const v = (input ?? "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//, "")
    .replace(/^doi:\s*/, "")
    .trim();
  // The bare DOI is interpolated into the request path (`/works/doi:<bare>`), so
  // it must not be able to re-target that path or its query string. Disallow
  // whitespace, `?`, `#`, `%` and backslash (which could inject a query/fragment
  // or an encoded separator), and reject `..` path-traversal segments. A real
  // DOI suffix never needs any of these.
  if (!/^10\.\d{4,9}\/[^\s?#%\\]+$/.test(v)) return null;
  if (v.includes("..")) return null;
  return v;
}

/**
 * Fetch a SINGLE work by DOI (the user's "add a work by DOI" claim flow). All
 * the work's metadata — year, citations, FWCI, author positions — comes from
 * OpenAlex, so figures stay source-driven. Returns null when the DOI is
 * malformed or OpenAlex has no record (404) / a transient error: the caller
 * surfaces "not found" rather than throwing into the request. `owner` (the account
 * holder's author ids) decides which copy of a doubled byline entry is
 * kept, so the caller's self match survives the repair (authorNames.ts).
 */
export async function fetchWorkByDoi(
  doi: string,
  owner?: OwnerIdentity,
): Promise<OpenAlexWork | null> {
  const bare = bareDoiInput(doi);
  if (!bare) return null;
  try {
    const work = await openAlexGet<OpenAlexWork>(`/works/doi:${bare}`, {
      select: WORK_SELECT,
    });
    return normalizeWorkAuthors(work, owner);
  } catch (err) {
    logger.warn("openalex.work_by_doi_failed", { err });
    return null;
  }
}

/** Minimal OpenAlex "source" (journal) shape we read for ISSN → name. */
interface OpenAlexSource {
  display_name?: string;
  issn_l?: string | null;
  issn?: string[] | null;
}

/**
 * Resolve journal ISSNs to their display names (OpenAlex "sources"). Used to
 * label peer-review activity by JOURNAL rather than by the convening
 * organization/publisher that ORCID records. Returns an issn → name map; ISSNs
 * that don't resolve are simply absent (the caller falls back). Fails soft.
 */
export async function fetchJournalNamesByIssn(issns: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(issns.map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) return out;

  // OpenAlex OR-filter (`|`); chunk so the URL/filter stays reasonable.
  const CHUNK = 40;
  for (let i = 0; i < unique.length; i += CHUNK) {
    const batch = unique.slice(i, i + CHUNK);
    try {
      const data = await openAlexGet<OpenAlexListResponse<OpenAlexSource>>("/sources", {
        filter: `issn:${batch.join("|")}`,
        select: "display_name,issn,issn_l",
        "per-page": "200",
      });
      for (const src of data.results ?? []) {
        const name = src.display_name?.trim();
        if (!name) continue;
        // Map every ISSN the source carries (print + electronic + linking) to
        // the name, so whichever ISSN ORCID recorded resolves.
        for (const issn of src.issn ?? []) if (issn) out.set(issn, name);
        if (src.issn_l) out.set(src.issn_l, name);
      }
    } catch (err) {
      logger.warn("openalex.sources_by_issn_failed", { err });
      // leave this batch unresolved; the caller falls back to the publisher.
    }
  }
  return out;
}
