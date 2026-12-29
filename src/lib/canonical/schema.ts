import { z } from "zod";
import { CslItemSchema } from "@/types/csl";
import { CREDIT_ROLES, CREDIT_ROLE_SOURCES } from "./credit";
import { migrateAuthorNames } from "./migrateAuthorNames";
import { migrateContributionStubs } from "./migrateContributions";
import { migrateSoftwareSection } from "./migrateSoftware";

/**
 * ───────────────────────────────────────────────────────────────────────────
 * THE CANONICAL CV OBJECT — single source of truth.
 * ───────────────────────────────────────────────────────────────────────────
 * One structured JSON document = curated data + the user's display choices.
 * Every renderer (HTML, PDF, and later DOCX/LaTeX/Markdown) derives from this
 * object. It is stored verbatim in `Cv.document` (Postgres JSON).
 *
 * This contract is LOAD-BEARING. Bump `CANONICAL_SCHEMA_VERSION` and add a
 * migration when its shape changes; everything downstream depends on it.
 */

export const CANONICAL_SCHEMA_VERSION = 2 as const;

/** How many sections one document may hold. */
export const MAX_CV_SECTIONS = 60;

/**
 * Licenses offered for the whole-CV reuse statement (`display.cvLicense`) and
 * the human/URL mapping in `license.ts`. "none" + "all-rights-reserved" are the
 * two non-CC sentinels (no canonical SPDX URL). Proper nouns — NOT i18n'd.
 */
export const CV_LICENSES = [
  "none",
  "CC0-1.0",
  "CC-BY-4.0",
  "CC-BY-SA-4.0",
  "all-rights-reserved",
] as const;
export type CvLicenseKey = (typeof CV_LICENSES)[number];

/**
 * Structured supervision / mentoring records (the `supervision` section). These
 * closed vocabularies back the optional `meta.degreeLevel` / `meta.supervisionRole`
 * / `meta.status` fields on a supervision item — the evidence the
 * "contributions to the development of individuals" narrative module draws on.
 * Localized labels live in `i18n/render.ts`; an unknown stored value degrades to
 * `undefined` rather than failing the CV read (same convention as `reviewFlag`).
 */
export const DEGREE_LEVELS = [
  "bachelor",
  "master",
  "phd",
  "postdoc",
  "clinical-fellow",
  "other",
] as const;
export type DegreeLevel = (typeof DEGREE_LEVELS)[number];
export const SUPERVISION_ROLES = ["primary", "co-supervisor", "committee", "mentor"] as const;
export type SupervisionRole = (typeof SUPERVISION_ROLES)[number];
export const SUPERVISION_STATUSES = ["ongoing", "completed", "discontinued"] as const;
export type SupervisionStatus = (typeof SUPERVISION_STATUSES)[number];

export const SECTION_TYPES = [
  "publications",
  "preprints",
  "datasets",
  // Research software (DataCite resourceTypeGeneral "Software", OpenAIRE
  // `software`, ORCID work-type `software`, OpenAlex works whose DataCite
  // `raw_type` is Software). Its own output class — research-software assessment
  // (FAIR4RS, RSE careers, the Research Software Alliance) treats it separately
  // from data — split out of `datasets`; see isSoftwareItem + build.ts routing.
  // Existing CVs are migrated on read (`migrateSoftware.ts`).
  "software",
  // Study pre-registrations (OSF / other registries; DataCite resourceTypeGeneral
  // "StudyRegistration", surfaced by OpenAlex as the location `raw_type`). A
  // first-class open-science output — see isPreregistration in build.ts.
  "preregistrations",
  "positions",
  "education",
  "conference",
  "awards",
  "talks",
  "teaching",
  "supervision",
  "service",
  "peer-review",
  "editorial",
  "grants",
  // Clinical trials where the account holder is an investigator (registry-sourced,
  // name+org matched → review candidates). Non-prose entry section.
  "clinical-trials",
  // Patents where the account holder is an inventor (EPO OPS, name+org matched →
  // review candidates). Non-prose entry section.
  "patents",
  // ── Prose sections (free-text body, no items) ──────────────────────────────
  // The four R4RI / Royal-Society "narrative CV" contribution modules plus a
  // generic free-titled statement. They are first-class sections, managed like
  // any other (add / reorder / hide / rename) — see PROSE_SECTION_TYPES.
  "narrative-knowledge",
  "narrative-individuals",
  "narrative-community",
  "narrative-society",
  "statement",
  "skills",
  "languages",
  "references",
  "other",
] as const;
export const CvSectionTypeSchema = z.enum(SECTION_TYPES);
export type CvSectionType = z.infer<typeof CvSectionTypeSchema>;

/**
 * The PROSE section types — sections that carry a free-text `body` (a heading +
 * running prose) INSTEAD of `items[]`. Render + UI branch on this set to use the
 * `body` field and a single textarea rather than an item-row list. The four
 * `narrative-*` types are the standard funder "narrative CV" contribution
 * modules (UKRI Résumé for Research and Innovation / Royal Society Résumé for
 * Researchers framing); `statement` is a generic prose block the user titles.
 */
export const PROSE_SECTION_TYPES = new Set<CvSectionType>([
  "narrative-knowledge",
  "narrative-individuals",
  "narrative-community",
  "narrative-society",
  "statement",
]);

/** Whether a section type is a prose section (uses `body`, not `items`). */
export function isProseSectionType(type: CvSectionType): boolean {
  return PROSE_SECTION_TYPES.has(type);
}

/**
 * The `body` cap (`CvSectionSchema.body`), shared with the prose editor and the
 * `setSectionBody` curate op. Sized for a funder narrative CV's longest section:
 * the FRQ "CV descriptif" allows 6 pages across three sections (≈ 3,000–3,500
 * characters a page) and its contributions section carries most of them, so
 * the previous 8,000 cut real applicants off mid-section.
 */
export const PROSE_BODY_MAX = 20_000;

/** Cap for the owner's private notes (`CanonicalCv.notes`) — shared by the
 *  schema, the `setNotes` curate op, and the editor textarea so all three agree. */
export const NOTES_MAX = 10000;

/**
 * Canonical default ordering of sections on a fresh CV (standard academic
 * sequence). Single source of truth — the build applies it to newly-created
 * sections, while any arrangement the user has already made is preserved.
 */
export const DEFAULT_SECTION_ORDER: Record<CvSectionType, number> = {
  positions: 0,
  education: 1,
  publications: 2,
  preprints: 3,
  conference: 4,
  datasets: 5,
  // Research software sits right after datasets (it was split out of that section).
  software: 6,
  // Pre-registrations sit with the other open-science research outputs, after
  // datasets/software and before grants.
  preregistrations: 7,
  grants: 8,
  // Clinical trials + patents sit with the other research outputs, after grants.
  "clinical-trials": 9,
  patents: 10,
  // The four narrative contribution modules sit together next.
  "narrative-knowledge": 11,
  "narrative-individuals": 12,
  "narrative-community": 13,
  "narrative-society": 14,
  awards: 15,
  talks: 16,
  teaching: 17,
  supervision: 18,
  editorial: 19,
  "peer-review": 20,
  service: 21,
  skills: 22,
  languages: 23,
  references: 24,
  // A generic prose statement sits near the end, just before "Other".
  statement: 25,
  other: 26,
};

/**
 * Why a user asserted a work "isn't mine". Optional structured signal captured
 * alongside the `notMine` flag — it sharpens the author-disambiguation-error
 * study (a same-name collision is a very different error from a duplicate).
 */
export const NOT_MINE_REASONS = ["different-person", "duplicate", "wrong-field", "other"] as const;
const NotMineReasonSchema = z.enum(NOT_MINE_REASONS);
export type NotMineReason = z.infer<typeof NotMineReasonSchema>;

/**
 * Authorship positions for the optional authorship-summary table (counts of how
 * often the account holder is first/last/corresponding/etc. across PEER-REVIEWED
 * publications — preprints excluded). The user chooses which rows to show.
 */
export const AUTHORSHIP_ROLES = [
  "first",
  "second",
  "third",
  "middle",
  "second-last",
  "last",
  "corresponding",
] as const;
export type AuthorshipRole = (typeof AUTHORSHIP_ROLES)[number];
export const AUTHORSHIP_ROLE_LABELS: Record<AuthorshipRole, string> = {
  first: "First author",
  second: "Second author",
  third: "Third author",
  middle: "k-th author",
  "second-last": "Second-to-last author",
  last: "Last author",
  corresponding: "Corresponding author",
};

/**
 * Computed disambiguation/review hints on an item (`meta.reviewFlag`). Advisory
 * only — never auto-hides; the user decides. A closed set so the value is typed
 * everywhere (no magic strings) and can't carry untrusted text; adding a new
 * heuristic is a one-line edit here. Stored docs with an unknown value degrade to
 * `undefined` (the field's `.catch`), never failing the whole CV read.
 *  - "orcid-conflict": an own work whose authorship lists a DIFFERENT ORCID;
 *  - "name-matched": a name+org-matched registry candidate (grants/trials/patents);
 *  - "orcid-doi": a work listed in the user's ORCID that OpenAlex didn't attribute;
 *  - "duplicate": this item likely duplicates another listed work (see `duplicateOf`);
 *  - "likely-misattributed": an OpenAlex-author-id-only match (no confirming ORCID on
 *    the paper) that disagrees with the rest of the profile on ≥2 strong signals —
 *    a probable over-merge of a same-name researcher (see `misattribution`);
 *  - "held-for-review": a work a re-sync would normally auto-include, held back as a
 *    review candidate because the owner chose `display.holdNewForReview` (review new
 *    works before they appear); confirmed with "Show" (see holdForReview.ts).
 */
export const REVIEW_FLAGS = [
  "orcid-conflict",
  "name-matched",
  "orcid-doi",
  "duplicate",
  "likely-misattributed",
  "held-for-review",
] as const;
export type ReviewFlag = (typeof REVIEW_FLAGS)[number];

/**
 * The independent signals a work can fail against the rest of the account
 * holder's profile, fed into `meta.misattribution`. A closed enum (typed, no
 * untrusted free-text); stored so the editor can explain WHY a work was flagged
 * and so the consent-gated disambiguation-error study can learn which signals
 * actually predict a confirmed "not mine".
 *  - "no-coauthor-overlap": shares no co-author (by ORCID) with the profile's
 *    identifier-confirmed works (the mandatory anchor — see misattribution.ts);
 *  - "different-field": its OpenAlex research field AND domain are absent from the
 *    profile's confirmed works (a cross-domain mismatch, e.g. medicine vs literature);
 *  - "affiliation-novel": its author-affiliation institution(s) (by ROR) never appear
 *    among the account holder's known institutions (confirmed works + positions);
 *  - "pre-career": published well before the account holder's earliest confirmed work
 *    (a corroborator only — never enough to flag on its own).
 */
const MISATTRIBUTION_SIGNALS = [
  "no-coauthor-overlap",
  "different-field",
  "affiliation-novel",
  "pre-career",
] as const;
export type MisattributionSignal = (typeof MISATTRIBUTION_SIGNALS)[number];

/**
 * Confidence tier of a duplicate hint (`meta.duplicateOf.tier`), most→least:
 *  - "exact": a normalized identifier (DOI/PMID/registry/award) is equal;
 *  - "related": a publisher/registry-asserted relationship (e.g. Crossref preprint-of);
 *  - "strong": title + authors + year all agree;
 *  - "weak": title similarity only.
 * Closed enum so the value is typed everywhere; an unknown stored value degrades
 * to "weak" (the field's `.catch`) rather than failing the CV read.
 */
export const DUPLICATE_TIERS = ["exact", "related", "strong", "weak"] as const;
export type DuplicateTier = (typeof DUPLICATE_TIERS)[number];

/**
 * The typed relationship a duplicate has to its representative
 * (`meta.duplicateOf.relationship`), from the duplicate's perspective. Drives
 * the editor's explanatory copy (a preprint↔published pair reads very differently
 * from a translation or an erratum — and many are legitimately listed twice).
 */
export const DUPLICATE_RELATIONSHIPS = [
  "same-work",
  "preprint-of",
  "published-version-of",
  "version-of",
  "translation-of",
  "erratum-of",
] as const;
export type DuplicateRelationship = (typeof DUPLICATE_RELATIONSHIPS)[number];

/** Display classification of an open data / code link (see `canonical/dataLinks.ts`). */
export const DATA_LINK_KINDS = ["dataset", "software", "other"] as const;
export type DataLinkKind = (typeof DATA_LINK_KINDS)[number];

/**
 * One open data / code link attached to a work (`meta.dataLinks`): an identifier
 * (`id`) in a `scheme` (an accession scheme such as "geo"/"pdb", "doi", or a code
 * host such as "github"), its resolvable landing `url`, an optional `title` from
 * the source, and the inferred `kind`. Identifier-derived only (Europe PMC data
 * links, Crossref relations, the owner's DataCite deposits) — never name-matched.
 */
const DataLinkSchema = z.object({
  id: z.string().max(500),
  scheme: z.string().max(100),
  url: z.string().max(2048),
  title: z.string().max(500).optional(),
  kind: z.enum(DATA_LINK_KINDS),
});
export type DataLink = z.infer<typeof DataLinkSchema>;

/** A single CV entry. For MVP these come from OpenAlex works. */
const CvItemSchema = z.object({
  /** Stable id — e.g. the OpenAlex short id "W2741809807", or "position:…". */
  id: z.string().max(1024),
  /** Where the item came from. "manual" = user-entered; "orcid" = ORCID record. */
  source: z.enum([
    "openalex",
    "orcid",
    "oep",
    "datacite",
    "crossref",
    "openaire",
    "dblp",
    // National funder APIs (name+org matched → review candidates, never auto-included).
    "ukri",
    "nih",
    "nsf",
    "clinicaltrials",
    "ctis",
    "ictrp",
    "epo",
    "derived",
    "manual",
    // User-uploaded BibTeX (.bib) import — user-asserted ownership, like a DOI claim.
    "bibtex",
  ]),
  /** Full source identifier (e.g. OpenAlex URL form, ORCID put-code, or "manual"). */
  sourceId: z.string().max(2048),
  /** CSL-JSON payload handed to citeproc. Absent for non-citation items. */
  csl: CslItemSchema.optional(),
  /** Plain display string for non-citation items (editorial roles, grants). */
  displayText: z.string().max(10_000).optional(),
  /**
   * USER OVERRIDE of the display string for a SOURCE-DERIVED entry (a Positions /
   * Education line built from ORCID/OpenAlex). When set it REPLACES `displayText`
   * everywhere the entry is shown, while `displayText` keeps being rebuilt from the
   * live source on every re-sync underneath — so a user edit (a) survives re-sync
   * (carried over in `build.ts` like `included`) and (b) can always be reverted to
   * the current source text by clearing it (see `setItemTextOverride`). Bounded
   * like `displayText`; optional + back-compat (an item without it renders the
   * source text exactly as before). NEVER set on citation items — those render
   * only through citeproc; the field is read only via {@link itemDisplayText}.
   */
  displayTextOverride: z.string().max(10_000).optional(),
  /**
   * DISPLAY curation. false = hidden from this CV (a work the user authored but
   * chose to leave off). Distinct from `notMine`. Never deletes the item.
   */
  included: z.boolean(),
  /**
   * DISAMBIGUATION assertion: true = "this work is wrongly attributed to me".
   * Orthogonal to `included`. Excludes the item from every output AND is the
   * exact signal a future v2 OpenAlex upstream-push would send. `.default(false)`
   * keeps pre-existing stored documents valid (treated as not-asserted, i.e. an
   * old `included:false` is a plain hide, never a disambiguation claim).
   */
  notMine: z.boolean().default(false),
  /** ISO timestamp when `notMine` was last set true (study + v2 push). */
  notMineAssertedAt: z.string().optional(),
  /** Optional structured reason for a `notMine` assertion (disambiguation study). */
  notMineReason: NotMineReasonSchema.optional(),
  /**
   * REVIEW state: ISO timestamp of when the account holder last looked at this
   * item and CONFIRMED it is theirs. Absent = never adjudicated.
   *
   * This closes a gap that was previously unrepresentable: a work the user
   * examined and kept, and a work they never opened, were BOTH stored as
   * `included:true, notMine:false` and were indistinguishable. Any statement of
   * the form "this profile is researcher-confirmed" needs that distinction as its
   * denominator, and so does any per-item provenance badge — without it a
   * "confirmed by researcher" label would be a claim about works nobody read.
   *
   * Only the CONFIRM side is stored. Rejection is already fully represented by
   * `notMine` + `notMineAssertedAt`, so a separate "rejected" value here would
   * duplicate it and admit a contradictory state (confirmed AND not-mine). The
   * three-valued state is DERIVED — see `itemReviewState` in `canonical/review.ts`,
   * where `notMine` takes precedence. Asserting `notMine` stamps this field too:
   * adjudicating a work IS reviewing it.
   *
   * Survives re-sync (carried in `build.ts` like `included`/`featured`). Optional
   * + back-compat: an item without it reads as "unreviewed", which is exactly what
   * every pre-existing stored document should mean.
   *
   * Validated as an ISO-8601 UTC instant, not merely a string: `itemReviewState`
   * treats ANY truthy value as "confirmed", so a malformed value would be counted
   * as a reviewed work by `reviewCoverage` — the very figure that is meant to be
   * the honest denominator. Every write goes through
   * `new Date().toISOString()`, so a bad value can only arrive from a
   * hand-edited or hostile payload.
   *
   * `.catch(undefined)` then degrades a bad value to "unreviewed" rather than
   * failing the whole document — the same convention as `duplicateOf.tier`.
   * Without it a single malformed timestamp would make
   * `safeParseCanonicalCv` reject the CV and `getCvForUser` return null, i.e.
   * the owner's entire CV would vanish over a field that renders nothing.
   * Tightening is safe precisely because the field is new: no stored document
   * carries it yet.
   */

  reviewedAt: z.iso.datetime().max(40).optional().catch(undefined),
  /**
   * "Selected / featured" pin (a display-curation choice, distinct from `included`
   * and `notMine`). When true, the work is sorted to the TOP of its section ahead
   * of the normal order and marked with a quiet "Selected" star — the equivalent of
   * a CV's hand-picked "Selected publications" list. Survives re-sync (carried over
   * in `build.ts` like `included`). Optional + back-compat: an item without it is
   * simply not featured. Only meaningful for citation sections (publications/preprints).
   */
  featured: z.boolean().optional(),
  /** Order within its section (ascending). */
  order: z.number().int(),
  /**
   * True when the account holder's identifier (ORCID / OpenAlex author id)
   * matched an authorship on this work. Drives self-name highlighting.
   * NEVER set by matching a name string.
   */
  authoredBySelf: z.boolean(),
  /**
   * The account holder's name(s) exactly as printed on THIS work, taken from
   * the authorship that matched by identifier. Used to wrap the right substring
   * when highlighting — only ever populated for `authoredBySelf` items.
   */
  selfNameVariants: z.array(z.string().max(300)).max(100),
  /** Lightweight denormalized metadata for the curation UI and grouping. */
  meta: z.object({
    year: z.number().int().optional(),
    type: z.string().max(200).optional(),
    doi: z.string().max(1000).optional(),
    /**
     * USER edit of the publication YEAR for a citation item — patched into
     * `csl.issued` BEFORE citeproc (`render/cslOverride.ts`) so every output format
     * shows it identically. Carried across re-sync (the source keeps refreshing
     * underneath); clearing it, or setting it back to the source {@link year},
     * reverts. Effective value: {@link itemEffectiveYear}.
     */
    yearOverride: z.number().int().min(1).max(3000).optional(),
    /**
     * USER edit of the journal / container name for a citation item (e.g. a common
     * abbreviation like "PNAS") — patched into `csl["container-title"]` before
     * citeproc. Carried across re-sync; a blank value, or one equal to the source
     * container-title, reverts. Effective value: {@link itemVenue}.
     */
    venueOverride: z.string().max(500).optional(),
    citedByCount: z.number().int().optional(),
    /** Per-work field-weighted citation impact (OpenAlex `fwci`). Stored so the
     *  FWCI mean can be RECOMPUTED over the curated works (excluding "not mine"). */
    fwci: z.number().optional(),
    /** Whether this work is in the top decile by PUBLICATION-YEAR citations
     *  (OpenAlex `cited_by_percentile_year` ≥ 90) — year-normalized, NOT
     *  field-normalized. Stored so the (research-only) top-10% share recomputes
     *  over curated works; not offered as a displayed metric. */
    topDecile: z.boolean().optional(),
    /** Open-access status from OpenAlex ("gold"/"green"/"hybrid"/"bronze"/"diamond"). */
    oaStatus: z.string().max(200).optional(),
    /** Whether OpenAlex DETERMINED this work's open-access state at build time:
     *  true = open, false = closed, undefined = no determination (or a CV synced
     *  before this field existed). Lets the profile OA share use an honest
     *  denominator — `oaStatus` alone is OA-only, so "closed" and "unknown" are
     *  otherwise indistinguishable. */
    oaIsOpen: z.boolean().optional(),
    /**
     * Open-access full-text URL for THIS work (OpenAlex `open_access.oa_url`, else
     * the `best_oa_location` landing/pdf URL). A direct link to the freely-readable
     * version, surfaced as a "Full text" affordance under the entry on the public
     * page (open-access mission). Only an http(s) URL OpenAlex carried, re-validated
     * at render via `safeHref`; undefined when the work is closed / unknown.
     */
    oaUrl: z.string().max(2048).optional(),
    /**
     * Reuse license of THIS work (e.g. "cc-by", "cc-by-nc-nd"), taken from the
     * OpenAlex location (`primary_location.license`, else `best_oa_location`).
     * Free-form (OpenAlex's own slug) — surfaced for FAIR/open-science display.
     */
    license: z.string().max(200).optional(),
    /** PubMed id (bare numeric, e.g. "12345678"), extracted from OpenAlex `ids.pmid`. */
    pmid: z.string().max(200).optional(),
    /** NIH iCite Relative Citation Ratio for this work (keyed by PMID), folded in
     *  by the iCite enrichment. Field-normalized but biomedical-only; stored so the
     *  RCR mean recomputes over the curated works. Carried across re-sync (the
     *  bounded pass refreshes it when the work's turn comes round again — see
     *  {@link iciteCheckedAt}); a later miss never clears an earlier value. */
    rcr: z.number().optional(),
    /**
     * NIH iCite TRANSLATIONAL indicators for this work, folded in with `rcr` by the
     * iCite enrichment and carried / refreshed the same way (same semantics as
     * `rcr`). BIOMEDICAL-ONLY like RCR — they need a PMID and NIH's
     * clinical-citation network, so non-biomedical works never carry them.
     * `clinicalCitations` = number of clinical articles (guidelines, trials)
     * citing the work (iCite `cited_by_clin` length); `isClinical` = the work is
     * itself a clinical article; `apt` = Approximate Potential to Translate
     * (0..1, a model prediction). Per-work only — never aggregated into a score.
     */
    clinicalCitations: z.number().int().nonnegative().optional(),
    isClinical: z.boolean().optional(),
    apt: z.number().min(0).max(1).optional(),
    /**
     * ISO timestamp of the last time the iCite enrichment EXAMINED this work — set
     * whether or not iCite returned a record (a PMID iCite doesn't index is still
     * a checked work). The rotation sentinel for `enrichCvWithIcite`'s per-sync
     * budget: never-checked works go first, then oldest-checked, so a CV larger
     * than the cap is covered over successive syncs instead of the same head
     * being re-queried forever. Carried across re-sync like {@link rcr}.
     */
    iciteCheckedAt: z.string().optional(),
    /** True when this work is recorded as RETRACTED by EITHER signal: OpenAlex's
     *  `is_retracted` at build, or the Crossref retraction enrichment (`updated-by`/
     *  `relation.is-retracted-by`, publisher- or Retraction-Watch-sourced). The two
     *  are unioned — a true flag is never cleared by the other source, and a
     *  Crossref-sourced `true` is carried across re-sync (the build unions it with
     *  the fresh OpenAlex signal). Surfaced as a research-integrity flag. */
    retracted: z.boolean().optional(),
    /**
     * ISO timestamp of the last Crossref retraction check of this work, set
     * whether or not it came back retracted (rotation sentinel for
     * `enrichCvWithRetractions`, same scheme as {@link iciteCheckedAt}). A work
     * already flagged {@link retracted} is never re-checked (a retraction is
     * not undone). Carried across re-sync.
     */
    retractionCheckedAt: z.string().optional(),
    /** Distinct ISO-3166 alpha-2 country codes across the work's authorships
     *  (OpenAlex `authorships[].countries`), uppercased + deduped, capped at 50.
     *  Stored per work for a later collaboration view; NOT aggregated here. */
    countries: z.array(z.string().max(2)).max(50).optional(),
    /** Number of works this work cites (OpenAlex `referenced_works` length). */
    refCount: z.number().int().nonnegative().optional(),
    /** How many of those references point at the owner's OWN OpenAlex works in the
     *  same sync (self-references). Raw per-work count stored for a later PR; no
     *  self-citation rate is computed or displayed. */
    selfRefs: z.number().int().nonnegative().optional(),
    /**
     * The account holder's CRediT contributor roles on this work (the 14
     * canonical lower-case identifiers of `credit.ts`, in taxonomy order).
     * Either read from the publisher's Crossref deposit for the OWNER's
     * contributor entry (matched by ORCID, never by name) or self-declared in
     * the editor; `creditRolesSource` says which, and a self-declaration is
     * never overwritten by a later Crossref lookup. Carried across re-sync.
     * `.catch(undefined)`: an unknown stored value degrades to "no roles"
     * rather than failing the CV read.
     */
    creditRoles: z.array(z.enum(CREDIT_ROLES)).max(CREDIT_ROLES.length).optional().catch(undefined),
    creditRolesSource: z.enum(CREDIT_ROLE_SOURCES).optional().catch(undefined),
    /**
     * For a DOI-bearing open peer review (Crossref `type:peer-review` item in
     * the Peer Review section): the DOI of the work reviewed
     * (`relation["is-review-of"]`), bare + lower-cased, when the publisher
     * deposited it. Provenance only — never used for matching.
     */
    reviewOf: z.string().max(1000).optional(),
    /**
     * Open data / code links for THIS work — the datasets, accessions and code
     * repositories the work is based on, from Europe PMC's data links (text-mined +
     * publisher-asserted accessions), Crossref relations (`is-supplemented-by` /
     * `has-part` / `references` to a data/code DOI) and the owner's own DataCite
     * deposits that declare a relation to the paper. Identifier-derived only —
     * never name-matched; figshare excluded project-wide. Capped at 20; the `kind`
     * is a display classification inferred in `canonical/dataLinks.ts`. Carried
     * across re-sync (the lookup is bounded per sync) and merged with new finds.
     */
    dataLinks: z.array(DataLinkSchema).max(20).optional(),
    /**
     * Whether Europe PMC records this work as HAVING associated data (`hasData`) —
     * true/false when Europe PMC indexes the work, undefined otherwise. Factual
     * open-science metadata (an input to a future "open-science footprint"), never
     * an evaluative score.
     */
    hasDataStatement: z.boolean().optional(),
    /**
     * ISO timestamp of the last time the data-links enrichment EXAMINED this work
     * — set whether the lookup found anything or not (a miss is still a checked
     * work). This is the rotation sentinel for `enrichCvWithDataLinks`'s per-sync
     * budget: without it, a work Europe PMC never indexed and Crossref has no
     * relation for (so {@link dataLinks} and {@link hasDataStatement} both stay
     * undefined) looked permanently "unchecked" and was re-queried every sync,
     * starving the tail of a CV with more than the per-sync cap of such works.
     * Undefined for a work never yet examined. Carried across re-sync like
     * {@link dataLinks}.
     */
    dataLinksCheckedAt: z.string().optional(),
    /**
     * ISO timestamp of the last data-links ATTEMPT on this work — stamped on
     * every work the pass examined, including one whose Europe PMC search or data-links
     * call failed or was skipped by the open circuit breaker. Only the ROTATION
     * reads it: {@link dataLinksCheckedAt} means a COMPLETED lookup, so without a
     * separate attempt stamp a work that fails on every call stays "never
     * examined", holds the head of the queue and starves the tail of the CV —
     * the failure that stalled the OA.Works pass in production (see
     * {@link selfArchivingTriedAt}). An incomplete lookup is still retried on the
     * next sync, behind the works waiting for their first one. Carried across
     * re-sync like {@link dataLinks}, and — like {@link dataLinksCheckedAt} and
     * unlike the self-archiving sentinels — NOT stripped from the public
     * projection: a lookup date is no editorial-workflow signal, and
     * {@link dataLinks} itself is public.
     */
    dataLinksTriedAt: z.string().optional(),
    /**
     * Replication studies FReD (FORRT Replication Database, CC-BY) recorded of THIS
     * work, folded in by the FORRT enrichment (DOI-matched — auto-included, no
     * review flag). Capped at 10; outcomes are FReD's own labels (e.g.
     * "success"/"failure"/"mixed"/"informative failure"), kept verbatim.
     */
    replications: z
      .array(
        z.object({
          doi: z.string().max(1000).optional(),
          outcome: z.string().max(200).optional(),
          ref: z.string().max(2000).optional(),
          url: z.string().max(2048).optional(),
        }),
      )
      .max(10)
      .optional(),
    /**
     * Set when THIS work IS a replication study FReD recorded — the original work
     * it replicates. DOI-matched — auto-included, no review flag.
     */
    replicationOf: z
      .object({
        doi: z.string().max(1000),
        ref: z.string().max(2000).optional(),
      })
      .optional(),
    /**
     * ISO timestamp of the last FORRT/FReD replication-evidence check for THIS
     * work, set by the FORRT enrichment whether or not a match was found —
     * unlike {@link replications}/{@link replicationOf}, which are set only on
     * a hit. A genuine miss still "graduates" the work out of the enrichment
     * queue, so the bounded per-sync check (capped well below most CVs' size)
     * rotates through never-checked works first and doesn't re-query the same
     * first page forever. Carried across re-sync like the fields above.
     */
    replicationsCheckedAt: z.string().optional(),
    /** ROR id of the institution this item was canonicalized to, when ROR matched. */
    rorId: z.string().max(2048).optional(),
    /**
     * Canonical institution NAME for a positions/education entry (ORCID org or
     * OpenAlex affiliation, post-ROR canonicalization). Stored so a renderer can
     * locate the institution substring inside the formatted line and link it to
     * its ROR record. Additive + optional; not used for matching.
     */
    institution: z.string().max(500).optional(),
    /**
     * Localized institution display names by language subtag (e.g.
     * `{ ja: "名古屋大学", fr: "Université de Nagoya" }`), from ROR's multilingual
     * `names[]`, restricted to the UI languages. A renderer shows the variant in
     * the CV's own language when present, falling back to {@link institution}
     * (ROR's `ror_display`). Additive + optional; populated on re-sync.
     */
    institutionNames: z.record(z.string().max(35), z.string().max(500)).optional(),
    /**
     * The institution's homepage URL, from ROR's `links[]` (`type:"website"`),
     * captured on a confident ROR match. A renderer links the institution name to
     * this site — the click target a reader expects — in preference to the ROR
     * record page; the ROR id (`rorId`) remains the persistent identifier and the
     * link fallback when no website is recorded. Additive + optional; only an
     * http(s) URL ROR carried, re-validated at render via `safeHref`.
     */
    institutionUrl: z.string().max(2048).optional(),
    /**
     * SOURCE role/title for a positions/education entry (ORCID `role-title`, e.g.
     * "Assistant Professor", "PharmD"). Refreshed from the source each build, like
     * {@link CvItem.displayText}. Undefined when the source carries none (e.g. an
     * OpenAlex-inferred affiliation, which has no job title). Read as discrete data
     * by the editor (the fillable "Role / title" field) and the public JSON-LD.
     */
    roleTitle: z.string().max(500).optional(),
    /**
     * USER edit of the role/title for a source-derived positions/education entry —
     * the value typed into the editor's "Role / title" field. Carried across
     * re-sync (like {@link CvItem.displayTextOverride}) and wins over the source
     * {@link roleTitle}; a blank value, or one equal to the source role, clears it
     * (revert to source). The effective role is {@link itemRoleTitle}.
     */
    roleTitleOverride: z.string().max(500).optional(),
    /** Source department/sub-unit for a positions/education entry (ORCID `department-name`). */
    department: z.string().max(500).optional(),
    /**
     * The ENTRY's own link, as recorded at the source (ORCID's `url` on an
     * affiliation: employment, education, distinction, membership, service,
     * invited position) — the page that documents THIS record: a team page, a
     * society's member listing, an award announcement. Refreshed from the source
     * on every build, like {@link roleTitle}.
     *
     * NOT {@link institutionUrl}: that is the ORGANISATION's homepage resolved
     * from ROR, shared by every entry at that institution. The two are rendered
     * in different places for that reason — the institution name links to its
     * homepage, this link sits beside the entry.
     *
     * Only an http(s) URL the source carried (gated in `orcid/client.ts`),
     * re-validated at render through `safeHref`. Undefined when the record
     * carries none — which is the common case.
     */
    entryUrl: z.string().max(2048).optional(),
    /**
     * USER edit of {@link entryUrl} for an entry — the editor's "Link" field.
     * Carried across re-sync (like {@link roleTitleOverride}) and wins over the
     * source value; a blank value, or one equal to the source URL, clears it
     * (revert to source). The effective link is {@link itemEntryUrl}.
     */
    entryUrlOverride: z.string().max(2048).optional(),
    /**
     * True when a positions/education/distinction entry was asserted on the ORCID
     * record by a TRUSTED ORGANIZATION (ORCID Member API) rather than self-entered
     * by the account holder — surfaced as a "verified" signal so an
     * institution-confirmed role reads differently from a self-entered one. Absent
     * for self-entered ORCID entries and for OpenAlex-inferred affiliations.
     */
    verified: z.boolean().optional(),
    /**
     * Display name of the trusted organisation that asserted a {@link verified}
     * entry (ORCID `source-name`), so the rendered "Verified by …" mark can name
     * the confirming party. Only ever present alongside `verified`.
     */
    verifiedBy: z.string().max(500).optional(),
    /**
     * USER edit of the department/sub-unit for a source-derived positions/education
     * entry — the "Edit details" field. Carried across re-sync (like
     * {@link roleTitleOverride}) and wins over the source {@link department}; a blank
     * value, or one equal to the source, clears it. Effective value: {@link itemDepartment}.
     */
    departmentOverride: z.string().max(500).optional(),
    /** Start year of a positions/education entry's date range (for re-deriving the line). */
    startYear: z.number().int().optional(),
    /** End year of a positions/education entry's date range; undefined = ongoing ("present"). */
    endYear: z.number().int().optional(),
    /**
     * USER edit of the institution NAME for a source-derived positions/education
     * entry. Carried across re-sync (like {@link roleTitleOverride}) and wins over
     * the source {@link institution}. Editing it makes the text authoritative —
     * its ROR auto-link/localized variant no longer applies (the user's spelling
     * is shown verbatim). Cleared (blank, or equal to the source name) to revert.
     */
    institutionOverride: z.string().max(500).optional(),
    /**
     * USER edit of the date range for a source-derived positions/education entry.
     * When set it REPLACES the source {@link startYear}/{@link endYear} entirely;
     * an absent `endYear` inside it means ongoing/"present". Carried across re-sync;
     * cleared to revert to the source dates. The effective range is {@link itemDateRange}.
     */
    dateRangeOverride: z
      .object({
        startYear: z.number().int().optional(),
        endYear: z.number().int().optional(),
      })
      .optional(),
    // ── Structured supervision / mentoring record (supervision section only) ──
    // ORCID carries no supervision data, so these are OWNER-ENTERED; the item
    // stays `source: "manual"` and survives re-sync with the rest of the carried
    // user sections (build.ts). All optional: a supervision entry with none of
    // them renders as the free-text line it always did. `institution`/`rorId`/
    // `startYear`/`endYear` above are reused (the record's host institution and
    // the supervision period — `endYear` undefined = still running).
    /**
     * The supervisee's personal name — THIRD-PARTY personal data the owner
     * publishes. The editor reminds the owner to publish it only with the person's
     * agreement, and `display.hideSuperviseeNames` replaces it with a degree-level
     * noun ("PhD student") on the public page + every export (the name stays in
     * the editor). Stripped from the public projection when that toggle is on.
     */
    superviseeName: z.string().max(120).optional(),
    /** Degree / career level of the supervisee (closed vocabulary, see DEGREE_LEVELS). */
    degreeLevel: z.enum(DEGREE_LEVELS).optional().catch(undefined),
    /** The owner's role in the supervision (closed vocabulary, see SUPERVISION_ROLES). */
    supervisionRole: z.enum(SUPERVISION_ROLES).optional().catch(undefined),
    /** Outcome / state of the supervision (closed vocabulary, see SUPERVISION_STATUSES). */
    status: z.enum(SUPERVISION_STATUSES).optional().catch(undefined),
    /** Thesis / dissertation title. Gap-filled from Crossref/DataCite by DOI when blank. */
    thesisTitle: z.string().max(300).optional(),
    /** Thesis DOI (bare "10.…/…" form). Deliberately NOT `csl.DOI`/`meta.doi`, so a
     *  thesis can never be mistaken for one of the owner's own works by the
     *  re-sync DOI reconciliation. */
    thesisDoi: z.string().max(1000).optional(),
    /** Thesis / repository landing URL (used when there is no DOI; re-validated at render). */
    thesisUrl: z.string().max(2048).optional(),
    /** "Where they went next" — the supervisee's current position, optional. */
    currentPosition: z.string().max(160).optional(),
    /**
     * Funder identifier for a grant item (interoperable funding metadata). The
     * OpenAlex funder id (e.g. "https://openalex.org/F4320332161") or the ORCID
     * funding's disambiguated-organization identifier (FundRef/ROR/GRID). Additive
     * + optional — never invented; left undefined when the source carries none.
     */
    funderId: z.string().max(2048).optional(),
    /** Human-readable funder name for a grant item (OpenAlex `funder_display_name` / ORCID org name). */
    funderName: z.string().max(1000).optional(),
    /** Award / grant number for a grant item (OpenAlex `awards[].funder_award_id` / ORCID grant external id). */
    awardId: z.string().max(500).optional(),
    /**
     * The funders acknowledged on a CITATION item — OpenAlex `awards[]` reduced to
     * the funder id (canonical URL form, "https://openalex.org/F…"), its display
     * name and the award number as printed on the work. Paper-level source
     * metadata (often a co-author's funding), stored per work so a later funder
     * join (matching a work's funder against the owner's OWN ORCID / Crossref
     * grants) needs no global re-sync. NAMESPACE CAVEAT for that join: grant
     * items' {@link funderId} carries the ORCID disambiguated-organization id
     * (FUNDREF / ROR / GRID) or a bare FundRef DOI (Crossref grants), and only
     * borrows the OpenAlex `F…` form when an award number matched — so a funder
     * JOIN across the two needs an OpenAlex `/funders` ids crosswalk (FundRef /
     * ROR / Wikidata) or award-number matching, never a string equality on ids.
     * For a work OpenAlex returned this sync it is rebuilt from the source
     * (deduped by funder id + award number, sorted by (id, awardId), bounded at
     * build); a work the sync CARRIES from the previous document instead
     * (manual, DOI-claimed, orcid-doi candidates — `carryOverUserItems`) keeps
     * its previous value verbatim. STRIPPED from every public surface for now
     * (living page, downloads, OAI-PMH, frozen versions, anonymous preview) —
     * not a render input, and nothing that could read as a funder-compliance
     * signal ships before that join decides what is shown; the owner's own JSON
     * export and the account data export keep it. Degrades PER ENTRY: a
     * malformed stored entry is dropped and the well-formed ones survive; a
     * stored value that is not an array (or over the cap) degrades to
     * `undefined` rather than failing the CV read. Never `[]` after parse.
     */
    funders: z
      .array(
        z
          .object({
            id: z.string().max(2048),
            name: z.string().max(1000).optional(),
            awardId: z.string().max(500).optional(),
          })
          // Per-entry degradation: a bad entry becomes a hole (filtered below),
          // so one `name: null` does not take the other funders with it. The
          // published JSON Schema is unchanged by this (`.optional()` inside an
          // array is transparent; a `catch(undefined)` adds no `default`).
          .optional()
          .catch(undefined),
      )
      .max(20)
      .transform((entries) => {
        const kept = entries.filter((e) => e !== undefined);
        return kept.length > 0 ? kept : undefined;
      })
      .optional()
      .catch(undefined),
    /**
     * ISO timestamp of the build that last fetched this item from a LIVE source
     * (openalex/orcid/…). Per-item freshness for FAIR provenance; undefined for
     * purely manual entries that were never re-fetched.
     */
    lastVerifiedAt: z.string().optional(),
    /** The account holder's authorship role on this work ("first"/"last"/"corresponding"). */
    authorRole: z.string().max(200).optional(),
    /** Total number of authors on the work. */
    authorCount: z.number().int().optional(),
    /** The account holder's 1-based position among the authors (authorship table). */
    authorPosition: z.number().int().optional(),
    /** Whether the account holder is a corresponding author on this work. */
    isCorresponding: z.boolean().optional(),
    /**
     * Bare ORCID iDs of this work's CO-AUTHORS (the account holder's own ORCID
     * excluded), captured from OpenAlex authorships at build time. Identifier
     * data ONLY — never a name. Drives server-side resolution of co-authors who
     * ALSO have a published + search-indexable SigmaCV CV, surfaced solely as
     * schema.org `knows` links in the public JSON-LD (never an inline citation
     * link, never name-matched). STRIPPED by {@link projectCvForPublic} so the
     * raw list never reaches the machine downloads; resolution runs on the
     * stored (unprojected) document, server-side only. Bounded at build.
     */
    coauthorOrcids: z.array(z.string().max(50)).max(300).optional(),
    /**
     * Which identifier matched the account holder on this work: "orcid" (strong),
     * "openalex-id", "both", or "claimed" (no identifier match — the user asserted
     * ownership when adding the work by DOI). Recorded so the disambiguation-error
     * study can stratify assertions by how the (possibly wrong) match was made.
     */
    matchBasis: z.enum(["orcid", "openalex-id", "both", "claimed"]).optional(),
    /**
     * True when the user added this work themselves by DOI (fetched from OpenAlex
     * but not attributed to their author profile). The metadata is still from the
     * source — only the ownership is user-asserted. Marked so re-sync preserves it
     * (it won't be re-fetched) and the disambiguation study can use the
     * false-negative correction signal (the mirror of "not mine").
     */
    claimed: z.boolean().optional(),
    /**
     * Whether this citation is a peer-reviewed output (computed at build from the
     * work type + venue). false for preprints, datasets, editorials, etc. Drives
     * the "peer-reviewed only" display filter. Undefined for non-citation items.
     */
    peerReviewed: z.boolean().optional(),
    /**
     * Ids of the entries this one replaced in the sync that built it: the same deposit,
     * from another source or under another version's DOI. An edit the owner made to one of them during that sync is
     * carried over by it (`mergeEdits.ts`). Gone once that source answers again; never public.
     */
    replaces: z.array(z.string()).optional(),
    /** True when this item's metadata was gap-filled from Crossref (source display). */
    enriched: z.boolean().optional(),
    /**
     * A computed disambiguation/review hint (see {@link REVIEW_FLAGS}). Advisory
     * only — never hides the item; the user decides. A closed enum (typed
     * everywhere, no untrusted free-text); an unknown stored value degrades to
     * `undefined` rather than failing the CV read.
     */
    reviewFlag: z.enum(REVIEW_FLAGS).optional().catch(undefined),
    /**
     * Cross-source DUPLICATE hint (set with `reviewFlag === "duplicate"`). Points
     * at the richer/"representative" item this one likely duplicates, with the
     * detector's confidence tier + typed relationship. ADVISORY only — never
     * hides the item; the user decides. RECOMPUTED every build (never trusted
     * stale); a "not a duplicate" dismissal is persisted separately in
     * `display.dismissedDuplicates`. Closed enums (no untrusted free-text); an
     * unknown stored value degrades rather than failing the whole CV read.
     */
    duplicateOf: z
      .object({
        /** Item id of the representative (the work to keep). */
        itemId: z.string().max(1024),
        // `.default()` as well as `.catch()`: both make a missing `tier` parse to
        // "weak", but only `.default()` also marks it optional in the published
        // INPUT JSON Schema (Zod 4.5 stopped inferring that from `.catch()`), so
        // the schema keeps matching what the parser actually accepts.
        tier: z.enum(DUPLICATE_TIERS).default("weak").catch("weak"),
        relationship: z.enum(DUPLICATE_RELATIONSHIPS).optional().catch(undefined),
        /** Stable id of the duplicate group (the representative's id). */
        groupId: z.string().max(1024),
      })
      .optional()
      .catch(undefined),
    /**
     * The work's primary OpenAlex research topic, reduced to its FIELD and DOMAIN
     * display names (e.g. `{ field: "Oncology", domain: "Health Sciences" }`) — the
     * top two levels of OpenAlex's topic taxonomy. Denormalized source metadata
     * (like {@link authorRole}); used only by the misattribution heuristic to detect
     * a cross-domain mismatch with the rest of the profile. Optional — absent for
     * older records or works OpenAlex hasn't topic-classified. STRIPPED from the
     * public projection (internal signal, not a render input).
     */
    topic: z
      .object({
        field: z.string().max(300).optional(),
        domain: z.string().max(300).optional(),
      })
      .optional()
      .catch(undefined),
    /**
     * ROR ids of the institutions on the account holder's OWN authorship of this work
     * (their affiliation as printed on this paper, from OpenAlex). Denormalized source
     * metadata; used only by the misattribution heuristic's affiliation check (does
     * this paper's institution ever match one the user is actually associated with).
     * Bounded; institutions without a ROR contribute nothing. STRIPPED from the public
     * projection (internal signal, not a render input).
     */
    workInstitutions: z.array(z.string().max(2048)).max(50).optional().catch(undefined),
    /**
     * Misattribution hint (set with `reviewFlag === "likely-misattributed"`): an
     * OpenAlex-author-id-only match (no confirming ORCID on the paper) that disagrees
     * with the rest of the identifier-confirmed profile on ≥2 strong signals — a
     * probable over-merge of a same-name researcher. `score` (0..1) ranks confidence;
     * `signals` lists which checks fired (see {@link MISATTRIBUTION_SIGNALS}), driving
     * the editor's "why" copy and the consent-gated disambiguation study. ADVISORY
     * only — never hides the item; the user decides. RECOMPUTED every build (never
     * trusted stale). STRIPPED from the public projection. An unknown stored value
     * degrades to `undefined` rather than failing the whole CV read.
     */
    misattribution: z
      .object({
        score: z.number().min(0).max(1),
        signals: z.array(z.enum(MISATTRIBUTION_SIGNALS)).max(MISATTRIBUTION_SIGNALS.length),
      })
      .optional()
      .catch(undefined),
    /**
     * Independent citation count from OpenCitations (the OpenCitations Index),
     * folded in by the OpenCitations enrichment. A SECOND, independently-computed
     * count alongside OpenAlex's `citedByCount` — the two rarely agree exactly (each
     * indexes a different citing-reference corpus), so surfacing both is an
     * honest-provenance signal rather than a "more accurate" replacement. Keyed by
     * DOI; undefined for works with no DOI or no OpenCitations record. Carried
     * across re-sync and refreshed when the work's turn comes round again (see
     * {@link openCitationsCheckedAt}).
     */
    citedByOpenCitations: z.number().int().min(0).optional(),
    /**
     * ISO timestamp of the last OpenCitations lookup for this work, set on a hit
     * or a miss (rotation sentinel for `enrichCvWithOpenCitations`, same scheme
     * as {@link iciteCheckedAt}). Carried across re-sync.
     */
    openCitationsCheckedAt: z.string().optional(),
    /**
     * Source-repository URL for a datasets/software item (e.g. a GitHub/GitLab/
     * Codeberg/Bitbucket URL), when one could be identified from the source record.
     * Used as the Software Heritage lookup key ("origin"), and rendered as the
     * "Source code" link in a Software entry's details line (HTML only; an http(s)
     * URL the source carried, re-validated at render via `safeHref`).
     */
    repositoryUrl: z.string().max(2048).optional(),
    /**
     * Released version of a software deposit (DataCite `version`, e.g. "1.2.0"),
     * shown in a Software entry's details line when present. Free-form, bounded.
     */
    version: z.string().max(100).optional(),
    /**
     * Software Heritage identifier for the archived snapshot of this item's source
     * repository (`swh:1:snp:<40-hex>`), folded in by the Software Heritage
     * enrichment. Only ever set from a "require_snapshot=true" visit — i.e. the
     * repository IS archived — so its presence alone means "archived". Carried
     * across re-sync (an archived repository stays archived; the pass only
     * re-checks items that have no SWHID yet).
     */
    swhid: z
      .string()
      .regex(/^swh:1:snp:[0-9a-f]{40}$/)
      .optional(),
    /** ISO date of the Software Heritage snapshot recorded in {@link swhid}. */
    swhArchivedAt: z.string().max(64).optional(),
    /**
     * ISO timestamp of the last Software Heritage lookup for this item, set on a
     * hit, a "not archived" miss, a refusal or no answer (rotation sentinel for
     * `enrichCvWithSoftwareHeritage`, same scheme as {@link iciteCheckedAt}).
     * Carried across re-sync.
     */
    swhCheckedAt: z.string().optional(),
    /**
     * Public evaluations of a preprint (Sciety-aggregated peer review / curation),
     * folded in by the Sciety enrichment. Each entry names the evaluating GROUP
     * (e.g. "eLife", "PREreview"), the evaluation TYPE (DocMaps vocabulary, e.g.
     * "evaluation-summary" / "review-article"), a link to the evaluation, and its
     * date. Capped at 10 (Sciety itself is the fuller record). Additive, opt-in
     * display — never affects inclusion or ordering. Carried across re-sync and
     * refreshed when the preprint's turn comes round again (see
     * {@link publicEvaluationsCheckedAt}).
     */
    publicEvaluations: z
      .array(
        z.object({
          group: z.string().max(300),
          type: z.string().max(100),
          url: z.string().max(2048),
          date: z.string().max(64).optional(),
        }),
      )
      .max(10)
      .optional(),
    /**
     * ISO timestamp of the last Sciety lookup for this preprint, set on a hit or
     * a miss (rotation sentinel for `enrichCvWithSciety`, same scheme as
     * {@link iciteCheckedAt}). Carried across re-sync.
     */
    publicEvaluationsCheckedAt: z.string().optional(),
    /**
     * The publisher's self-archiving policy for THIS journal article as OA.Works
     * records it (`oaworks/client.ts`): whether a copy may be self-archived, which
     * versions, where, the embargo (OA.Works' own end date for this article), the
     * licence of the deposited copy, the publisher's required statement (quoted
     * verbatim, never translated), the record's own last-update date and an
     * archived copy of the policy, plus when SigmaCV retrieved it. Stored only for
     * a countable journal article with no open copy found and a DOI, and only by
     * the OWNER's sync (`archiving/selfArchivingPass.ts`) — never by the anonymous
     * preview build — for the owner worklist's rights line: help, never a verdict.
     * Carried across re-sync and refreshed when the work's turn comes round
     * ({@link selfArchivingCheckedAt}); an OA.Works "no record" answer clears it,
     * a failed call keeps it. STRIPPED from every public surface (living page,
     * downloads, OAI-PMH, frozen versions, anonymous preview); the owner's own
     * exports and the account data export keep an OA.Works record, never an Open
     * Policy Finder one (licensed for the editor only: `cv/licensedPolicies.ts`).
     * A malformed stored value degrades to `undefined` rather than failing the CV
     * read.
     */
    selfArchiving: z
      .object({
        /** Who recorded the policy: OA.Works (by DOI) or Jisc Open Policy Finder (by ISSN). */
        source: z.enum(["oa.works", "open-policy-finder"]),
        canArchive: z.boolean(),
        versions: z
          .array(z.enum(["submittedVersion", "acceptedVersion", "publishedVersion"]))
          .max(3),
        embargoMonths: z.number().int().min(0).max(600).optional(),
        embargoEnd: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        locations: z.array(z.string().max(100)).max(8),
        licence: z.string().max(100).optional(),
        depositStatement: z.string().max(2000).optional(),
        recordUpdated: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        policyUrl: z
          .string()
          .max(2048)
          .regex(/^https?:\/\//i)
          .optional(),
        /** The route's conditions, verbatim (Open Policy Finder only). */
        conditions: z.array(z.string().max(500)).max(8).optional(),
        /**
         * Open Policy Finder only: every route of the journal's policy SigmaCV may
         * name — the fields above are the sync's default; the worklist row picks the
         * one for its destination, today. Also what a newly added article in the
         * journal reuses within the week, instead of asking again.
         */
        routes: z
          .array(
            z.object({
              versions: z
                .array(z.enum(["submittedVersion", "acceptedVersion", "publishedVersion"]))
                .min(1)
                .max(3),
              embargoMonths: z.number().int().min(0).max(600),
              locations: z.array(z.string().max(100)).max(8),
              licence: z.string().max(100).optional(),
              conditions: z.array(z.string().max(500)).max(8).optional(),
            }),
          )
          .max(8)
          .optional(),
        retrievedAt: z.string().max(64),
      })
      .optional()
      .catch(undefined),
    /**
     * ISO timestamp of the last OA.Works lookup for this work that got an ANSWER
     * (a record, or "no record"; a failed call leaves it as it was, so the work
     * is retried) — the rotation sentinel of the self-archiving pass, same scheme
     * as {@link iciteCheckedAt}. Carried across re-sync; owner-only.
     */
    selfArchivingCheckedAt: z.string().optional(),
    /**
     * ISO timestamp of the last OA.Works lookup ATTEMPT for this work — stamped
     * on every work the pass examined, a failed or timed-out call included. Only
     * the ROTATION reads it: without it a DOI whose record OA.Works computes
     * slowly stays "never examined", holds the head of the queue and spends the
     * pass budget on every sync, so the rest of the CV is never asked about
     * (production, 2026-09-16: two such works, 38 deferred, per sync). The
     * seven-day refresh window still keys on {@link selfArchivingCheckedAt}, so a
     * failed work is retried on the NEXT sync — behind the works that have never
     * been examined, and behind those examined longer ago, not in front of them. Carried across re-sync; owner-only,
     * stripped from every public surface with the record itself.
     */
    selfArchivingTriedAt: z.string().optional(),
    /**
     * When Jisc Open Policy Finder last ANSWERED (a record, or none) for this
     * work's journal — apart from the answer stamp, so a journal it has no record
     * of is not asked again within the week even when the OA.Works fallback fails.
     */
    selfArchivingOpfAt: z.string().optional(),
    /**
     * The ISSN Open Policy Finder was asked about for {@link selfArchivingOpfAt}.
     * Its answer is this work's journal's only while the work still lists that
     * ISSN: a work whose ISSNs changed is asked again, and the answer is never
     * reused for another journal.
     */
    selfArchivingOpfIssn: z.string().max(9).optional().catch(undefined),
    /**
     * Copies of this closed journal article that ALREADY sit in a repository —
     * HAL, Europe PMC, an OpenAIRE-harvested repository, Zenodo — as the owner
     * sync's repository-copies pass found them by DOI
     * (`archiving/repositoryCopiesPass.ts`), because OpenAlex misses deposits
     * routinely (2026-09-16: 17 of 51 closed articles of one CV had a HAL record
     * it did not know). `hasFile` false = a metadata-only notice: the deposit then
     * means adding the file to it, not creating a duplicate. Only what the owner
     * worklist prints is kept. Carried across re-sync while the DOI is unchanged,
     * refreshed when the work's turn comes round ({@link repositoryCopiesCheckedAt});
     * a "nothing anywhere" answer clears it, a failed call keeps it. STRIPPED
     * from every public surface like {@link selfArchiving}; a malformed stored
     * value degrades to `undefined` rather than failing the CV read.
     */
    repositoryCopies: z
      .array(
        z.object({
          source: z.enum(["hal", "europepmc", "openaire", "zenodo"]),
          id: z.string().max(100),
          url: z
            .string()
            .max(2048)
            .regex(/^https:\/\//i),
          hasFile: z.boolean(),
          name: z.string().max(200).optional(),
          recorded: z
            .string()
            .regex(/^\d{4}-\d{2}-\d{2}$/)
            .optional(),
          retrievedAt: z.string().max(64),
        }),
      )
      .max(8)
      .optional()
      .catch(undefined),
    /** ISO timestamp of the last repository-copies lookup that got an ANSWER; the
     *  pass's refresh sentinel, same scheme as {@link selfArchivingCheckedAt}. Owner-only. */
    repositoryCopiesCheckedAt: z.string().optional(),
    /** ISO timestamp of the last repository-copies lookup ATTEMPT, a failed one
     *  included — the rotation sentinel, same scheme as {@link selfArchivingTriedAt}. Owner-only. */
    repositoryCopiesTriedAt: z.string().optional(),
    /**
     * The clinical practice guidelines that cite this work, as the owner sync's
     * guideline-citations pass found them (`pubmed/guidelineCitationsPass.ts`):
     * iCite's clinical citers of the work's PMID, kept when PubMed types them as
     * a guideline or consensus statement. Newest first, capped. For the editor's
     * row chip and the starter drafts only — never rendered on the CV, stripped
     * from every public surface like {@link selfArchiving}. Carried across
     * re-sync (PMID-keyed), refreshed when the work's turn comes round
     * ({@link guidelineCitationsCheckedAt}); an answered "none" clears it, a
     * failed call keeps it. A malformed stored value degrades to `undefined`.
     */
    guidelineCitations: z
      .array(
        z.object({
          pmid: z.string().max(20),
          title: z.string().max(500),
          source: z.string().max(200).optional(),
          year: z.number().int().optional(),
        }),
      )
      .max(20)
      .optional()
      .catch(undefined),
    /** ISO timestamp of the last guideline-citations lookup that got an ANSWER; the
     *  pass's refresh sentinel, same scheme as {@link selfArchivingCheckedAt}. Owner-only. */
    guidelineCitationsCheckedAt: z.string().optional(),
    /** ISO timestamp of the last guideline-citations lookup ATTEMPT, a failed one
     *  included — the rotation sentinel, same scheme as {@link selfArchivingTriedAt}. Owner-only. */
    guidelineCitationsTriedAt: z.string().optional(),
    /**
     * ISO-3166 alpha-2 codes of the account holder's OWN authorship of this work
     * (OpenAlex `authorships[].countries` on the self-matched authorship — the
     * affiliation country printed on the paper), upper-case, deduped, bounded at
     * 10. Drives the owner worklist's statutory line
     * (`archiving/statutoryRights.ts`). Owner-only; STRIPPED from the public
     * projection (internal signal, not a render input).
     */
    workCountries: z
      .array(z.string().regex(/^[A-Z]{2}$/))
      .max(10)
      .optional()
      .catch(undefined),
  }),
});
export type CvItem = z.infer<typeof CvItemSchema>;

/**
 * Single source of truth for "should this item be left off the rendered CV?".
 * True when the user hid it (display) OR asserted it isn't theirs (disambiguation).
 * Every renderer routes through `visibleItems`, which uses this.
 */
export function isHidden(item: Pick<CvItem, "included" | "notMine">): boolean {
  return !item.included || item.notMine === true;
}

/**
 * The effective display string for a non-citation entry item: the user's
 * `displayTextOverride` when set, otherwise the source-built `displayText`. Every
 * renderer and the editor route through this so a user's edit of a Positions /
 * Education line shows everywhere, while the source value keeps refreshing
 * underneath (and can be restored by clearing the override). Returns undefined
 * for items that carry neither (e.g. citation items, which render via citeproc).
 */
export function itemDisplayText(
  item: Pick<CvItem, "displayText" | "displayTextOverride">,
): string | undefined {
  return item.displayTextOverride ?? item.displayText;
}

/**
 * The effective role/title for a positions/education item: the user's
 * `meta.roleTitleOverride` when set, otherwise the source-built `meta.roleTitle`.
 * The editor binds the "Role / title" field to this (so a user edit shows while
 * the source value refreshes underneath, restorable by clearing the override),
 * and the line re-derive ({@link rederiveEntryLine}) uses it. Returns undefined
 * when the item has neither (e.g. an OpenAlex position the user hasn't titled).
 */
export function itemRoleTitle(item: Pick<CvItem, "meta">): string | undefined {
  return item.meta.roleTitleOverride ?? item.meta.roleTitle;
}

/**
 * The effective LINK for an entry item: the user's `meta.entryUrlOverride` when
 * set, otherwise the source `meta.entryUrl` (ORCID's URL for that activity).
 * Every renderer reads the link through this, and re-validates it via
 * `safeHref` — a stored value is source- or user-supplied, never trusted markup.
 */
export function itemEntryUrl(item: Pick<CvItem, "meta">): string | undefined {
  return item.meta.entryUrlOverride ?? item.meta.entryUrl;
}

/**
 * The effective institution NAME for a positions/education item: the user's
 * `meta.institutionOverride` when set, otherwise the source `meta.institution`.
 * A renderer localizes + ROR-links the SOURCE name only; an override is shown
 * verbatim (the user's spelling wins, no link).
 */
export function itemInstitution(item: Pick<CvItem, "meta">): string | undefined {
  return item.meta.institutionOverride ?? item.meta.institution;
}

/**
 * The effective publication YEAR for a citation item: the user's
 * `meta.yearOverride` when set, otherwise the source `meta.year`. The editor binds
 * its year field to this; `render/cslOverride.ts` patches `csl.issued` with it so
 * the rendered citation matches in every format.
 */
export function itemEffectiveYear(item: Pick<CvItem, "meta">): number | undefined {
  return item.meta.yearOverride ?? item.meta.year;
}

/**
 * The effective journal / container name for a citation item: the user's
 * `meta.venueOverride` when set, otherwise the source `csl["container-title"]`.
 * The editor binds its venue field to this; `render/cslOverride.ts` patches the
 * CSL with it. Returns undefined when the item carries neither.
 */
export function itemVenue(item: Pick<CvItem, "csl" | "meta">): string | undefined {
  const source =
    typeof item.csl?.["container-title"] === "string" ? item.csl["container-title"] : undefined;
  return item.meta.venueOverride ?? source;
}

/**
 * The effective department/sub-unit for a positions/education item: the user's
 * `meta.departmentOverride` when set, otherwise the source `meta.department`.
 */
export function itemDepartment(item: Pick<CvItem, "meta">): string | undefined {
  return item.meta.departmentOverride ?? item.meta.department;
}

/**
 * The effective date range for a positions/education item: the user's
 * `meta.dateRangeOverride` when set (an absent `endYear` = ongoing), otherwise
 * the source `meta.startYear`/`meta.endYear`. Used to re-derive the line and to
 * localize the "present"/"until" term at render.
 */
export function itemDateRange(item: Pick<CvItem, "meta">): {
  startYear?: number;
  endYear?: number;
} {
  return (
    item.meta.dateRangeOverride ?? { startYear: item.meta.startYear, endYear: item.meta.endYear }
  );
}

/**
 * Whether a supervision item carries a STRUCTURED record — at least one of the
 * fields that give it a lead line (supervisee name, degree level, role) or a
 * thesis title. Such an item renders as the two-line supervision record; one
 * without renders its free-text line unchanged. Dates/status alone don't make an
 * entry structured (there'd be nothing to lead the line with). Shared by the
 * renderers, the summary helper and the narrative-evidence extractor.
 */
export function hasStructuredSupervision(item: Pick<CvItem, "meta">): boolean {
  const m = item.meta;
  return Boolean(
    m.superviseeName?.trim() || m.degreeLevel || m.supervisionRole || m.thesisTitle?.trim(),
  );
}

/**
 * The institution NAME to display for a positions/education item in a given CV
 * locale: ROR's localized variant in the CV's language (`meta.institutionNames`)
 * when one exists, otherwise the canonical `meta.institution` (ROR `ror_display`,
 * not forced to English). Pure; the renderers use it both to substitute the name
 * into the formatted line and to locate it for the ROR link, so the two stay in
 * agreement. Returns undefined only when the item carries no institution at all.
 */
export function displayInstitution(item: Pick<CvItem, "meta">, locale: string): string | undefined {
  const base = item.meta.institution;
  const names = item.meta.institutionNames;
  if (!base || !names) return base;
  const lang = locale.split("-")[0]?.toLowerCase();
  return (lang ? names[lang] : undefined) ?? base;
}

/** How many structured contributions a section may hold (funders ask for ten or fewer). */
export const CONTRIBUTIONS_MAX = 30;

/**
 * One STRUCTURED contribution of a contributions section (`narrative-knowledge`),
 * see `canonical/contributions.ts`. It links one entry of the record (`itemId`) —
 * whose title and reference are derived live, never copied — and holds what only
 * the owner can write. `title` is the owner's own wording (required in practice
 * for a contribution that is not an entry of the record). `audience` is the FRQ's
 * clientèle: A academic community, B practice community, C general public.
 * `citedIn` is where the work was taken up, as the owner states it (a guideline,
 * a report, a policy), each with an optional link — free text, never a metric.
 */
const ContributionSchema = z.object({
  id: z.string().max(100),
  itemId: z.string().max(1024).optional(),
  title: z.string().max(1000).optional(),
  period: z.string().max(100).optional(),
  audience: z
    .array(z.enum(["A", "B", "C"]))
    .max(3)
    .optional(),
  role: z.string().max(3000).optional(),
  impact: z.string().max(3000).optional(),
  citedIn: z
    .array(z.object({ text: z.string().max(600), url: z.string().max(2048).optional() }))
    .max(20)
    .optional(),
});
export type Contribution = z.infer<typeof ContributionSchema>;

const CvSectionSchema = z.object({
  id: z.string().max(200),
  type: CvSectionTypeSchema,
  /** User-editable section heading. */
  title: z.string().max(1000),
  /** Section show/hide toggle. */
  visible: z.boolean(),
  order: z.number().int(),
  // Bounded to cap render cost / payload size (defence against a crafted giant
  // document forcing multi-second citeproc renders). 10k items per section is
  // far beyond any real CV yet blocks pathological abuse.
  items: z.array(CvItemSchema).max(10_000),
  /**
   * USER FREE-TEXT prose body. Used ONLY by prose sections (`PROSE_SECTION_TYPES`)
   * — a heading + running prose, with `items` left `[]`. Bounded (`PROSE_BODY_MAX`)
   * to keep the canonical document a sane size. It is user-controlled and must be
   * escaped / safe-transformed by every renderer (never interpreted as raw
   * HTML/markdown). Optional + back-compat: a non-prose section omits it.
   */
  body: z.string().max(PROSE_BODY_MAX).optional(),
  /**
   * The structured contributions of a CONTRIBUTIONS section (`narrative-knowledge`),
   * printed after the prose body by every renderer (`render/prepare.ts`). Absent on
   * every other section.
   */
  contributions: z.array(ContributionSchema).max(CONTRIBUTIONS_MAX).optional(),
});
export type CvSection = z.infer<typeof CvSectionSchema>;

/** Whether a prose section has anything to print: a non-blank body or a contribution. */
export function proseSectionHasContent(
  section: Pick<CvSection, "body" | "contributions">,
): boolean {
  return (section.body ?? "").trim().length > 0 || (section.contributions?.length ?? 0) > 0;
}

/**
 * Author-level metrics captured from OpenAlex at sync time. Stored regardless
 * of display choice; only shown if the user opts in. Keyed by OpenAlex's own
 * field names so the mapping is obvious.
 */
const OwnerMetricsSchema = z.object({
  "2yr_mean_citedness": z.number().optional(),
  h_index: z.number().int().optional(),
  i10_index: z.number().int().optional(),
  works_count: z.number().int().optional(),
  cited_by_count: z.number().int().optional(),
  // Derived field-normalized measures (computed from per-work data at build).
  // MNCS (mean normalized citation score) as a RATIO OF SUMS — the consistent
  // author-level field/year normalization (Waltman et al. 2011). 1.0 = field avg.
  // This is the headline field-normalized indicator (replaces the mean-of-ratios
  // `fwci_mean`, which is retained below only for back-compat, not displayed).
  mncs: z.number().optional(),
  mncs_n: z.number().int().optional(), // works (with a field baseline) the MNCS spans
  fwci_mean: z.number().optional(),
  fwci_n: z.number().int().optional(), // works the FWCI mean was computed over
  top10pct_share: z.number().optional(), // 0..1; by-year percentile (research only)
  // Mean NIH iCite Relative Citation Ratio over works with a PMID + RCR.
  // Field-normalized but BIOMEDICAL-ONLY (PMID-keyed) — surfaced opt-in with a caveat.
  rcr_mean: z.number().optional(),
  rcr_n: z.number().int().optional(), // works the RCR mean was computed over
});
export type OwnerMetrics = z.infer<typeof OwnerMetricsSchema>;

/** One year's output + citation counts (from OpenAlex), for the mini charts. */
const CountsByYearSchema = z.object({
  year: z.number().int(),
  works: z.number().int(),
  citations: z.number().int(),
});

/** An extra labelled link (personal site, Google Scholar, GitHub, …). */
const CvLinkSchema = z.object({
  label: z.string().max(120),
  url: z.string().max(2048),
});
export type CvLink = z.infer<typeof CvLinkSchema>;

/** Optional contact block. All user-entered, optional, deleted with the account. */
const CvContactSchema = z.object({
  email: z.string().max(254).optional(),
  phone: z.string().max(60).optional(),
  website: z.string().max(2048).optional(),
  location: z.string().max(200).optional(),
});

/**
 * Personal fields for the Japanese rirekisho (履歴書) form. PERSONAL DATA under
 * GDPR/APPI: entirely optional, user-entered, never auto-populated, included in
 * the data export and cascade-deleted with the account. Only rendered by the
 * rirekisho template and only when the user fills them in.
 */
const CvPersonalSchema = z.object({
  /** Furigana / phonetic reading of the name (ふりがな). */
  phoneticName: z.string().max(200).optional(),
  /** Free-form or ISO date — we never parse/validate the calendar. */
  dateOfBirth: z.string().max(40).optional(),
  gender: z.string().max(40).optional(),
  nationality: z.string().max(120).optional(),
  address: z.string().max(400).optional(),
});

/** Max length of an embedded photo data URL (~1 MB). Keeps the document sane. */
export const PHOTO_DATA_URL_MAX = 1_400_000;

/**
 * Kinds of career-context entry the owner can DECLARE (SNSF, Wellcome, UKRI
 * R4RI and ARC ROPE all ask applicants to state such "contextual factors" so a
 * panel can read output relative to opportunity).
 */
export const CAREER_CONTEXT_KINDS = [
  "career-break",
  "part-time",
  "clinical-duties",
  "caring",
  "military",
  "other",
] as const;
export type CareerContextKind = (typeof CAREER_CONTEXT_KINDS)[number];
/** Max number of career-context entries a CV can carry. */
export const CAREER_CONTEXT_MAX_ENTRIES = 20;
/** Max length of the free-text note on a career-context entry. */
export const CAREER_CONTEXT_NOTE_MAX = 240;
/** A career-context date: a year ("2019") or a year-month ("2019-03"). */
const CAREER_CONTEXT_DATE = /^\d{4}(-(0[1-9]|1[0-2]))?$/;

export const CareerContextEntrySchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(CAREER_CONTEXT_KINDS),
  start: z.string().regex(CAREER_CONTEXT_DATE, "start must be YYYY or YYYY-MM"),
  /** Absent = ongoing ("2016–"). */
  end: z.string().regex(CAREER_CONTEXT_DATE, "end must be YYYY or YYYY-MM").optional(),
  /** Working-time fraction (0–1), meaningful for `part-time` ("Part-time 60%"). */
  fraction: z.number().min(0).max(1).optional(),
  /** Short free-text qualifier, e.g. "parental leave". */
  note: z.string().max(CAREER_CONTEXT_NOTE_MAX).optional(),
});
export type CareerContextEntry = z.infer<typeof CareerContextEntrySchema>;

/**
 * Owner-DECLARED career context — career breaks, part-time periods, clinical or
 * caring duties, service — plus the first-publication year. Structured so a
 * funder-style CV can state it, and NOTHING more: SigmaCV shows these as plain
 * context lines (opt-in, `display.showCareerContext`) and NEVER uses them to
 * normalise, adjust, or rate any figure — no "outputs per active year", no
 * corrected h-index (DORA / CoARA: assess the researcher in context, do not
 * compute a new score from it). Source: self; sensitive personal data, so it is
 * stripped from the public projection unless the owner enables the block.
 *
 * `entries`, `firstPublicationYearOverride` and `showFirstPublicationYear` are
 * carried across re-sync untouched (like `publicationName`); only
 * `firstPublicationYear` is recomputed every build from the kept publications.
 */
export const CareerContextSchema = z.object({
  entries: z.array(CareerContextEntrySchema).max(CAREER_CONTEXT_MAX_ENTRIES).default([]),
  /** Earliest kept (non-hidden) publication / preprint year — DERIVED each build. */
  firstPublicationYear: z.number().int().min(1000).max(3000).optional(),
  /** The owner's own first-publication year; when set it wins over the derived one. */
  firstPublicationYearOverride: z.number().int().min(1000).max(3000).optional(),
  /** Include the "First publication: …" line in the block. Opt-in, default off. */
  showFirstPublicationYear: z.boolean().default(false),
});
export type CareerContext = z.infer<typeof CareerContextSchema>;

export const CvOwnerSchema = z.object({
  /** Bare ORCID iD, e.g. "0000-0002-7483-2489". */
  orcid: z.string().max(64),
  /** All OpenAlex author ids for this iD (one iD can map to several). */
  openAlexAuthorIds: z.array(z.string().max(256)).max(200),
  /** Header display only — never used for matching/highlighting. */
  displayName: z.string().max(1000),
  /** An honorific/title prefix shown BEFORE the name, e.g. "Dr" (user-editable). */
  honorific: z.string().max(60).optional(),
  /**
   * Optional PREFERRED name for how the account holder's OWN authorship prints in
   * their publication list — e.g. a surname change (maiden → married) or a form
   * OpenAlex normalised away ("Pacher" → "Nishikawa-Pacher"). When set, the given
   * part(s) override the self author — located by the identifier-derived
   * `meta.authorPosition`, NEVER by matching a name — in each own work's CSL BEFORE
   * citeproc (`render/selfName.ts`), so the corrected name shows identically in every
   * format, and the highlight variants are augmented so the renamed name still bolds.
   * A DISPLAY choice only: the source name, the identifier match, and the "not mine"
   * disambiguation signal are all untouched; blank parts fall back to the source.
   */
  publicationName: z
    .object({
      family: z.string().max(200).optional(),
      given: z.string().max(200).optional(),
    })
    .optional(),
  /** A short headline / role shown UNDER the name (user-editable). */
  headline: z.string().max(200).optional(),
  /** A few-sentence professional summary shown at the top (user-editable). */
  summary: z.string().max(2000).optional(),
  /**
   * Profile photo as an embedded data URL (client-side downscaled + capped).
   * Lives in the document — no external host, deleted with the account. Only
   * shown by templates that support a photo (modern / rirekisho).
   */
  photo: z
    .string()
    .max(PHOTO_DATA_URL_MAX)
    // Raster formats only. Crucially this REJECTS image/svg+xml, which can carry
    // embedded scripts. END-ANCHORED to a strict base64 body so nothing can be
    // smuggled AFTER the base64 (e.g. `…;base64,AAAA"><script>`): the schema is a
    // real boundary, not just a prefix check. The client downscales to JPEG, so a
    // non-conforming value only arrives via a crafted request.
    .regex(
      /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i,
      "photo must be a JPEG, PNG, WebP, or GIF data URL",
    )
    .optional(),
  contact: CvContactSchema.optional(),
  links: z.array(CvLinkSchema).max(20).default([]),
  personal: CvPersonalSchema.optional(),
  metrics: OwnerMetricsSchema.optional(),
  /** Per-year works/citations (drives the optional charts). Default empty. */
  countsByYear: z.array(CountsByYearSchema).default([]),
  /**
   * Aggregated "research areas" — the account holder's most frequent OpenAlex
   * topic FIELDS across their works, with a work count each (descending). A
   * data-minimised SUMMARY computed at build time from the per-work `meta.topic`
   * (so the public page exposes the aggregate, never the raw per-item topics,
   * which stay stripped from the projection). Recomputed every build (never
   * carried from a prior doc); optional + back-compat. Surfaced as a quiet chip
   * row on the CV ONLY when the owner opts in (`display.showResearchAreas`).
   */
  researchAreas: z
    .array(z.object({ field: z.string().max(300), count: z.number().int().nonnegative() }))
    .max(40)
    .optional(),
  /**
   * Wikidata entity URI for the account holder, matched by ORCID (`wdt:P496`).
   * Surfaced as a `sameAs` link in the public page's schema.org Person graph —
   * never used for matching/highlighting. Optional + back-compat.
   */
  wikidataUri: z.string().max(2048).optional(),
  /**
   * Additional authority-file `sameAs` URIs discovered via Wikidata (the Wikidata
   * entity itself plus any VIAF / ISNI links). Strengthens the public page's
   * structured-data identity graph. Optional (consumers treat absent as empty).
   */
  wikidataSameAs: z.array(z.string().max(2048)).max(20).optional(),
  /**
   * Optional owner-declared career context (see {@link CareerContextSchema}).
   * Absent on most documents; back-compat. Rendered only behind
   * `display.showCareerContext`; never feeds any metric.
   */
  careerContext: CareerContextSchema.optional(),
  /**
   * The places the owner's works already sit, as OpenAlex indexes them — at most
   * three, most works first, HAL portals merged into HAL, indexes, data platforms
   * and preprint servers excluded (`archiving/repositoryDirectory.ts`): the name
   * and https link the worklist's "OpenAlex lists some of your works in …" deposit
   * route prints, never a count. Written by the OWNER sync
   * (`archiving/depositRepositoriesPass.ts`) and carried across rebuilds while the
   * author record is unchanged. Owner-only: STRIPPED from the public projection
   * and the anonymous preview. A malformed stored value — a plain-http link
   * included — degrades to undefined.
   */
  depositRepositories: z
    .array(
      z.object({
        sourceId: z.string().regex(/^S\d{1,20}$/),
        name: z.string().max(300),
        url: z
          .string()
          .max(2048)
          .regex(/^https:\/\//i),
      }),
    )
    .max(3)
    .optional()
    .catch(undefined),
  /** ISO timestamp of the repository pass's last answer (its refresh sentinel). */
  depositRepositoriesCheckedAt: z.string().optional(),
});
export type CvOwner = z.infer<typeof CvOwnerSchema>;

/** Constrained customization options (kept tasteful + safe-to-inject). */
export const TEMPLATES = ["classic", "modern", "sidebar", "ats", "rirekisho"] as const;
/**
 * Online-only animated "showcase" styles for the public living page (`/p/[slug]`).
 * `"match"` (default) renders the public page with the document `template`; the
 * other keys apply an animated, web-only style. These NEVER affect any export
 * (PDF/DOCX/LaTeX/Markdown) — those always use the document `template`.
 */
export const PUBLIC_STYLES = [
  "match",
  "posology",
  "hanko",
  "pharmacopoeia",
  "codex",
  "ledger",
  "atelier",
  "folio",
  "meridian",
  "trajectory",
  "lumina",
  "chronicle",
  "prism",
  "pop",
  "neon",
  "synthwave",
  "terminal",
  "riso",
  "aura",
  "mesh",
  "marquee",
  "clockwork",
  "arcade",
  "meadow",
  "cyberpunk",
] as const;
/**
 * The public-page styles that can show the optional SigmaCV "mascot" companion
 * (`display.showMascot`) — a Σ-logo character that hops to each section heading
 * down the left gutter and swaps its hat by section type. Every ANIMATED style
 * EXCEPT the four credible ones (folio/meridian/trajectory/lumina), where a
 * hopping cartoon would undercut a document people send to hiring committees, and
 * except `match` (which has no animated style of its own). Styles not listed here
 * ignore `showMascot` entirely (a structural gate, not just a UI one), so the
 * mascot can never appear on a credible style or in any export.
 */
export const MASCOT_STYLES = [
  "prism",
  "pop",
  "neon",
  "synthwave",
  "terminal",
  "riso",
  "aura",
  "mesh",
  "marquee",
  "clockwork",
  "arcade",
  "meadow",
  "cyberpunk",
] as const;
export type MascotStyleKey = (typeof MASCOT_STYLES)[number];
/** Whether a public style draws the optional mascot companion. */
export function isMascotStyle(style: string): style is MascotStyleKey {
  return (MASCOT_STYLES as readonly string[]).includes(style);
}
export const FONT_PAIRINGS = ["serif", "sans", "palatino"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
/** Paper size for the PDF export + print + the WYSIWYG preview width. `a4`
 *  (ISO, the global default) or `letter` (US 8.5×11in, the North-American norm). */
export const PAGE_FORMATS = ["a4", "letter"] as const;
/** Overall type-size multiplier (1 = default). Scales every section's font sizes
 *  together. The picker offers these steps; the value is range-validated so a
 *  client can't store something silly. */
export const FONT_SCALES = [0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2] as const;
/** How the account holder's name is emphasised in their own works. */
export const HIGHLIGHT_STYLES = ["accent", "bold", "underline", "accent-underline"] as const;
export type HighlightStyle = (typeof HIGHLIGHT_STYLES)[number];
/** Curated accent swatches offered in the UI (any valid 6-digit hex is allowed). */
export const ACCENT_PRESETS = [
  "#1f4fd8",
  "#0f766e",
  "#9333ea",
  "#b42318",
  "#b45309",
  "#334155",
] as const;

export type TemplateKey = (typeof TEMPLATES)[number];
export type PublicStyleKey = (typeof PUBLIC_STYLES)[number];
export type FontPairing = (typeof FONT_PAIRINGS)[number];

/** Validated 6-digit hex — prevents CSS injection via the accent colour. */
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/**
 * A user-supplied CSL style fetched from the Zotero/CSL repository (or a URL).
 * The resolved INDEPENDENT style XML is stored inline so every render is
 * reproducible and offline-safe — `cslStyle` equals this `id` when selected.
 * Validated server-side before it ever lands here (see api/cv/style/resolve).
 */
const CustomStyleSchema = z.object({
  id: z.string().min(1).max(128),
  title: z.string().max(300),
  /** Independent CSL XML. Capped to keep the canonical document a sane size. */
  xml: z.string().min(1).max(600_000),
});
export type CustomStyle = z.infer<typeof CustomStyleSchema>;

/**
 * Where the optional "research summary" block (metrics strip + publications/year
 * chart + authorship table) renders. "header" = the historical behaviour (in the
 * header, with no heading); "top" / "bottom" = its OWN labelled block (with a
 * heading) right after the header or after the last section; "hidden" = suppressed
 * everywhere. Default "header" so a CV saved before this option renders unchanged.
 */
const SUMMARY_BLOCK_POSITIONS = ["header", "top", "bottom", "hidden"] as const;
const SummaryBlockPositionSchema = z.enum(SUMMARY_BLOCK_POSITIONS);
export type SummaryBlockPosition = z.infer<typeof SummaryBlockPositionSchema>;

export const DisplayChoicesSchema = z.object({
  // .catch keeps old saved CVs loading if they reference a since-removed
  // template (e.g. minimal/compact/editorial) — they fall back to classic.
  template: z.enum(TEMPLATES).default("classic").catch("classic"),
  /**
   * Public-page-only showcase style (see PUBLIC_STYLES). `"match"` (default)
   * renders the living public page with the document `template`; any other key
   * applies an animated, web-only style. Never affects exports. `.catch` keeps
   * old/garbage values loading by falling back to "match".
   */
  publicStyle: z.enum(PUBLIC_STYLES).default("match").catch("match"),
  /**
   * Opt-in scroll-following "mascot" companion on the living public page. OFF by
   * default. Only the playful styles in MASCOT_STYLES draw it (the credible styles
   * never do, even if this is true — a structural gate). Decorative + aria-hidden,
   * and hidden under `prefers-reduced-motion`, on narrow viewports, and in print;
   * it never appears on any export (those use the document template). `.catch`
   * keeps old/garbage docs loading.
   */
  showMascot: z.boolean().default(false).catch(false),
  /** Bundled CSL style key, e.g. "apa" (see src/lib/citeproc/assets/styles). */
  cslStyle: z.string().max(200).default("apa"),
  /**
   * A user-added CSL style (from the Zotero/CSL repo). When `cslStyle` matches
   * its `id`, this XML is used instead of a bundled style. Optional + back-compat.
   */
  customStyle: CustomStyleSchema.optional(),
  /** Bundled locale, e.g. "en-US". Constrained to a BCP-47-shaped tag (the UI
   *  only offers the ten supported locales); `.catch` keeps an old/garbage stored
   *  value loading by falling back to en-US instead of failing the whole CV read,
   *  and neutralizes any injection-shaped value before it reaches Intl/JSON-LD. */
  locale: z
    .string()
    .regex(/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/)
    .default("en-US")
    .catch("en-US"),
  highlightSelf: z.boolean().default(true),
  /** How the self-name is emphasised (colour / bold / underline). */
  highlightStyle: z.enum(HIGHLIGHT_STYLES).default("accent"),
  /**
   * Whole-CV reuse license (FAIR / open-science). Default "none" = no statement.
   * `licenseInfo()` in `license.ts` maps the key → human name + SPDX URL.
   */
  cvLicense: z.enum(CV_LICENSES).default("none"),
  /** Master metrics toggle. Brief: metrics default to NONE. */
  showMetrics: z.boolean().default(false),
  /** Which metric keys to show (subset of METRIC_KEYS). Default none. */
  metrics: z.array(z.string().max(64)).max(100).default([]),
  /** Show the publications/citations-per-year mini charts (HTML/PDF). Default off. */
  showCharts: z.boolean().default(false),
  /** Show the aggregated "Research areas" chip row (from `owner.researchAreas`) in
   *  the header. Opt-in, default off — it surfaces OpenAlex's field classification,
   *  which is coarse and occasionally wrong (over-merged profiles), so the owner
   *  reviews and enables it rather than it appearing automatically. */
  showResearchAreas: z.boolean().default(false),
  /** Show the owner-declared "Career context" block (`owner.careerContext`) with
   *  the header. Opt-in, default off: self-declared, sensitive personal context,
   *  shown as plain lines for a reader — never used to adjust any figure. */
  showCareerContext: z.boolean().default(false),
  /** Show an "Open Access" badge on OA publications (HTML/PDF). Opt-in, default
   *  off — consistent with the metrics-default-none, DORA-aligned stance (an OA
   *  indicator is factual, not evaluative, but stays the user's explicit choice). */
  showOpenAccess: z.boolean().default(false),
  /** Show the profile-level open-access SHARE ("Open access — 45%") in the header
   *  metric area — a SEPARATE control from the per-work badges above. Optional with
   *  NO default on purpose: when absent it INHERITS `showOpenAccess` at render time
   *  (`showOpenAccessShare ?? showOpenAccess`), so a CV published before the split
   *  renders byte-identically; setting it explicitly decouples the two. */
  showOpenAccessShare: z.boolean().optional(),
  /** Where the research-summary block (metrics + chart + authorship) renders.
   *  Default "header" = unchanged behaviour, so existing CVs are byte-identical.
   *  ".catch" keeps an unknown stored value from breaking the load. */
  summaryBlockPosition: SummaryBlockPositionSchema.default("header").catch("header"),
  /** Optional heading shown ABOVE the research-summary block when it renders as its
   *  own section ("top"/"bottom"). Blank → a localized default ("Research summary").
   *  Ignored in the "header"/"hidden" positions. User free-text → escaped at render. */
  summaryHeading: z.string().max(120).optional(),
  /** Hide works flagged as retracted (`meta.retracted`) from every output. Default
   *  off → retracted works are shown WITH the always-on "Retracted" badge; the user
   *  can opt to exclude them entirely. A LIST choice only: the figures (RCR, per-year
   *  chart, authorship table, OA share — see `countableWorks`) never count a
   *  retracted work either way. */
  hideRetracted: z.boolean().default(false),
  /** Show the account holder's authorship role (first/last/corresponding). Default off. */
  showAuthorRole: z.boolean().default(false),
  /** Show a per-entry citation count on publications/preprints (HTML/PDF). Default off. */
  showCitationCounts: z.boolean().default(false),
  /** Show compact PER-WORK indicators (RCR, FWCI, clinical citations) next to each
   *  publication (HTML/PDF). Opt-in, default off — `render/workIndicators.ts`
   *  explains why per-work values are defensible where aggregates are not. */
  showWorkIndicators: z.boolean().default(false),
  /** Show the account holder's CRediT contribution roles ("Roles: …") under each
   *  publication that carries them (HTML/PDF). Default off. */
  showCreditRoles: z.boolean().default(false),
  /** Show the open data / code links (`meta.dataLinks`) as a compact line under each
   *  publication (HTML/PDF). Opt-in, default off — factual, not evaluative, but the
   *  owner's explicit choice like the other per-entry affordances. */
  showDataLinks: z.boolean().default(false),
  /** Show FORRT/FReD replication evidence under a publication: "Replicated: N
   *  studies (…)" under a work that has been replicated, "Replication of: …"
   *  under a work that IS a replication. Evaluative (surfaces an outcome), so —
   *  consistent with the other opt-in evidence toggles — default off. */
  showReplications: z.boolean().default(false),
  /**
   * Show a small "Verified" mark on positions / education / distinctions that a
   * TRUSTED ORGANISATION asserted on the ORCID record via the Member API
   * (`meta.verified`, naming the asserter via `meta.verifiedBy` when known) —
   * HTML/PDF + the public page. Opt-IN, default off, like the other evaluative
   * toggles: it is a trust signal about the *record*, and an unmarked entry must
   * not read as suspect by contrast, so the owner chooses to surface it. Hidden
   * on the parser-safe ATS template like every other badge.
   */
  showVerifiedBadges: z.boolean().default(false),
  /**
   * Show a data-provenance footer (sources, sync date, hidden/corrected counts,
   * classification caveat). Opt-IN: it's meta-information that doesn't belong on
   * a finished CV by default (and "N hidden" over-shares curation). Kept as an
   * option for transparency/auditability. Default off.
   */
  showProvenance: z.boolean().default(false),
  /**
   * Offer an assessor's "Reader view" on the PUBLIC living page (`/p/[slug]`):
   * a small link that opens `?view=reader`, where a fixed set of trust/context
   * toggles (`render/readerMode.ts` `READER_MODE_KEYS`: the provenance footer,
   * verified marks, research areas and collaboration breadth, plus the per-entry
   * context — OA badge, citation count, author role, per-work indicators, CRediT
   * roles, data links, replications, archival status, public evaluations — and
   * the supervision summary) is forced ON and `hideRetracted` forced OFF, plus a
   * per-work provenance mark —
   * so a committee member sees every signal the data carries without the owner
   * having to know which toggles to enable. Opt-IN, default off: the standard
   * page is byte-identical either way, and the route ignores the query param
   * unless this is on. Reader view never adds metrics the owner did not choose
   * (`showMetrics`/`metrics` are untouched) and never reaches an export.
   */
  allowReaderMode: z.boolean().default(false),
  /**
   * Render only peer-reviewed citations (drops preprints + non-peer-reviewed
   * works wherever they sit, e.g. a preprint mis-filed under Publications).
   * Non-citation entries (positions, grants, …) are unaffected. Default off.
   */
  peerReviewedOnly: z.boolean().default(false),
  /**
   * Count LETTERS (correspondence / research letters — `type: "letter"`) toward
   * the publication list AND the figures (per-year charts, field-normalized
   * metrics, authorship table). Letters in a real journal are peer-reviewed, so
   * the default is ON. Turn it off for an "articles-only" view that drops letters
   * from the list + figures. Preprints are handled separately (their own section
   * / `peerReviewedOnly`); non-peer-reviewed items never count toward the figures.
   */
  countLetters: z.boolean().default(true),
  /**
   * How publication/preprint entries are ordered. "custom" keeps the built/
   * dragged order (newest-first by default); other values re-sort at render.
   */
  publicationOrder: z.enum(["custom", "citations", "year-desc", "year-asc"]).default("custom"),
  /**
   * "Selected publications": cap the Publications section to the top N entries
   * (after ordering + the peer-reviewed-only filter), for a grant biosketch /
   * 2-page CV. 0 or undefined = show all. Other sections are unaffected.
   */
  publicationsLimit: z.number().int().min(0).max(500).optional(),
  /**
   * Per-view item EXCLUSIONS: `sectionId → [itemId, …]` hidden from THIS view
   * only. A saved preset captures it with the rest of `display`, so different
   * presets (full CV vs. a short grant CV) can show different subsets of the SAME
   * curated data — no duplication, single source of truth.
   *
   * Distinct from curation: "not mine"/hidden (`included:false`) removes a work
   * EVERYWHERE and carries a disambiguation research signal; this is a purely
   * cosmetic per-view choice with no research meaning. It can only NARROW the
   * already-visible set (a hidden / "not mine" work can never be resurfaced).
   *
   * Deny-list semantics: a work absent from the list shows by default, so a
   * newly-synced publication appears automatically and the owner removes it if
   * unwanted. Absent section ⇒ all its visible items show (back-compat: old docs
   * carry no field).
   */
  excludedItems: z.record(z.string().max(200), z.array(z.string().max(200)).max(10_000)).optional(),
  /**
   * Section ids that should START ON A NEW PAGE in the paged exports (PDF/print).
   * A manual page break: the auto page-flow already keeps headings with their
   * first entry and never splits an entry, but only the user knows where a fresh
   * page reads best (e.g. "start Publications on a new page"). Screen-only public
   * styles ignore it. The first rendered section never forces a break (no blank
   * leading page). Default empty.
   */
  pageBreakBefore: z.array(z.string().max(200)).max(200).default([]),
  /**
   * Pair keys the user dismissed as "not a duplicate" ("keep both"). The
   * detector never re-flags a dismissed pair, so the decision SURVIVES re-sync
   * (the verdict itself is recomputed every build; only this human choice is
   * persisted). Each key is the order-independent `"<anchorA>|<anchorB>"` of the
   * two items, anchored by normalized DOI/PMID (stable across id churn) else id —
   * see `duplicates.ts` `duplicatePairKey`. Bounded; back-compat (old docs omit
   * it). Travels with `display`, so a preset snapshots it like other view state.
   * `.catch(undefined)`: a corrupt / over-cap stored value degrades to "no
   * dismissals remembered" (badges re-appear) rather than failing the CV read.
   */
  dismissedDuplicates: z.array(z.string().max(2200)).max(20_000).optional().catch(undefined),
  /**
   * Item ids of review candidates the user triaged with "Keep hidden": an
   * ORCID-discovered work (`reviewFlag === "orcid-doi"`) or a name+org-matched
   * registry candidate (`"name-matched"`) they want OFF the CV WITHOUT recording
   * a "not mine" disambiguation claim (it may well be theirs — they just don't
   * want it shown, and don't want it flagged again). The review badge + the
   * CV-health checklist stop nagging about a dismissed id while it stays hidden.
   * Keyed by item id, which is stable across re-sync for both flavours
   * (orcid-doi items carry over whole; name-matched ids are content-derived), so
   * the decision SURVIVES re-sync. Bounded; back-compat (old docs omit it).
   * `.catch(undefined)`: a corrupt / over-cap value degrades to "nothing
   * dismissed" (badges re-appear) rather than failing the CV read.
   */
  dismissedReviewCandidates: z.array(z.string().max(1024)).max(20_000).optional().catch(undefined),
  /**
   * True once the user has manually reordered sections (drag or ↑/↓). Until
   * then the build applies the canonical default order (Positions → Education →
   * Publications → …); afterwards the user's arrangement is preserved on re-sync.
   */
  sectionsCustomized: z.boolean().default(false),
  /** Show the authorship-position summary table (counts of first/last/…). Default off. */
  showAuthorshipTable: z.boolean().default(false),
  /**
   * Show the "research output" ledger — a compact count of the breadth of outputs
   * by type (publications, preprints, conference papers, datasets/software,
   * patents, clinical trials) in the research-summary block. Reframes output as
   * breadth of contribution rather than a single headline number. Default off, and
   * (like the rest of the summary block) it follows `summaryBlockPosition`.
   */
  showOutputLedger: z.boolean().default(false),
  /**
   * Show the collaboration-breadth line in the research-summary block: how many
   * countries appear on the owner's author lists, the share of works spanning at
   * least two, and the most frequent countries (from OpenAlex affiliation data;
   * `render/collaboration.ts`). Descriptive, no map/chart/ranking. Default off,
   * and (like the rest of the summary block) it follows `summaryBlockPosition`.
   */
  showCollaboration: z.boolean().default(false),
  /**
   * Re-sync policy for NEW works. Default false = auto-include identifier-matched
   * works as soon as a sync finds them (the living-CV behaviour). True = hold each
   * newly-found own work back as a "held-for-review" candidate (hidden) for the
   * owner to confirm with "Show" before it appears on the CV or the public page —
   * the "review, don't auto-apply" choice. Applied in the sync path
   * (`applyHoldForReview`); never affects the first import.
   */
  holdNewForReview: z.boolean().default(false),
  /** Which authorship roles to include in that table (subset of AUTHORSHIP_ROLES). */
  authorshipRoles: z.array(z.string().max(64)).max(50).default([]),
  /** Accent colour (validated hex). */
  accentColor: z.string().regex(HEX_COLOR).default("#1f4fd8"),
  fontPairing: z.enum(FONT_PAIRINGS).default("serif"),
  density: z.enum(DENSITIES).default("comfortable"),
  /** Overall type-size multiplier (scales every section's font sizes together).
   *  1 = default; range-validated (the picker offers FONT_SCALES steps). */
  fontScale: z.number().min(0.8).max(1.25).default(1),
  /** Paper size for the PDF/print/preview (a4 = ISO default; letter = US). */
  pageFormat: z.enum(PAGE_FORMATS).default("a4"),
  /**
   * Leave the header's headline and summary out of the document. Set by a funder
   * layout whose template has no personal statement outside its own sections (the
   * CV-FRQ, the Tri-agency CV); cleared by any other layout and by the reset. The
   * owner's summary text itself is untouched.
   */
  hideHeaderSummary: z.boolean().default(false),
  /**
   * Page limit of the funder layout last applied (the CV-FRQ: 6 in French, 5 in
   * English), driving the page estimate in the editor. Cleared by a layout without
   * one and by the reset; never rendered.
   */
  pageLimit: z.number().int().min(1).max(50).optional(),
  /**
   * The owner's own paper size and research-summary placement as they were before
   * a funder layout overrode them (the CV-FRQ sets letter paper and hides the block).
   * A later layout that does not set a key restores it from here; the reset restores
   * both. Absent when no layout has overridden anything.
   */
  layoutStyleRestore: z
    .object({
      summaryBlockPosition: SummaryBlockPositionSchema.optional(),
      pageFormat: z.enum(PAGE_FORMATS).optional(),
      markSupervisees: z.boolean().optional(),
    })
    .optional(),
  /**
   * Per-field consent for what appears on the PUBLIC page (`/p/[slug]`). Default
   * ALL OFF (GDPR/APPI data-minimization): publishing shares the CV body, but
   * contact details are personal data and are shown publicly only when the owner
   * explicitly opts each one in. The rirekisho `owner.personal` fields (address,
   * date of birth, gender, nationality) are NEVER auto-published — they have no
   * flag and are always stripped from the public projection.
   */
  publicContact: z
    .object({
      email: z.boolean().default(false),
      phone: z.boolean().default(false),
      location: z.boolean().default(false),
    })
    // zod 4: `.prefault({})` applies the default to the INPUT before parsing, so
    // the nested `.default(false)`s still fill the three booleans — matching the
    // zod 3 `.default({})` behaviour (object `.default()` was retyped in zod 4).
    .prefault({}),
  /**
   * Show the small "Made with SigmaCV" attribution footer on the PUBLIC living
   * page (`/p/[slug]`) only — a referral backlink to the site root. Opt-OUT:
   * default ON. It never appears on exported PDF/DOCX/LaTeX/Markdown (a CV the
   * owner submits to a job/grant must stay unbranded); the public route is the
   * only renderer that requests it.
   */
  publicAttribution: z.boolean().default(true),
  /**
   * Show a "Co-authors on SigmaCV" block on the PUBLIC living page (`/p/[slug]`)
   * listing the account holder's co-authors who ALSO have their own published,
   * search-indexable SigmaCV CV (resolved server-side by ORCID, never by name).
   * Opt-IN: default OFF — the block touches third parties and sends traffic away,
   * so the owner enables it deliberately. Public page only (never in an export).
   */
  showCoauthorLinks: z.boolean().default(false),
  /**
   * Show a small QR code (+ a "Live version" text link) in the FOOTER of the
   * document — exported PDF/DOCX/LaTeX (and the document HTML), pointing to this
   * CV's public living page. Opt-IN: default OFF. Only ever rendered when the page
   * is actually published (the renderer additionally requires a resolved
   * `publicPageUrl` from the caller, so it fails closed) and never on the
   * parser-safe ATS template. The QR encodes ONLY the public `/p/<slug>` URL — no
   * tokens, no PII.
   */
  showDocQr: z.boolean().default(false),
  /**
   * Show a compact "Supervision summary" line at the top of the Supervision
   * section ("12 supervised: 5 PhD (4 completed), 6 master's, 1 postdoc"),
   * computed from the visible supervision items (`render/supervisionSummary.ts`).
   * Opt-IN: default OFF (an evaluative figure, like the other counts).
   */
  showSupervisionSummary: z.boolean().default(false),
  /**
   * Replace each supervisee's NAME (third-party personal data) with a degree-level
   * noun ("PhD student") on the PUBLIC page and in every export, while the name
   * stays in the editor. Applied once in the shared prepare step (every renderer
   * inherits it) and in the public projection (so the machine downloads never
   * carry the name). Default OFF — the owner decides what to publish, having
   * been reminded to publish names only with the person's agreement.
   */
  hideSuperviseeNames: z.boolean().default(false),
  /**
   * Add an asterisk after each supervisee's name in the owner's own references
   * ("Kaur, P.*"), the FRQ's rule for its CV descriptif. The names come from the
   * owner's supervision records and are matched by string in the author lists of
   * the owner's works — a deliberate exception to identifier-only matching, see
   * `canonical/supervisees.ts`. Default OFF; the CV-FRQ layouts set it and hand
   * the owner's value back (`layoutStyleRestore`). Never applied while
   * `hideSuperviseeNames` is on.
   */
  markSupervisees: z.boolean().default(false),
  /**
   * Whether THIS CV may be linked TO from other users' co-author blocks / JSON-LD
   * `knows` graphs (i.e. listed as their on-SigmaCV co-author). Opt-OUT: default
   * ON — a link is only ever made to a published + search-indexable page (already
   * a public-discovery choice), but this gives the owner an explicit switch to NOT
   * be listed as a collaborator elsewhere. Read by `resolveCoauthorCvs`.
   */
  coauthorLinkable: z.boolean().default(true),
  /**
   * Show a small "Archived (Software Heritage)" link after a datasets/software
   * item whose source repository has a recorded Software Heritage snapshot
   * (`meta.swhid`). Opt-IN: default off, consistent with the other evaluative/
   * supplementary badges (`showCitationCounts`, `showOpenAccess`, …).
   */
  showArchivalStatus: z.boolean().default(false),
  /**
   * Show a muted "Publicly evaluated: …" line after a preprint that Sciety
   * aggregates public evaluations for (`meta.publicEvaluations`). Opt-IN: default
   * off — like the other supplementary, non-authoritative signals above.
   */
  showPublicEvaluations: z.boolean().default(false),
});
export type DisplayChoices = z.infer<typeof DisplayChoicesSchema>;

const PROVENANCE_SOURCES = [
  "openalex",
  "orcid",
  "oep",
  "crossref",
  "datacite",
  "openaire",
  "dblp",
  "ukri",
  "nih",
  "nsf",
  "clinicaltrials",
  "ctis",
  "ictrp",
  "epo",
  "ror",
  // Replication evidence folded onto existing items (never a new CV item, like ror).
  "forrt",
  // Provenance-only sources (enrich identity/affiliations, not CV items).
  "wikidata",
  // Enrichment-only sources: they annotate existing items (independent citation
  // counts, archival status, public evaluations) rather than contributing new
  // CV items, so they never appear in a build's `sourceCounts` — only here.
  "opencitations",
  "softwareheritage",
  "sciety",
  "derived",
  "manual",
  // User-uploaded BibTeX import — preserved across re-sync, so it can surface here.
  "bibtex",
] as const;

const ProvenanceSchema = z.object({
  generatedAt: z.string().max(64),
  lastSyncedAt: z.string().max(64).optional(),
  /** Data sources that contributed to this CV. Back-compat: old ["openalex"]. */
  sources: z.array(z.enum(PROVENANCE_SOURCES)),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

/**
 * A named display-preset: a saved "view" of the same canonical CV (e.g. a full
 * academic CV vs. a 2-page grant biosketch). Captures the display choices + a
 * snapshot of which sections were visible, so the user can switch between
 * layouts WITHOUT duplicating the underlying curated data (single source of
 * truth). Curation (included/notMine/order/content) is shared across presets.
 */
const CvPresetSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(60),
  display: DisplayChoicesSchema,
  /** sectionId → visible, captured when the preset was saved. */
  sectionVisibility: z.record(z.string(), z.boolean()).default({}),
  /**
   * Section ids in their effective order when the preset was saved, so a version
   * can lead with different sections (e.g. a teaching CV opening with Teaching vs.
   * a research CV opening with Publications). Empty for presets saved before this
   * field existed → applying them leaves the current order untouched (back-compat).
   */
  sectionOrder: z.array(z.string().max(200)).max(500).default([]),
});

export const CanonicalCvSchema = z.object({
  schemaVersion: z.literal(CANONICAL_SCHEMA_VERSION),
  id: z.string().max(128),
  owner: CvOwnerSchema,
  display: DisplayChoicesSchema,
  // Bounded — a CV has at most a few dozen section types; the cap blocks a
  // crafted document with thousands of sections from amplifying render cost.
  sections: z.array(CvSectionSchema).max(MAX_CV_SECTIONS),
  /** Saved named view-presets (optional; back-compat: old docs have none). */
  presets: z.array(CvPresetSchema).max(20).default([]),
  /**
   * Owner-only private notes — a free-text scratchpad (drafts, reminders, todos)
   * that is NEVER rendered, exported, or published. Optional + bounded. Stripped
   * by `projectCvForPublic` so it can't leak into the public page or any machine
   * download; no renderer reads it.
   */
  notes: z.string().max(NOTES_MAX).optional(),
  provenance: ProvenanceSchema,
});
export type CanonicalCv = z.infer<typeof CanonicalCvSchema>;

/**
 * Map an old v1 narrative-module key → the v2 prose section TYPE it becomes.
 * `personal-statement` and `additional` have no dedicated prose type:
 *  - `personal-statement` folds into `owner.summary` when that is empty, else a
 *    `statement` section;
 *  - `additional` always becomes a `statement` section.
 * (Handled specially in `migrateNarrativeToSections`, not via this map.)
 */
const NARRATIVE_KEY_TO_SECTION_TYPE: Record<string, CvSectionType> = {
  knowledge: "narrative-knowledge",
  individuals: "narrative-individuals",
  community: "narrative-community",
  society: "narrative-society",
};

/**
 * v1 → v2: convert the old top-level `narrative[]` modules into first-class
 * prose SECTIONS. Each module's `heading` → section.title, `body` → section.body,
 * `included` → section.visible; the four contribution modules map to their
 * `narrative-*` type, `additional` (and any unknown key) to a generic `statement`
 * section, and `personal-statement` folds into `owner.summary` when that is empty
 * (else a `statement` section). Converted sections are appended AFTER the existing
 * sections; `narrative` is then dropped. Robust: never throws on a malformed old
 * doc (a non-array narrative, a non-object module, missing fields all degrade to a
 * no-op skip).
 */
function migrateNarrativeToSections(doc: Record<string, unknown>): void {
  const narrative = doc.narrative;
  delete doc.narrative; // remove the v1 field whatever happens next
  if (!Array.isArray(narrative) || narrative.length === 0) return;

  const sections = Array.isArray(doc.sections) ? [...doc.sections] : [];
  // Highest existing order, so appended prose sections sit after everything.
  let nextOrder =
    sections.reduce((m: number, s) => {
      const o = (s as { order?: unknown })?.order;
      return typeof o === "number" && o > m ? o : m;
    }, -1) + 1;

  const owner = { ...((doc.owner ?? {}) as Record<string, unknown>) };
  const summaryEmpty = typeof owner.summary !== "string" || owner.summary.trim().length === 0;

  let statementCount = 0;
  const makeSection = (type: CvSectionType, title: string, body: string, visible: boolean) => {
    // A unique id; `statement` can recur, so disambiguate the duplicates.
    const id = type === "statement" ? `statement:${statementCount++}` : type;
    sections.push({ id, type, title, visible, order: nextOrder++, items: [], body });
  };

  for (const raw of narrative) {
    if (!raw || typeof raw !== "object") continue;
    const mod = raw as Record<string, unknown>;
    const key = typeof mod.key === "string" ? mod.key : "";
    const heading = typeof mod.heading === "string" ? mod.heading : "";
    const body = typeof mod.body === "string" ? mod.body : "";
    // `included` defaulted to true in v1; treat a missing/non-false value as visible.
    const visible = mod.included !== false;

    if (key === "personal-statement") {
      if (summaryEmpty && body.trim().length > 0) {
        owner.summary = body;
        doc.owner = owner;
      } else if (body.trim().length > 0) {
        // Summary already set — keep the prose as a generic statement instead.
        makeSection("statement", heading || "Statement", body, visible);
      }
      continue;
    }

    const mappedType = NARRATIVE_KEY_TO_SECTION_TYPE[key];
    if (mappedType) {
      makeSection(mappedType, heading, body, visible);
    } else {
      // `additional` and any unknown key → a generic statement section.
      makeSection("statement", heading || "Statement", body, visible);
    }
  }

  doc.sections = sections;
}

/**
 * Upgrade a stored document to the current schema version BEFORE validation.
 * Routing every read through it means a version bump never silently nulls every
 * stored CV (the failure mode if validation simply rejected an old shape). New
 * FIELDS don't need a bump (Zod `.optional()`/`.default()` + enum-extension stay
 * back-compatible); only breaking/structural changes do.
 *
 * v1 → v2: the dedicated `narrative[]` array is replaced by first-class prose
 * sections (see `migrateNarrativeToSections`).
 *
 * Within v2, IDEMPOTENT normalisations also run on every read: software items
 * still filed under `datasets` move to the `software` section that was split out
 * of it (`migrateSoftwareSection`); text contribution stubs become structured
 * contributions (`migrateContributionStubs`); stored author names are repaired
 * (`migrateAuthorNames`) — except in a FROZEN snapshot (`frozen: true`), whose
 * citations are evidence that must read as they did when it was frozen (its
 * content hash, perhaps a minted DOI, describe that text). An enum extension needs
 * no version bump (see above), and each step returns the very same object when
 * there is nothing to do, so an already-normalised document is still passed
 * through untouched.
 */
export function migrateCanonicalDocument(input: unknown, opts: { frozen?: boolean } = {}): unknown {
  if (!input || typeof input !== "object") return input;
  const names = opts.frozen ? (doc: unknown) => doc : migrateAuthorNames;
  const original = input as Record<string, unknown>;
  let version = typeof original.schemaVersion === "number" ? original.schemaVersion : 1;
  // Only upgrade KNOWN older versions; a higher/unknown one is returned untouched
  // (left for validation to reject), never copied.
  if (version > CANONICAL_SCHEMA_VERSION) return original;
  if (version === CANONICAL_SCHEMA_VERSION) {
    return names(migrateContributionStubs(migrateSoftwareSection(original)));
  }
  // Migration mutates as it upgrades — work on a shallow copy so the caller's
  // object is never changed (immutability invariant; `owner` is likewise copied
  // inside migrateNarrativeToSections).
  const doc = { ...original };
  while (version < CANONICAL_SCHEMA_VERSION) {
    if (version < 2) migrateNarrativeToSections(doc);
    version++;
  }
  doc.schemaVersion = CANONICAL_SCHEMA_VERSION;
  return names(migrateContributionStubs(migrateSoftwareSection(doc)));
}

/**
 * Parse + validate an unknown value (e.g. a row from Postgres JSON) into a
 * CanonicalCv. Throws ZodError on invalid input — callers handle it.
 */
export function parseCanonicalCv(input: unknown): CanonicalCv {
  return CanonicalCvSchema.parse(migrateCanonicalDocument(input));
}

/** `frozen`: a frozen snapshot's document (see `migrateCanonicalDocument`). */
export function safeParseCanonicalCv(input: unknown, opts: { frozen?: boolean } = {}) {
  return CanonicalCvSchema.safeParse(migrateCanonicalDocument(input, opts));
}
