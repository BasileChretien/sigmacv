import { readBodyWithin, resilientFetch } from "@/lib/http";
import { logger } from "@/lib/log";
import { normalizeOrcid } from "@/lib/openalex/types";
import { isRepositoryUrl } from "@/lib/softwareheritage/client";

/**
 * DataCite REST API — datasets, software and other non-article research outputs
 * registered against the user's ORCID. Free, no auth (3000 req / 5 min). These
 * are outputs OpenAlex's article-centric works pull tends to miss; surfacing
 * them rewards non-article contributions (responsible-assessment aligned).
 * Fails soft → [].
 */

const DATACITE_API = "https://api.datacite.org/dois";

export interface DataciteOutput {
  doi: string;
  title: string;
  type: string; // resourceTypeGeneral, e.g. "Dataset" | "Software"
  year?: number;
  publisher?: string;
  /**
   * Sibling DOIs that identify the SAME deposit under another DOI — Zenodo mints a
   * concept DOI plus a per-version DOI. Bare + lower-cased. Lets the build
   * reconcile (and drop) the OpenAlex-indexed copy whichever sibling it carries.
   * Omitted when there are none.
   */
  relatedDois?: string[];
  /**
   * DOIs of the PUBLICATIONS this deposit declares itself attached to
   * (`IsSupplementTo` / `IsReferencedBy` / `IsCitedBy` / `IsSourceOf`). Bare +
   * lower-cased. When one matches a publication on the CV, the deposit is attached
   * to that paper as an open-data/code link (`meta.dataLinks`) — the paper "knows"
   * its dataset even when the paper's own metadata is silent. Omitted when none.
   */
  linkedDois?: string[];
  /**
   * The deposit's creators (in order) — name plus the bare ORCID when registered.
   * Used to show the authors on the entry and to highlight the account holder's
   * own name. Omitted when DataCite lists none.
   */
  creators?: { name: string; orcid?: string }[];
  /**
   * Source-code repository URL (GitHub/GitLab/Codeberg/Bitbucket), when one could
   * be identified — extracted from `relatedIdentifiers` (a URL-typed identifier
   * with a relation like IsSupplementTo/IsDerivedFrom/HasVersion, the common shape
   * for a Zenodo-archived GitHub release) or, failing that, the deposit's own
   * landing-page `url` when that itself points at a recognized repo host. Used as
   * the Software Heritage lookup key. Omitted when none was found.
   */
  repositoryUrl?: string;
  /**
   * Released version string (DataCite `attributes.version`, e.g. "1.2.0" for a
   * Zenodo software release). Shown in a Software entry's details line. Omitted
   * when DataCite carries none. Bounded at extraction.
   */
  version?: string;
  /**
   * Reuse licence — the first `rightsList` entry's SPDX `rightsIdentifier` (e.g.
   * "MIT", "cc-by-4.0"), else its free-text `rights`. Omitted when none.
   * TODO(verify-live): assumed shape `rightsList: [{ rights, rightsIdentifier,
   * rightsUri, ... }]` (DataCite REST v2 JSON:API); parsed defensively.
   */
  license?: string;
  /**
   * DOIs the repository minted for the individual FILES of this deposit (its
   * `HasPart` list — see {@link fileDoisOf}). Bare + lower-cased. The files are not
   * outputs of their own: the build uses these to drop the copy OpenAlex or
   * OpenAIRE indexed of each one, so the CV shows one line for the dataset, not
   * one per file. Omitted when the deposit has no file-level DOIs.
   */
  fileDois?: string[];
}

// DataCite relationType values that mark the same deposit under another DOI
// (concept↔version, identical). Citation/supplement relations (Cites,
// IsSupplementTo, References, …) are deliberately EXCLUDED — they point at
// genuinely different works and must not be deduped against. Compared lower-cased.
const VERSION_RELATIONS = new Set([
  "isversionof",
  "hasversion",
  "isnewversionof",
  "ispreviousversionof",
  "isidenticalto",
  "isvariantformof",
]);

// Output kinds we surface (exclude article-like types already in Publications).
const INCLUDE_TYPES = new Set([
  "Dataset",
  "Software",
  "Workflow",
  "Model",
  "Collection",
  "ComputationalNotebook",
  "PhysicalObject",
]);

// Journal-minted "supplementary material" is part of a publication already listed
// under Publications, NOT a standalone dataset/software output. Springer/BMC mint a
// figshare DOI for each "Additional file N of <article>" (and Nature/Springer for
// "Supplementary information/tables/…"), plus a figshare COLLECTION that bundles them
// under the article's own title. We drop these so the Datasets / Software sections
// isn't padded with paper appendices. Any REAL data inside a collection is its own
// DataCite record and is surfaced separately, so nothing genuine is lost.
const ADDITIONAL_FILE_RE = /^\s*additional file\s+\d+\s+of\b/i;
const SUPPLEMENT_TITLE_RE =
  /^\s*supplement(?:ary|al)\s+(?:information|materials?|methods?|notes?|figures?|tables?|appendix|files?)\b/i;

/** figshare record? (publisher name or the 10.6084/…figshare… DOI namespace). */
function isFigshare(publisher: string | undefined, doi: string): boolean {
  return /figshare/i.test(publisher ?? "") || doi.includes("figshare");
}

/**
 * Journal-minted supplementary material masquerading as a dataset/collection — an
 * "Additional file N of …" / "Supplementary …" doc, or the figshare Collection that
 * groups a paper's supplements. Not a standalone research output → dropped.
 */
function isJournalSupplement(
  title: string,
  type: string,
  doi: string,
  publisher?: string,
): boolean {
  if (ADDITIONAL_FILE_RE.test(title) || SUPPLEMENT_TITLE_RE.test(title)) return true;
  // A figshare Collection is the article's supplement container (title = the paper).
  if (type === "Collection" && isFigshare(publisher, doi)) return true;
  return false;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function nonEmpty(s: unknown): string | undefined {
  return typeof s === "string" && s.trim() ? s.trim() : undefined;
}

/** Publisher name, tolerating both the legacy string form and the DataCite
 *  Fabrica v2 object form (`{ name, publisherIdentifier, ... }`). */
function publisherName(v: unknown): string | undefined {
  if (typeof v === "string") return nonEmpty(v);
  if (typeof v === "object" && v !== null) return nonEmpty((v as Record<string, unknown>).name);
  return undefined;
}

/** "https://doi.org/10.5281/Zenodo.1" or "doi:10.5281/Zenodo.1" → "10.5281/zenodo.1"
 *  (bare, lower-cased). Harvard Dataverse writes its related identifiers in the
 *  `doi:` form. */
function bareDoiLower(s: unknown): string | undefined {
  const raw = nonEmpty(s);
  return raw
    ? raw.replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)/i, "").toLowerCase()
    : undefined;
}

/** The deposit's creators (name + bare ORCID when present), in order, capped. */
function creatorsOf(attr: any): { name: string; orcid?: string }[] {
  const cs = Array.isArray(attr?.creators) ? attr.creators : [];
  const out: { name: string; orcid?: string }[] = [];
  for (const c of cs.slice(0, 50)) {
    const name =
      nonEmpty(c?.name) ??
      [nonEmpty(c?.givenName), nonEmpty(c?.familyName)].filter(Boolean).join(" ");
    if (!name) continue;
    const ids = Array.isArray(c?.nameIdentifiers) ? c.nameIdentifiers : [];
    let orcid: string | undefined;
    for (const n of ids) {
      const scheme = nonEmpty(n?.nameIdentifierScheme)?.toLowerCase();
      const raw = nonEmpty(n?.nameIdentifier);
      if (raw && (scheme === "orcid" || /orcid\.org/i.test(raw))) {
        orcid = normalizeOrcid(raw);
        break;
      }
    }
    out.push(orcid ? { name, orcid } : { name });
  }
  return out;
}

/** Related DOIs of a DataCite record whose relationType is in `kinds`, deduped. */
function relatedDoisOfKind(attr: any, kinds: Set<string>): string[] {
  const rels = Array.isArray(attr?.relatedIdentifiers) ? attr.relatedIdentifiers : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of rels) {
    if (nonEmpty(r?.relatedIdentifierType)?.toLowerCase() !== "doi") continue;
    if (!kinds.has(nonEmpty(r?.relationType)?.toLowerCase() ?? "")) continue;
    const doi = bareDoiLower(r?.relatedIdentifier);
    if (doi && !seen.has(doi)) {
      seen.add(doi);
      out.push(doi);
    }
  }
  return out;
}

/** Sibling DOIs (concept↔version / identical) of a DataCite record, deduped. */
function relatedDoisOf(attr: any): string[] {
  return relatedDoisOfKind(attr, VERSION_RELATIONS);
}

// DataCite relationType values by which a deposit declares the PUBLICATION it
// supports (the deposit is the supplement / the cited or referenced object / the
// source of the paper). These DOIs point at a different work on purpose: they are
// how a paper on the CV gets its open-data/code link. Compared lower-cased.
const PUBLICATION_LINK_RELATIONS = new Set([
  "issupplementto",
  "isreferencedby",
  "iscitedby",
  "issourceof",
]);

/** DOIs of the publications this deposit declares itself attached to, deduped. */
function linkedDoisOf(attr: any): string[] {
  return relatedDoisOfKind(attr, PUBLICATION_LINK_RELATIONS);
}

// ── File-level DOIs ──────────────────────────────────────────────────────────
// Dataverse repositories (Recherche Data Gouv, Harvard Dataverse, DaRUS, GRO.data,
// …) register a DOI for EVERY FILE of a dataset. Each file record repeats the
// dataset's creators and their ORCIDs, is typed "Dataset" and is titled with the
// file name ("Experimental_results.tab"), so an ORCID query returns the dataset
// once and then once more per file — 98 of one researcher's 117 records, checked
// live on 2026-10-02. (Reported by a Recherche Data Gouv depositor, 2026-10.)
// A file is recognised by identifier and landing page, never by its title:
//  - its landing page is Dataverse's file page, `…/file.xhtml?persistentId=…` or
//    `…/file.xhtml?fileId=…` (the dataset's own is `…/citation?persistentId=…`); or
//  - its DOI is the DOI of the deposit it declares itself part of, extended by a
//    "/suffix" (`10.7910/dvn/svc2fi/hzsfhj` in `10.7910/dvn/svc2fi`).
// A part with a DOI of its own shape (a Zenodo record in a larger collection, a
// PANGAEA table in a series) is a deposit in its own right and is kept.
const DATAVERSE_FILE_PAGE_RE = /\/file\.xhtml(?:[?#]|$)/i;
const DATAVERSE_DATASET_PAGE_RE = /\/(?:citation|dataset\.xhtml)\?(?:[^#]*&)?persistentId=/i;
const PART_OF_RELATION = new Set(["ispartof"]);
const HAS_PART_RELATION = new Set(["haspart"]);

// The same test as a query clause, so the file records never take up the single
// page the query asks for: a dataset of 150 files would otherwise push the
// researcher's real deposits off it.
const NOT_A_DATAVERSE_FILE = "NOT url:*file.xhtml*";

/** Whether `doi` is `parent` extended by a "/suffix" (both bare, lower-cased). */
function extendsDoi(doi: string, parent: string): boolean {
  return doi.startsWith(`${parent}/`);
}

/** Whether a DataCite record is one FILE of a deposit rather than a deposit. */
function isDepositFile(attr: any, doi: string): boolean {
  if (DATAVERSE_FILE_PAGE_RE.test(nonEmpty(attr?.url) ?? "")) return true;
  return relatedDoisOfKind(attr, PART_OF_RELATION).some((parent) => extendsDoi(doi, parent));
}

/**
 * The DOIs of a deposit's own files: every `HasPart` DOI of a Dataverse dataset
 * (Dataverse lists nothing else there), and elsewhere only the parts whose DOI
 * extends the deposit's own. Not always the whole list: Harvard's older records
 * name some of their files or none, which is why the build also recognises a
 * file by its DOI extending a deposit's (`extendsDepositDoi` in canonical/builders/deposits.ts).
 */
function fileDoisOf(attr: any, doi: string): string[] {
  const parts = relatedDoisOfKind(attr, HAS_PART_RELATION);
  if (DATAVERSE_DATASET_PAGE_RE.test(nonEmpty(attr?.url) ?? "")) return parts;
  return parts.filter((part) => extendsDoi(part, doi));
}

// Relation types under which a Zenodo-style archive commonly points back at its
// source repository (a URL-typed relatedIdentifier, not a DOI).
const REPO_RELATIONS = new Set(["issupplementto", "isderivedfrom", "hasversion"]);

/**
 * Best-effort source-repository URL for a DataCite record: a URL-typed
 * `relatedIdentifiers` entry under one of {@link REPO_RELATIONS} that points at a
 * recognized code-hosting platform, else the deposit's own landing-page `url`
 * when THAT points at one (rare — the DOI usually resolves to Zenodo/etc., not
 * the repo itself). Undefined when nothing usable was found. Purely defensive —
 * never throws.
 */
function repositoryUrlOf(attr: any): string | undefined {
  const rels = Array.isArray(attr?.relatedIdentifiers) ? attr.relatedIdentifiers : [];
  for (const r of rels) {
    if (nonEmpty(r?.relatedIdentifierType)?.toLowerCase() !== "url") continue;
    if (!REPO_RELATIONS.has(nonEmpty(r?.relationType)?.toLowerCase() ?? "")) continue;
    const candidate = nonEmpty(r?.relatedIdentifier);
    if (candidate && isRepositoryUrl(candidate)) return candidate;
  }
  const own = nonEmpty(attr?.url);
  return own && isRepositoryUrl(own) ? own : undefined;
}

/** Released version string of a record (`attributes.version`), bounded. */
function versionOf(attr: any): string | undefined {
  return nonEmpty(attr?.version)?.slice(0, 100);
}

/**
 * Reuse licence of a record: the first `rightsList` entry's SPDX
 * `rightsIdentifier`, else its free-text `rights`. Defensive — a missing or
 * oddly-shaped list yields undefined, never a throw.
 */
function licenseOf(attr: any): string | undefined {
  const rights = Array.isArray(attr?.rightsList) ? attr.rightsList : [];
  for (const r of rights) {
    const id = nonEmpty(r?.rightsIdentifier) ?? nonEmpty(r?.rights);
    if (id) return id.slice(0, 200);
  }
  return undefined;
}

/**
 * How long a sync waits for DataCite in all. Its search answers in under a second on
 * a good day and in 8 to 29 s on a bad one (100 records, measured 2026-12-26), nearly
 * all of it server time. A 12 s timeout with two retries gave up on answers about to
 * arrive and asked again from the start, holding a sync for 37 s and often ending with
 * nothing.
 */
const DATACITE_BUDGET_MS = 33_000;
/** One attempt's share. It covers most slow answers, and leaves a retry the 12 s
 *  it had before when the first hangs or takes longer still. */
const DATACITE_ATTEMPT_MS = 20_000;
/** When a second request is sent for a CV that holds no DataCite entries, which has
 *  nothing to show until an answer comes. The slowness strikes single requests, not
 *  whole searches: over 31 searches it took the answers within 12 s from 25 to 30 and
 *  the longest wait from over 20 s to 13 s (measured 2026-12-29). */
const DATACITE_SECOND_AFTER_MS = 2_000;
/** The wait for a CV that already holds DataCite entries, which it keeps when there is
 *  no answer. The search goes on after it, for the next sync (see {@link LateAnswers}). */
const DATACITE_BRIEF_WAIT_MS = 5_000;
/** How long that search may go on. The slowest of 88 took 32 s (measured from the
 *  production server, 2026-12-28); asking again from the start would only add load. */
const DATACITE_LATE_MS = 45_000;
/** How long an answer may take to come in once it has begun, within the search's time. */
const DATACITE_BODY_MS = 10_000;
/** Far above any page of 100 records. */
const DATACITE_MAX_BYTES = 50_000_000;

/**
 * Where an answer that came after its sync had stopped waiting is kept for the next one.
 * Neither function rejects: without a store a sync is what it was, one answer poorer.
 */
export interface LateAnswers {
  /** The answer kept by an earlier sync, or null. */
  read(): Promise<DataciteOutput[] | null>;
  keep(outputs: DataciteOutput[]): Promise<void>;
}

/** The first page (100 records) DataCite returns for `query`, by `deadline` (epoch ms). */
function requestDois(
  query: string,
  deadline: number,
  attemptMs: number,
  secondAfterMs?: number,
): Promise<Response> {
  const left = Math.max(0, deadline - Date.now());
  const url = new URL(DATACITE_API);
  url.searchParams.set("query", query);
  url.searchParams.set("page[size]", "100");
  return resilientFetch(url, {
    headers: {
      Accept: "application/vnd.api+json",
      // Polite-pool identification (shared convention across all clients).
      "User-Agent": "SigmaCV (+https://github.com/BasileChretien/sigmacv)",
    },
    next: { revalidate: 3600 },
    timeoutMs: Math.min(attemptMs, left),
    totalMs: left,
    secondAfterMs,
  });
}

/**
 * The owner's datasets, software and other deposits, by ORCID iD. Fails soft → [];
 * `onFailure` tells a source that did not answer from one with nothing to list.
 * `late` is for a CV that keeps its entries when no answer comes: it waits briefly,
 * then takes what an earlier search brought too late, and leaves this one running.
 */
export async function fetchDataciteOutputs(
  orcid: string,
  onFailure?: () => void,
  { late }: { late?: LateAnswers } = {},
): Promise<DataciteOutput[]> {
  try {
    if (!late) {
      return await askForOutputs(
        orcid,
        DATACITE_BUDGET_MS,
        DATACITE_ATTEMPT_MS,
        DATACITE_SECOND_AFTER_MS,
      );
    }
    return await answerOrLateOne(askForOutputs(orcid, DATACITE_LATE_MS, DATACITE_LATE_MS), late);
  } catch (err) {
    logger.warn("datacite.fetch_failed", { err });
    onFailure?.();
    return [];
  }
}

/** `search`'s answer if it comes soon, else the one kept from an earlier sync. Rejects
 *  when there is neither. A search still running then keeps its answer for the next sync. */
async function answerOrLateOne(
  search: Promise<DataciteOutput[]>,
  late: LateAnswers,
): Promise<DataciteOutput[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), DATACITE_BRIEF_WAIT_MS);
  });
  let failure: unknown;
  const answer = await Promise.race([search, tooLate])
    .catch((err: unknown) => {
      failure = err;
      return null;
    })
    .finally(() => clearTimeout(timer));
  if (answer) return answer;
  if (!failure) {
    search
      .then((outputs) => late.keep(outputs))
      .catch((err: unknown) => logger.warn("datacite.late_answer_failed", { err }));
  }
  const kept = await late.read();
  if (kept) return kept;
  throw failure ?? new Error(`DataCite did not answer within ${DATACITE_BRIEF_WAIT_MS} ms`);
}

/** The search itself. Rejects when DataCite does not answer or answers with an error. */
async function askForOutputs(
  orcid: string,
  budgetMs: number,
  attemptMs: number,
  secondAfterMs?: number,
): Promise<DataciteOutput[]> {
  const bare = normalizeOrcid(orcid);
  // Match BOTH the URL form ("https://orcid.org/X") and the BARE form ("X") of the
  // ORCID nameIdentifier. The indexed value is matched verbatim, and depositors
  // register either — Zenodo, passing through a bare `.zenodo.json` orcid, stores
  // the bare form (scheme "ORCID"), so querying only the URL form silently misses
  // every such record. The bare ORCID is globally unique, so OR-ing both is safe.
  const field = "creators.nameIdentifiers.nameIdentifier";
  const byOrcid = `(${field}:"https://orcid.org/${bare}" OR ${field}:"${bare}")`;

  const deadline = Date.now() + budgetMs;

  let res = await requestDois(
    `${byOrcid} AND ${NOT_A_DATAVERSE_FILE}`,
    deadline,
    attemptMs,
    secondAfterMs,
  );
  // A 400 is DataCite refusing the query, and the wildcard clause is the only
  // part it could refuse. The plain ORCID query still answers, and the files it
  // brings back are dropped record by record below — but they take up the page
  // again, so the refusal is logged rather than absorbed.
  if (res.status === 400) {
    logger.warn("datacite.file_clause_refused", { status: res.status });
    res = await requestDois(byOrcid, deadline, attemptMs, secondAfterMs);
  }
  if (!res.ok) throw new Error(`DataCite request failed (${res.status})`);
  const bodyDeadline = Math.min(deadline, Date.now() + DATACITE_BODY_MS);
  const body = await readBodyWithin(res, bodyDeadline, DATACITE_MAX_BYTES);
  if (body === undefined) throw new Error("DataCite's answer did not come in whole");
  const data = JSON.parse(body) as any;
  const out: DataciteOutput[] = [];
  const seen = new Set<string>();
  for (const rec of Array.isArray(data?.data) ? data.data : []) {
    const attr = rec?.attributes ?? {};
    const type = nonEmpty(attr?.types?.resourceTypeGeneral);
    const doi = nonEmpty(attr?.doi)?.toLowerCase();
    if (!type || !doi || !INCLUDE_TYPES.has(type) || seen.has(doi)) continue;
    // One file of a deposit is not an output of its own — the deposit is.
    if (isDepositFile(attr, doi)) continue;
    const title = nonEmpty(Array.isArray(attr?.titles) ? attr.titles[0]?.title : undefined);
    if (!title) continue;
    const publisher = publisherName(attr?.publisher);
    // Skip journal-minted supplementary material — it belongs to a publication,
    // not the Datasets / Software sections.
    if (isJournalSupplement(title, type, doi, publisher)) continue;
    seen.add(doi);
    const yearRaw = attr?.publicationYear;
    const year = Number.isFinite(Number(yearRaw)) ? Number(yearRaw) : undefined;
    const relatedDois = relatedDoisOf(attr);
    const linkedDois = linkedDoisOf(attr);
    const creators = creatorsOf(attr);
    const repositoryUrl = repositoryUrlOf(attr);
    const version = versionOf(attr);
    const license = licenseOf(attr);
    const fileDois = fileDoisOf(attr, doi);
    out.push({
      doi,
      title,
      type,
      year,
      publisher,
      ...(relatedDois.length ? { relatedDois } : {}),
      ...(linkedDois.length ? { linkedDois } : {}),
      ...(creators.length ? { creators } : {}),
      ...(repositoryUrl ? { repositoryUrl } : {}),
      ...(version ? { version } : {}),
      ...(license ? { license } : {}),
      ...(fileDois.length ? { fileDois } : {}),
    });
  }
  return out;
}

// ── Title/year by DOI (supervision-record thesis gap-fill) ───────────────────

/** A DOI is "10.<registrant>/<suffix>". Reject anything else before building a URL. */
const DOI_RE = /^10\.\d{4,9}\/\S+$/;
// A single DOI record is small; cap the body to reject a pathological response.
const RECORD_MAX_BYTES = 200_000;

/**
 * Fetch ONE DataCite-registered DOI's title + publication year — the fallback for
 * a thesis DOI Crossref doesn't know (most university repositories mint through
 * DataCite). Same polite-pool + fail-soft (null) contract as the ORCID query above.
 *
 * TODO(verify-live): assumed `GET /dois/<doi>` JSON:API shape —
 * `data.attributes.titles[0].title` and `data.attributes.publicationYear`
 * (numeric or numeric string). Anything else is ignored, never thrown on.
 */
export async function fetchDataciteTitleYear(
  doi: string,
): Promise<{ title?: string; year?: number } | null> {
  const bare = doi
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  if (!DOI_RE.test(bare)) return null;
  const url = new URL(`${DATACITE_API}/${encodeURIComponent(bare)}`);
  try {
    const res = await resilientFetch(url, {
      headers: {
        Accept: "application/vnd.api+json",
        "User-Agent": "SigmaCV (+https://github.com/BasileChretien/sigmacv)",
      },
      next: { revalidate: 86_400 },
      timeoutMs: 12_000,
    });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length"));
    if (Number.isFinite(len) && len > RECORD_MAX_BYTES) return null;
    const body = await res.text();
    if (body.length > RECORD_MAX_BYTES) return null;
    const attr = (JSON.parse(body) as any)?.data?.attributes ?? {};
    const out: { title?: string; year?: number } = {};
    const title = nonEmpty(Array.isArray(attr?.titles) ? attr.titles[0]?.title : undefined);
    if (title) out.title = title.slice(0, 300);
    const year = Number.parseInt(String(attr?.publicationYear ?? ""), 10);
    if (Number.isInteger(year) && year > 0) out.year = year;
    return out.title || out.year ? out : null;
  } catch (err) {
    logger.warn("datacite.fetch_failed", { err });
    return null;
  }
}
