/** What a re-sync keeps from the previous CV: the owner's items, section chrome and enrichment results. */

import type { CanonicalCv, CvItem, CvSection } from "../schema";

/** Carry over the user's manually-added items of a given section type. */
export function previousManualItems(
  previous: CanonicalCv | null | undefined,
  sectionType: CvSection["type"],
): CvItem[] {
  const section = previous?.sections.find((s) => s.type === sectionType);
  return (section?.items ?? []).filter((it) => it.source === "manual");
}

/**
 * Whether a previous publication/preprint item is USER-OWNED state that the fresh
 * OpenAlex pull won't reproduce and so must be carried across a re-sync:
 *  - manual structured entries (`source === "manual"`);
 *  - DOI-claimed works (`meta.claimed`);
 *  - ORCID-discovered review candidates (`meta.reviewFlag === "orcid-doi"`) —
 *    persisted so a transient ORCID/OpenAlex hiccup never drops a candidate the
 *    user already reviewed/confirmed (they are re-discovered only when genuinely
 *    new; see cv/orcidDiscovery). This DELIBERATELY includes ones marked
 *    "not mine": dropping a rejected candidate would let the discovery diff (which
 *    excludes only DOIs already in the CV) re-surface it as a fresh candidate and
 *    lose the disambiguation signal — so we keep it (hidden) to honour
 *    "not mine hides, never deletes". Bounded by the user's finite ORCID record.
 */
function isCarriableUserItem(it: CvItem): boolean {
  return it.source === "manual" || it.meta.claimed === true || it.meta.reviewFlag === "orcid-doi";
}

/** An ORCID-discovered review candidate the owner has not acted on: still hidden
 *  as it was built, neither shown nor marked "not mine". */
export function isUntouchedCandidate(it: CvItem): boolean {
  return it.meta.reviewFlag === "orcid-doi" && !it.included && !it.notMine;
}

/**
 * User-owned publication/preprint items the fresh pull didn't return (see
 * {@link isCarriableUserItem}). They must survive a re-sync: `mergeSection` only
 * preserves a section's chrome (title/visibility/order), not items, so without
 * this they would silently vanish. De-duped against the freshly-fetched set by id
 * AND DOI, so once OpenAlex finally attributes a claimed/discovered work, the
 * properly-attributed fetched copy supersedes it.
 */
export function carryOverUserItems(
  fetched: CvItem[],
  previous: CanonicalCv | null | undefined,
  sectionType: CvSection["type"],
  fetchedIds: Set<string>,
  fetchedDois: Set<string>,
  opts?: {
    /**
     * Extra previous section types to draw from, and the item predicate that
     * decides what belongs here. Datasets and Software split one former section:
     * a carried software deposit still filed under `datasets` in the stored CV
     * belongs to Software, and a dataset never does. `from` is the section the item
     * was in: an item both sections refuse is lost.
     */
    alsoFrom?: readonly CvSection["type"][];
    pick?: (item: CvItem, from: CvSection["type"]) => boolean;
  },
): CvItem[] {
  const types = new Set<CvSection["type"]>([sectionType, ...(opts?.alsoFrom ?? [])]);
  const prevSections = (previous?.sections ?? []).filter((s) => types.has(s.type));
  if (prevSections.length === 0) return fetched;
  const pick = opts?.pick ?? (() => true);
  // Supersede a carried entry when OpenAlex now returns the same work in ANY
  // fetched section (by id OR DOI) — not just this one — so a claimed/discovered
  // preprint that becomes a published article isn't listed in both.
  const carried = prevSections
    .flatMap((s) => s.items.filter((it) => pick(it, s.type)))
    .filter(
      (it) =>
        isCarriableUserItem(it) &&
        !fetchedIds.has(it.id) &&
        !(it.csl?.DOI && fetchedDois.has(it.csl.DOI.toLowerCase())),
    );
  return carried.length ? [...fetched, ...carried] : fetched;
}

/** Apply a section's preserved title/visibility/order from the previous CV. */
export function mergeSection(
  built: CvSection,
  previous: CanonicalCv | null | undefined,
): CvSection {
  const prev = previous?.sections.find((s) => s.id === built.id);
  if (!prev) return built;
  return { ...built, title: prev.title, visible: prev.visible, order: prev.order };
}

/** The keys of `obj` in `keys` whose value is defined, as a new object. */
export function pickDefined<T extends object, K extends keyof T>(
  obj: T,
  keys: readonly K[],
): Partial<Pick<T, K>> {
  const out: Partial<Pick<T, K>> = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

/**
 * The per-item results of the BOUNDED post-build enrichment passes, plus each
 * pass's rotation sentinel (`*CheckedAt`). Every pass in `enrich.ts` runs AFTER
 * the build, examines at most N items per sync, and stamps the items it looked
 * at; the build re-creates every item from the source record and would otherwise
 * drop all of this on each re-sync — so (a) the tail of a CV larger than N
 * lost its results on every rebuild, and (b) with the sentinels gone the passes
 * re-examined the same first N works forever. Carried from the previous item
 * by {@link carriedEnrichmentMeta}; a pass overwrites a value only on a fresh
 * hit, never on a miss — except the self-archiving pass, which also clears its
 * record on an answered "no record" (a withdrawn policy must not linger).
 *
 * `retracted` is deliberately NOT here: the works builder unions the carried
 * Crossref flag with OpenAlex's fresh `is_retracted` itself (see
 * `buildWorkCvItem` in workItem.ts); the builders with no fresh signal add it explicitly.
 */
const BOUNDED_ENRICHMENT_KEYS = [
  // NIH iCite (keyed by PMID)
  "rcr",
  "clinicalCitations",
  "isClinical",
  "apt",
  "iciteCheckedAt",
  // Crossref / Retraction Watch (the flag itself is unioned by the caller)
  "retractionCheckedAt",
  // OpenCitations
  "citedByOpenCitations",
  "openCitationsCheckedAt",
  // Software Heritage
  "swhid",
  "swhArchivedAt",
  "swhCheckedAt",
  // Sciety
  "publicEvaluations",
  "publicEvaluationsCheckedAt",
  // Europe PMC + Crossref data / code links
  "dataLinks",
  "hasDataStatement",
  "dataLinksCheckedAt",
  "dataLinksTriedAt",
  // FORRT / FReD replication evidence
  "replications",
  "replicationOf",
  "replicationsCheckedAt",
  // The publisher's self-archiving policy (the OWNER sync's pass only)
  "selfArchiving",
  "selfArchivingCheckedAt",
  "selfArchivingTriedAt",
  "selfArchivingOpfAt",
  "selfArchivingOpfIssn",
  "repositoryCopies",
  "repositoryCopiesCheckedAt",
  "repositoryCopiesTriedAt",
  // PubMed guideline citations (the OWNER sync's pass only; PMID-keyed)
  "guidelineCitations",
  "guidelineCitationsCheckedAt",
  "guidelineCitationsTriedAt",
] as const satisfies readonly (keyof CvItem["meta"])[];

/** {@link BOUNDED_ENRICHMENT_KEYS} carried from `prev` (defined values only). */
export function carriedEnrichmentMeta(prev: CvItem | undefined): Partial<CvItem["meta"]> {
  return prev ? pickDefined(prev.meta, BOUNDED_ENRICHMENT_KEYS) : {};
}

/**
 * The owner's own edits of a CITATION item's year / venue (`setItemYear` /
 * `setItemVenue` in curate.ts), which `render/cslOverride.ts` patches into the
 * CSL before citeproc. Carried from `prev` exactly like `displayTextOverride` —
 * the source values keep refreshing underneath, so "revert to source" stays
 * meaningful — because a re-sync must never wipe what the owner typed.
 */
export function carriedCitationOverrides(prev: CvItem | undefined): Partial<CvItem["meta"]> {
  return prev ? pickDefined(prev.meta, ["yearOverride", "venueOverride"]) : {};
}
