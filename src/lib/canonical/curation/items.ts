/** Edits of one item: show/hide, "not mine", featured, reviewed, order, text, removal. */

import {
  isHidden,
  type CanonicalCv,
  type CvItem,
  type CvSection,
  type NotMineReason,
} from "../schema";
import { CANDIDATE_REVIEW_FLAGS } from "../review";
import { normalizeCreditRoles } from "../credit";
import { type Direction, sortByOrder, reindex, mapSection } from "./shared";

/**
 * The `reviewedAt` an item carries after a show/hide. Switching a REVIEW
 * CANDIDATE on (a work built hidden with a `name-matched` / `orcid-doi` flag)
 * is the owner's adjudication — "this is mine, show it" — so it stamps the
 * review exactly as pressing the row's Confirm button would; every other
 * show/hide leaves the field alone (hiding is not a verdict on attribution).
 * Shared by the single-item and bulk paths so they cannot drift.
 */
export function reviewedAtAfterInclude(
  item: Pick<CvItem, "included" | "notMine" | "reviewedAt" | "meta">,
  included: boolean,
  now: string,
): string | undefined {
  if (item.reviewedAt) return item.reviewedAt;
  if (!included || item.notMine) return undefined;
  return CANDIDATE_REVIEW_FLAGS.has(item.meta.reviewFlag) ? now : undefined;
}

/** Hide/show an item on the CV (display curation; the work is still the user's).
 *  Showing a review candidate also confirms it ({@link reviewedAtAfterInclude}). */
export function setItemIncluded(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  included: boolean,
  opts: { now?: string } = {},
): CanonicalCv {
  const now = opts.now ?? new Date().toISOString();
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) =>
      it.id === itemId
        ? { ...it, included, reviewedAt: reviewedAtAfterInclude(it, included, now) }
        : it,
    ),
  }));
}

/**
 * The `reviewedAt` an item should carry after a "not mine" assertion is set or
 * retracted. Shared by the single-item and bulk paths, which previously each
 * carried their own copy of this rule and drifted apart.
 *
 * Asserting is an adjudication, so it stamps the review. Retracting an assertion
 * is ALSO an adjudication — the user looked and decided the work is theirs after
 * all — so it leaves the item reviewed rather than returning it to
 * "never examined".
 *
 * But retraction only adjudicates an item that WAS asserted. Applying a retract to
 * an item that was never `notMine` is a no-op for that item and must not stamp it:
 * the bulk path made exactly that mistake, so one click on a selection could
 * promote works nobody had examined to confirmed — laundering unreviewed works
 * into the strongest evidence class.
 */
export function reviewedAtAfterNotMine(
  item: Pick<CvItem, "notMine" | "reviewedAt">,
  notMine: boolean,
  now: string,
): string | undefined {
  if (notMine) return now;
  // Retracting an assertion the item actually carried: that is a review.
  if (item.notMine) return item.reviewedAt ?? now;
  // Item was never asserted — untouched.
  return item.reviewedAt;
}

/**
 * Assert / retract "this work is not mine" (a disambiguation claim, distinct
 * from a display hide). On assert: stamps `notMineAssertedAt` and records the
 * optional structured `reason`. On retract: clears both. `now` is threaded in
 * for determinism; falls back to wall-clock if omitted.
 */
export function setItemNotMine(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  notMine: boolean,
  opts: { reason?: NotMineReason; now?: string } = {},
): CanonicalCv {
  const now = opts.now ?? new Date().toISOString();
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) =>
      it.id === itemId
        ? {
            ...it,
            notMine,
            notMineAssertedAt: notMine ? now : undefined,
            notMineReason: notMine ? opts.reason : undefined,
            reviewedAt: reviewedAtAfterNotMine(it, notMine, now),
          }
        : it,
    ),
  }));
}

/**
 * Pin / unpin a publication as "selected / featured". A pure display-curation
 * choice: a featured work sorts to the TOP of its section (ahead of the normal
 * order) and is marked with a quiet "Selected" star at render — the equivalent of
 * a CV's hand-picked "Selected publications" list. Survives re-sync (`build.ts`
 * carries `featured` like `included`). Distinct from `included`/`notMine`.
 */
export function setItemFeatured(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  featured: boolean,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => (it.id === itemId ? { ...it, featured } : it)),
  }));
}

/**
 * Mark an item as REVIEWED-AND-CONFIRMED by the account holder, or clear that
 * mark. Purely a record of adjudication: it changes nothing about what renders,
 * and is orthogonal to `included` (display) and `notMine` (disambiguation).
 *
 * Confirming does NOT retract a `notMine` assertion — `itemReviewState` gives
 * `notMine` precedence, so the pair can never present a contradictory state. To
 * un-reject, retract the assertion with {@link setItemNotMine}.
 *
 * `now` is threaded in for determinism; falls back to wall-clock if omitted.
 */
export function setItemReviewed(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  reviewed: boolean,
  opts: { now?: string } = {},
): CanonicalCv {
  const now = opts.now ?? new Date().toISOString();
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) =>
      it.id === itemId ? { ...it, reviewedAt: reviewed ? now : undefined } : it,
    ),
  }));
}

/** Move an item up/down within its section. */
export function moveItem(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  direction: Direction,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => {
    const items = sortByOrder(s.items);
    const idx = items.findIndex((i) => i.id === itemId);
    if (idx < 0) return s;
    const target = direction === "up" ? idx - 1 : idx + 1;
    if (target < 0 || target >= items.length) return s;
    const next = [...items];
    const a = next[idx]!;
    const b = next[target]!;
    next[idx] = b;
    next[target] = a;
    return { ...s, items: next.map((it, i) => ({ ...it, order: i })) };
  });
}

/** Move an item to an explicit index within its section (drag-and-drop). */
export function moveItemTo(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  targetIndex: number,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => {
    const items = sortByOrder(s.items);
    const from = items.findIndex((i) => i.id === itemId);
    if (from < 0) return s;
    const clamped = Math.max(0, Math.min(targetIndex, items.length - 1));
    if (clamped === from) return s;
    const next = [...items];
    const [moved] = next.splice(from, 1);
    next.splice(clamped, 0, moved!);
    return { ...s, items: next.map((it, i) => ({ ...it, order: i })) };
  });
}

/** Edit an item's free-text display string (manual entries). */
export function updateItemText(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  displayText: string,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => (it.id === itemId ? { ...it, displayText } : it)),
  }));
}

/**
 * Declare (or clear) the account holder's own CRediT contribution roles on a
 * citation item — the editor's role picker. The list is normalised to the 14
 * canonical identifiers (unknown values dropped, duplicates collapsed, taxonomy
 * order), stored in `meta.creditRoles` with `creditRolesSource: "self"` so the
 * renderer can label it "self-declared" and the Crossref enrichment never
 * overwrites it. An EMPTY selection clears both fields (the next sync may then
 * fill them from the publisher's deposit again). Pure + immutable; a no-op for
 * an unknown item or a non-citation entry.
 */
export function setCreditRoles(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  roles: readonly string[],
): CanonicalCv {
  const normalized = normalizeCreditRoles(roles);
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId || !it.csl) return it;
      return normalized.length === 0
        ? { ...it, meta: { ...it.meta, creditRoles: undefined, creditRolesSource: undefined } }
        : { ...it, meta: { ...it.meta, creditRoles: normalized, creditRolesSource: "self" } };
    }),
  }));
}

/** Remove an item from its section (used for user-added manual entries). */
export function removeItem(cv: CanonicalCv, sectionId: string, itemId: string): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: reindex(s.items.filter((it) => it.id !== itemId)),
  }));
}

/**
 * Return a section's displayable items, sorted by order — the exact list a
 * renderer should emit. Excludes both hidden and "not mine" items (the single
 * chokepoint every renderer shares, so the assertion is enforced everywhere).
 */
export function visibleItems(section: CvSection) {
  return reindex(section.items.filter((it) => !isHidden(it)));
}
