/** Which section a work belongs to, from its OpenAlex and ORCID types. */

import type { OpenAlexWork } from "@/lib/openalex/types";

/**
 * A work is a preprint if OpenAlex/Crossref types it so ("preprint" or
 * "posted-content"), or its primary source is a repository. Catches preprints
 * that would otherwise land in Publications.
 */
export function isPreprint(work: OpenAlexWork): boolean {
  const type = (work.type ?? "").toLowerCase();
  if (type === "preprint" || type === "posted-content") return true;
  if ((work.primary_location?.source?.type ?? "").toLowerCase() === "repository") return true;
  // No published venue (journal/conference) → treat as a preprint/unpublished.
  return !work.primary_location?.source?.display_name;
}

// OpenAlex `type` values that are NOT peer-reviewed scholarship.
// NOTE: "letter" is NOT here — a letter/correspondence published in a real
// journal venue (research letters, ADR case letters, etc.) IS peer-reviewed.
// A letter with no venue still falls through isPreprint() → not peer-reviewed.
const NON_PEER_REVIEWED_TYPES = new Set([
  "preprint",
  "posted-content",
  "dataset",
  "paratext",
  "supplementary-materials",
  "other",
  "peer-review",
  "grant",
  "editorial",
]);

/**
 * Heuristic: is this a peer-reviewed output? False for preprints (by type OR
 * repository source — catches preprints that slipped into Publications), for
 * non-scholarly types, and for works with no published venue. Identifier/metadata
 * based; the user can still override per item via hide. Drives the
 * "peer-reviewed only" filter.
 */
export function isPeerReviewed(work: OpenAlexWork): boolean {
  if (isPreprint(work)) return false;
  const type = (work.type ?? "").toLowerCase();
  if (NON_PEER_REVIEWED_TYPES.has(type)) return false;
  // Require a real publication venue (journal/conference/book), not a repository.
  return Boolean(work.primary_location?.source?.display_name);
}

// ── ORCID work-type → CV-section routing ────────────────────────────────────
// ORCID's self-asserted, controlled work-type vocabulary, partitioned into the
// three CV destinations. A type NOT in any set yields no signal (undefined →
// fall back to the OpenAlex-only `isPreprint` routing). See {@link orcidTypeClass}.

/** ORCID types that are bona-fide PUBLICATIONS — rescued into the Publications
 *  section even when OpenAlex finds no venue (`conference-paper` included). */
const ORCID_PUBLICATION_TYPES = new Set([
  "journal-article",
  "conference-paper",
  "book",
  "book-chapter",
  "edited-book",
  "dissertation-thesis",
  "report",
  "magazine-article",
  "newspaper-article",
  "dictionary-entry",
  "encyclopedia-entry",
  "translation",
  "manual",
  "newsletter-article",
]);

/** ORCID types that ARE preprints / unpublished working papers (→ Preprints). */
const ORCID_PREPRINT_TYPES = new Set(["preprint", "working-paper"]);

/** ORCID types that are DATASETS (or data-like deposits) — routed to the Datasets
 *  section (alongside DataCite/OpenAIRE), not Other Research Outputs. */
const ORCID_DATASET_TYPES = new Set([
  "data-set",
  "research-tool",
  "data-management-plan",
  "physical-object",
]);

/** ORCID types that are RESEARCH SOFTWARE — routed to the Software section. */
const ORCID_SOFTWARE_TYPES = new Set(["software"]);

/** ORCID types that are other NON-publication research outputs — pulled out of
 *  Preprints into the "Other Research Outputs" section (posters, abstracts,
 *  talks/teaching, standards, websites, …). Datasets/software go to Datasets &
 *  Software instead (see {@link ORCID_DATASET_TYPES}). */
const ORCID_OTHER_OUTPUT_TYPES = new Set([
  "conference-poster",
  "conference-abstract",
  "lecture-speech",
  "other",
  "online-resource",
  "website",
  "annotation",
  "research-technique",
  "standards-and-policy",
  "technical-standard",
  "registered-copyright",
]);

/**
 * The CV-routing class for an ORCID self-asserted work `type` (matched by DOI in
 * the build), or `undefined` when ORCID carries no usable signal (no entry /
 * empty / a type outside the three known sets) — in which case the existing
 * OpenAlex-only `isPreprint` routing stands. `conference-paper` is a
 * `"publication"`; `conference-poster`/`conference-abstract` are `"other-output"`.
 *  - "publication"  → Publications (overrides `isPreprint`, e.g. a venue-less work);
 *  - "preprint"     → Preprints;
 *  - "dataset"      → Datasets;
 *  - "software"     → Software;
 *  - "other-output" → Other Research Outputs (unless its DOI is already a Dataset,
 *                     Software or Conference item this sync — then the work is dropped).
 */
export function orcidTypeClass(
  orcidType: string | undefined,
): "publication" | "preprint" | "dataset" | "software" | "other-output" | undefined {
  const t = orcidType?.trim().toLowerCase();
  if (!t) return undefined;
  if (ORCID_PUBLICATION_TYPES.has(t)) return "publication";
  if (ORCID_PREPRINT_TYPES.has(t)) return "preprint";
  if (ORCID_DATASET_TYPES.has(t)) return "dataset";
  if (ORCID_SOFTWARE_TYPES.has(t)) return "software";
  if (ORCID_OTHER_OUTPUT_TYPES.has(t)) return "other-output";
  return undefined;
}

// figshare-hosted works + non-figshare publisher supplements — never a CV output of
// their own, so dropped from the build entirely. Springer/BMC deposit each article's
// supplementary files to figshare as separate OpenAlex records ("Additional file N of
// <article>", "Additional file N: of …", Nature/Springer "Supplementary information/
// tables/…"), plus a figshare COLLECTION under the paper's own title — mis-typed
// article/dataset/other and duplicated across versioned + unversioned DOIs. Their titles
// are inconsistent (the "N:" colon variant alone defeats a title match), and figshare's
// contribution to an OpenAlex works pull is overwhelmingly this publisher junk, so we
// drop EVERY figshare-hosted work outright — plus any NON-figshare supplement by title.
// A genuine figshare dataset still reaches the CV via the ORCID-matched DataCite path
// (Datasets / Software), so nothing identifier-confirmed is lost. See {@link isFigshareOrSupplement}.
const ADDITIONAL_FILE_RE = /^\s*additional file\s+\d+\b/i;
const SUPPLEMENT_TITLE_RE =
  /^\s*supplement(?:ary|al)\s+(?:information|materials?|methods?|notes?|figures?|tables?|appendix|files?)\b/i;

/** A publisher "Additional file N…" / "Supplementary…" file, whatever OpenAlex types it
 *  (`article`, `dataset`, …) — matched by its deterministic title. Catches supplements
 *  hosted OFF figshare (every figshare work is dropped wholesale by {@link isFigshareWork}). */
export function isSupplementaryMaterial(work: OpenAlexWork): boolean {
  const title = work.title ?? work.display_name ?? "";
  return ADDITIONAL_FILE_RE.test(title) || SUPPLEMENT_TITLE_RE.test(title);
}

/** A figshare DOI (`10.6084/…figshare…`), case-insensitive — the single "is this
 *  figshare?" test, applied to OpenAlex works AND DataCite/OpenAIRE deposits. Same
 *  `doi.includes("figshare")` check the DataCite client uses. */
export function isFigshareDoi(doi: string | null | undefined): boolean {
  return (doi ?? "").toLowerCase().includes("figshare");
}

/** A figshare-hosted OpenAlex work — see {@link isFigshareDoi}. figshare's records are
 *  overwhelmingly publisher supplements + collections (titles vary too much to match
 *  reliably), so figshare is excluded from the CV entirely: every figshare work is dropped
 *  here, and figshare deposits are also filtered out of the DataCite/OpenAIRE dataset feed
 *  (see buildCanonicalCv), so none reaches Datasets or Software either. */
export function isFigshareWork(work: OpenAlexWork): boolean {
  return isFigshareDoi(work.doi);
}

/** An OpenAlex work that is never a CV output of its own — any figshare-hosted work, or a
 *  non-figshare publisher supplement (by title). Dropped from the build entirely. */
export function isFigshareOrSupplement(work: OpenAlexWork): boolean {
  return isFigshareWork(work) || isSupplementaryMaterial(work);
}

// A study pre-registration (OSF Registries and other registries mint one via
// DataCite with `resourceTypeGeneral: "StudyRegistration"`). OpenAlex types the
// work only as the coarse `other` on a repository, but passes the source's own
// type through as the location `raw_type` — the one reliable, title-independent
// signal (a prereg's title is just the study's, e.g. "…the Pharmaquest study").
const STUDY_REGISTRATION_RAW_TYPE = "studyregistration";

/** Whether an OpenAlex work is a study pre-registration — matched on the DataCite
 *  `resourceTypeGeneral` OpenAlex surfaces as `primary_location.raw_type`
 *  ("StudyRegistration"), case-insensitively. Routed to its own Pre-registrations
 *  section rather than buried in Other Research Outputs. */
export function isPreregistration(work: OpenAlexWork): boolean {
  const raw = work.primary_location?.raw_type;
  return typeof raw === "string" && raw.trim().toLowerCase() === STUDY_REGISTRATION_RAW_TYPE;
}

/**
 * The CV-routing class for an OpenAlex work, or `undefined` when it carries no
 * non-article signal (→ the OpenAlex-only `isPreprint` routing stands). Consulted
 * in the no-ORCID-signal fallback so a non-article output leaves Preprints. Signals:
 *  - `type` is `software` (should OpenAlex ever mint one), OR `dataset` with a
 *    DataCite `raw_type` of "Software" on the primary location (a Zenodo/DataCite
 *    software deposit OpenAlex indexed) → `"software"` (Software).
 *  - `type` is `dataset` otherwise → `"dataset"` (Datasets). OpenAlex has no
 *    "software" type, so untyped software (e.g. a CRAN package) also arrives typed
 *    `dataset` and lands in Datasets unless ORCID or the raw_type says otherwise.
 *  - `type` is `supplementary-materials`, OR the catch-all `other` on a `repository`
 *    source (a Zenodo deposit OpenAlex couldn't type) → `"other-output"` (Other
 *    Research Outputs). Gated on the repository source so venue-bearing `other`
 *    miscellany stays put, and never matches arXiv/bioRxiv preprints (typed `preprint`).
 * figshare-hosted works + publisher supplements never reach here — they are dropped from
 * the works up front ({@link isFigshareOrSupplement}).
 * An ORCID type, when present, still takes precedence over this (see {@link routeWork}).
 */
export function openalexTypeClass(
  work: OpenAlexWork,
): "dataset" | "software" | "other-output" | undefined {
  const t = (work.type ?? "").trim().toLowerCase();
  if (t === "software") return "software";
  if (t === "dataset") {
    const raw = work.primary_location?.raw_type;
    return typeof raw === "string" && /software/i.test(raw) ? "software" : "dataset";
  }
  if (t === "supplementary-materials") return "other-output";
  const isRepository = (work.primary_location?.source?.type ?? "").toLowerCase() === "repository";
  if (t === "other" && isRepository) return "other-output";
  return undefined;
}
