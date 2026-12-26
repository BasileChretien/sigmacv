import type { CanonicalCv } from "@/lib/canonical/schema";

/**
 * Hard cap on the TOTAL number of items across all sections, enforced on SAVE
 * only. A real auto-synced CV is far below this (bounded by the ~5k OpenAlex
 * fetch cap), but a crafted document with tens of thousands of citeproc items
 * would make a public-page render pin the single-process event loop. Reads are
 * never rejected by this — only writes — so it can't make a stored CV vanish.
 */
export const MAX_TOTAL_CV_ITEMS = 12_000;

/** Thrown when a save would exceed {@link MAX_TOTAL_CV_ITEMS}. */
export class CvTooLargeError extends Error {
  constructor() {
    super("CV exceeds the maximum number of items.");
    this.name = "CvTooLargeError";
  }
}

/** Total items across all sections of a canonical CV. */
export function cvItemCount(cv: Pick<CanonicalCv, "sections">): number {
  return cv.sections.reduce((n, s) => n + s.items.length, 0);
}

/**
 * Trim a CV's items to at most `max` total across all sections, preserving
 * section order and within-section order (later sections lose items first).
 * Immutable; a no-op when already under the cap. Used to keep the sync path from
 * persisting a document the public render couldn't safely handle, without ever
 * failing the sync (fail-soft).
 */
export function capCvItems(cv: CanonicalCv, max: number): CanonicalCv {
  if (cvItemCount(cv) <= max) return cv;
  let remaining = max;
  const sections = cv.sections.map((s) => {
    if (remaining <= 0) return { ...s, items: [] };
    if (s.items.length <= remaining) {
      remaining -= s.items.length;
      return s;
    }
    const items = s.items.slice(0, remaining);
    remaining = 0;
    return { ...s, items };
  });
  return { ...cv, sections };
}
