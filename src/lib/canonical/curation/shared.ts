/** Helpers the curation modules share. */

import type { CanonicalCv, CvSection } from "../schema";

export type Direction = "up" | "down";

export function sortByOrder<T extends { order: number }>(arr: readonly T[]): T[] {
  return [...arr].sort((a, b) => a.order - b.order);
}

export function reindex<T extends { order: number }>(arr: readonly T[]): T[] {
  return sortByOrder(arr).map((x, i) => ({ ...x, order: i }));
}

export function mapSection(
  cv: CanonicalCv,
  sectionId: string,
  fn: (s: CvSection) => CvSection,
): CanonicalCv {
  return {
    ...cv,
    sections: cv.sections.map((s) => (s.id === sectionId ? fn(s) : s)),
  };
}

/** "https://doi.org/10.1/x" (or "doi:10.1/x") → "10.1/x". */
export function bareDoi(doi: string): string {
  return doi.trim().replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:)/i, "");
}
