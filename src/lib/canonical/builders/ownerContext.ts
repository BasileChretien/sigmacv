/** Owner-level figures derived from the built sections: research areas and career context. */

import { isHidden, itemEffectiveYear, type CareerContext, type CvSection } from "../schema";

/**
 * Aggregate the account holder's most frequent research FIELDS (OpenAlex
 * `primary_topic.field`, via `meta.topic`) across the CURATED works — `{field,
 * count}` sorted by count desc then name, capped. Pure + data-minimised: only the
 * fields of works actually ON the CV are counted (hidden / "not mine" works are
 * skipped, so a same-name over-merge in an unrelated field can't pollute it), and
 * only the aggregate is stored — the raw per-item topics stay stripped from the
 * public projection. Drives the owner-level "Research areas" summary.
 */
export function computeResearchAreas(sections: CvSection[]): { field: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const s of sections) {
    for (const it of s.items) {
      if (!it.included || it.notMine) continue;
      const field = it.meta.topic?.field?.trim();
      if (field) counts.set(field, (counts.get(field) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([field, count]) => ({ field, count }))
    .sort((a, b) => b.count - a.count || a.field.localeCompare(b.field))
    .slice(0, 12);
}

/** Section types whose items count towards the first-publication year. */
const FIRST_PUBLICATION_TYPES: ReadonlySet<CvSection["type"]> = new Set([
  "publications",
  "preprints",
]);

/**
 * The earliest year among the KEPT (non-hidden, not "not mine") publications and
 * preprints, honouring a per-work year correction — or undefined when there is
 * none. Pure. Feeds `owner.careerContext.firstPublicationYear`, a plain
 * context line ("First publication: 2012"); it is NEVER used to divide, weight or
 * normalise any other figure (DORA / CoARA — see `CareerContextSchema`).
 */
export function deriveFirstPublicationYear(sections: CvSection[]): number | undefined {
  let earliest: number | undefined;
  for (const s of sections) {
    if (!FIRST_PUBLICATION_TYPES.has(s.type)) continue;
    for (const it of s.items) {
      if (isHidden(it)) continue;
      const year = itemEffectiveYear(it);
      if (year !== undefined && (earliest === undefined || year < earliest)) earliest = year;
    }
  }
  return earliest;
}

/**
 * The owner's career context for a (re)build: the DECLARED parts (entries, the
 * owner's own first-publication year, the show flag) are carried over from the
 * previous document untouched — a re-sync must never wipe what the owner typed —
 * while the DERIVED first-publication year is recomputed from the kept works.
 * Undefined when there is nothing to carry and nothing derived (most documents).
 */
export function buildCareerContext(
  previous: CareerContext | undefined,
  sections: CvSection[],
): CareerContext | undefined {
  const firstPublicationYear = deriveFirstPublicationYear(sections);
  if (!previous && firstPublicationYear === undefined) return undefined;
  return {
    entries: previous?.entries ?? [],
    firstPublicationYear,
    firstPublicationYearOverride: previous?.firstPublicationYearOverride,
    showFirstPublicationYear: previous?.showFirstPublicationYear ?? false,
  };
}
