/** The non-citation item every sourced section is built from, and the small helpers those sections share. */

import { isHidden, type CanonicalCv, type CvItem, type CvSection } from "../schema";
import type { OrcidPosition } from "@/lib/orcid/client";
import { pickDefined } from "./carryOver";

export function normInstitution(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Normalize a list to a clean 0..n order, preserving relative order. */
export function reindexItems(items: CvItem[]): CvItem[] {
  return [...items].sort((a, b) => a.order - b.order).map((it, i) => ({ ...it, order: i }));
}

/**
 * The entry of `before` (a section's previous items) whose place a deposit's new entry
 * takes: the one whose decision it took over. That one may be in another section: then
 * the next one here, but a shown entry never takes the place of a hidden double.
 */
export function entryReplacedHere(it: CvItem, before: readonly CvItem[]): CvItem | undefined {
  return it.meta.replaces
    ?.flatMap((id) => before.find((old) => old.id === id) ?? [])
    .find((old) => isHidden(old) === isHidden(it));
}

/**
 * {@link reindexItems}, with the items the section already had in the order they had
 * there. Works and deposits are numbered across sections, and what is carried over from
 * the previous CV within one, so their numbers alone don't compare. A new item, or one
 * from another section, keeps the place those numbers give it.
 */
export function reindexAsBefore(
  items: CvItem[],
  previous: CanonicalCv | null | undefined,
  sectionType: CvSection["type"],
): CvItem[] {
  const before = previous?.sections.find((s) => s.type === sectionType)?.items ?? [];
  const byId = new Map(before.map((it) => [it.id, it]));
  const byDoi = new Map(before.flatMap((it) => [...itemDois([it])].map((doi) => [doi, it.order])));
  const placeOf = (it: CvItem): number | undefined => {
    // An entry kept from the previous CV still names what it replaced at an earlier sync.
    const isNew = !byId.has(it.id);
    if (isNew && it.meta.replaces?.length) return entryReplacedHere(it, before)?.order;
    // By DOI when the source gave the item a new id.
    return byId.get(it.id)?.order ?? [...itemDois([it])].map((doi) => byDoi.get(doi))[0];
  };

  const sorted = reindexItems(items);
  const known = sorted
    .flatMap((it) => {
      const place = placeOf(it);
      return place === undefined ? [] : [{ it, place }];
    })
    .sort((a, b) => a.place - b.place);
  let next = 0;
  return sorted.map((it, order) => ({
    ...(placeOf(it) === undefined ? it : known[next++]!.it),
    order,
  }));
}

/** Bare-lowercased DOIs of built items (csl.DOI or meta.doi). Used to avoid
 *  double-listing an ORCID "other-output" work whose DOI is already a Dataset /
 *  Software (DataCite/OpenAIRE) or Conference (DBLP) item this sync. */
export function itemDois(items: readonly CvItem[]): Set<string> {
  const out = new Set<string>();
  for (const it of items) {
    const doi = it.csl?.DOI ?? it.meta.doi;
    if (doi) out.add(doi.toLowerCase());
  }
  return out;
}

/**
 * The verified-signal meta for an ORCID affiliation: `verified` when a trusted
 * organisation asserted it, plus that organisation's name when ORCID gave one.
 * Nothing (not even `verifiedBy`) for a self-entered / unknown-source entry.
 */
export function verifiedMeta(e: OrcidPosition): { verified?: true; verifiedBy?: string } {
  if (!e.verified) return {};
  return e.verifiedBy ? { verified: true, verifiedBy: e.verifiedBy } : { verified: true };
}

/** A non-citation item (position / grant) with curation preserved from prev. */
export function makeEntryItem(
  id: string,
  source: CvItem["source"],
  sourceId: string,
  displayText: string,
  prev: CvItem | undefined,
  order: number,
  year?: number,
  /** Extra meta (ROR id, freshness, funder ids) for items from a live source fetch. */
  extraMeta?: {
    rorId?: string;
    institution?: string;
    institutionNames?: Record<string, string>;
    institutionUrl?: string;
    lastVerifiedAt?: string;
    funderId?: string;
    funderName?: string;
    awardId?: string;
    /** Source role/title + department + date range for positions/education entries. */
    roleTitle?: string;
    department?: string;
    /** The entry's own link at the source (ORCID's `url` on an affiliation). */
    entryUrl?: string;
    startYear?: number;
    endYear?: number;
    /** Institution-asserted via the ORCID Member API (a "verified" signal). */
    verified?: boolean;
    /** Display name of the asserting organisation (only meaningful with `verified`). */
    verifiedBy?: string;
  },
): CvItem {
  const meta: CvItem["meta"] = {};
  if (year) meta.year = year;
  if (extraMeta?.rorId) meta.rorId = extraMeta.rorId;
  if (extraMeta?.institution) meta.institution = extraMeta.institution;
  if (extraMeta?.institutionNames) meta.institutionNames = extraMeta.institutionNames;
  if (extraMeta?.institutionUrl) meta.institutionUrl = extraMeta.institutionUrl;
  if (extraMeta?.lastVerifiedAt) meta.lastVerifiedAt = extraMeta.lastVerifiedAt;
  if (extraMeta?.funderId) meta.funderId = extraMeta.funderId;
  if (extraMeta?.funderName) meta.funderName = extraMeta.funderName;
  if (extraMeta?.awardId) meta.awardId = extraMeta.awardId;
  if (extraMeta?.roleTitle) meta.roleTitle = extraMeta.roleTitle;
  if (extraMeta?.department) meta.department = extraMeta.department;
  if (extraMeta?.entryUrl) meta.entryUrl = extraMeta.entryUrl;
  // `!= null` (not truthiness) so a structured year is stored faithfully — the
  // line re-derive in `curate.ts` reads these back and must agree with the build.
  if (extraMeta?.startYear != null) meta.startYear = extraMeta.startYear;
  if (extraMeta?.endYear != null) meta.endYear = extraMeta.endYear;
  if (extraMeta?.verified) {
    meta.verified = true;
    if (extraMeta.verifiedBy) meta.verifiedBy = extraMeta.verifiedBy;
  }
  // A user edit of the role / institution / dates (positions/education) survives
  // re-sync, exactly like `displayTextOverride` — while the source values above
  // keep refreshing underneath, so "revert to source" stays meaningful.
  if (prev?.meta.roleTitleOverride) meta.roleTitleOverride = prev.meta.roleTitleOverride;
  if (prev?.meta.departmentOverride) meta.departmentOverride = prev.meta.departmentOverride;
  if (prev?.meta.institutionOverride) meta.institutionOverride = prev.meta.institutionOverride;
  if (prev?.meta.dateRangeOverride) meta.dateRangeOverride = prev.meta.dateRangeOverride;
  if (prev?.meta.entryUrlOverride) meta.entryUrlOverride = prev.meta.entryUrlOverride;
  // Results of the bounded post-build enrichment passes that can reach an entry
  // item (no CSL, so only the passes keyed by `meta.doi` / `meta.repositoryUrl`):
  // FORRT replication evidence and Software Heritage archival status, with their
  // rotation sentinels. Never rebuilt here — carried across re-sync like the
  // overrides above, or every rebuild would silently drop them and the passes
  // would never make progress past their per-sync cap (see
  // `BOUNDED_ENRICHMENT_KEYS`).
  const carried = prev
    ? pickDefined(prev.meta, [
        "replications",
        "replicationOf",
        "replicationsCheckedAt",
        "swhid",
        "swhArchivedAt",
        "swhCheckedAt",
      ])
    : {};
  Object.assign(meta, carried);
  return {
    id,
    source,
    sourceId,
    displayText,
    // A user edit of the line (positions/education) is preserved across re-sync,
    // exactly like `included`/`order` — while `displayText` above keeps refreshing
    // from the live source underneath, so "revert to source" stays meaningful.
    displayTextOverride: prev?.displayTextOverride,
    included: prev?.included ?? true,
    notMine: prev?.notMine ?? false,
    notMineAssertedAt: prev?.notMineAssertedAt,
    // Preserve the disambiguation reason across re-syncs (parity with the
    // publications path) — entry items can be "not mine" too (e.g. an OEP
    // editorial role attributed to the wrong ORCID).
    notMineReason: prev?.notMineReason,
    // A review is an adjudication of THIS item, so it survives re-sync like
    // `included`. The source metadata keeps refreshing underneath; that does not
    // un-review the item.
    reviewedAt: prev?.reviewedAt,
    order: prev?.order ?? order,
    authoredBySelf: false,
    selfNameVariants: [],
    meta,
  };
}

/** Grant year(s): a single award year stays "(2025)" (not "2025–present"). */
export function grantYears(start?: number, end?: number): string {
  if (start && end && start !== end) return `(${start}–${end})`;
  if (start) return `(${start})`;
  if (end) return `(${end})`;
  return "";
}
