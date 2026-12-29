/** The owner's answers to advisory flags: duplicates, review candidates, misattribution. */

import { isHidden, type CanonicalCv, type CvItem } from "../schema";
import { duplicatePairKey } from "../duplicates";
import { mapSection } from "./shared";

/**
 * "Keep both" — dismiss a detected duplicate so the detector never re-flags this
 * pair (the decision must survive re-sync, unlike the recomputed verdict). It
 * (1) records the order-independent pair key in `display.dismissedDuplicates`
 * (keyed by stable DOI/PMID anchors so it survives id churn) and (2) clears the
 * item's advisory hint now so the badge disappears immediately. Pure + immutable;
 * a no-op when the item carries no duplicate hint. Locating the representative
 * spans sections (a duplicate group can cross Publications/Preprints/Datasets).
 */
export function dismissDuplicate(cv: CanonicalCv, sectionId: string, itemId: string): CanonicalCv {
  const section = cv.sections.find((s) => s.id === sectionId);
  const item = section?.items.find((it) => it.id === itemId);
  const dup = item?.meta.duplicateOf;
  if (!item || !dup) return cv;

  let rep: CvItem | undefined;
  for (const s of cv.sections) {
    const found = s.items.find((it) => it.id === dup.itemId);
    if (found) {
      rep = found;
      break;
    }
  }
  // The representative should always exist (same build), but stay defensive.
  /* v8 ignore next -- representative is always present in a freshly-built CV */
  if (!rep) return cv;

  const key = duplicatePairKey(item, rep);
  const existing = cv.display.dismissedDuplicates ?? [];
  const dismissedDuplicates = existing.includes(key) ? existing : [...existing, key];

  return {
    ...cv,
    display: { ...cv.display, dismissedDuplicates },
    sections: cv.sections.map((s) =>
      s.id === sectionId
        ? {
            ...s,
            items: s.items.map((it) =>
              it.id === itemId ? { ...it, meta: clearedDuplicateHint(it) } : it,
            ),
          }
        : s,
    ),
  };
}

/** A copy of an item's `meta` with the duplicate hint removed (other review
 *  flags preserved; a bare "duplicate" flag cleared). */
function clearedDuplicateHint(it: CvItem): CvItem["meta"] {
  const { duplicateOf: _drop, ...rest } = it.meta;
  return {
    ...rest,
    reviewFlag: it.meta.reviewFlag === "duplicate" ? undefined : it.meta.reviewFlag,
  };
}

/**
 * Clear an item's advisory duplicate hint WITHOUT dismissing the pair — used when
 * the user keeps THIS entry and hides the OTHER one. The badge lives on this row
 * but the resolving action (hiding the partner) happens on a different row, so
 * this clears the badge optimistically. No dismissal key is recorded: the
 * detector already ignores the now-hidden partner, so the pair won't re-flag, and
 * "keep both" stays the only path that marks a pair as a non-duplicate (keeping
 * the research false-positive signal honest). No-op if there's no hint.
 */
export function clearDuplicateFlag(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
): CanonicalCv {
  const item = cv.sections.find((s) => s.id === sectionId)?.items.find((it) => it.id === itemId);
  if (!item || (item.meta.reviewFlag !== "duplicate" && item.meta.duplicateOf === undefined)) {
    return cv; // nothing to clear (preserve identity → no needless re-render)
  }
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => (it.id === itemId ? { ...it, meta: clearedDuplicateHint(it) } : it)),
  }));
}

/**
 * "Keep all" for a duplicate GROUP of N≥2 members — dismiss EVERY pair among the
 * members (so the detector can never re-form the cluster) and clear all their
 * hints now. This is the only path that records the group as a non-duplicate
 * (the research false-positive signal); "keep only one" instead hides the rest,
 * which the detector already ignores, so it needs no dismissal. Pure + immutable;
 * a no-op for fewer than 2 resolvable ids. Keyed by stable DOI/PMID anchors so it
 * survives re-sync id churn, exactly like {@link dismissDuplicate}.
 */
export function dismissDuplicateGroup(cv: CanonicalCv, itemIds: readonly string[]): CanonicalCv {
  const ids = new Set(itemIds);
  const members: CvItem[] = [];
  for (const s of cv.sections) for (const it of s.items) if (ids.has(it.id)) members.push(it);
  if (members.length < 2) return cv;

  const keys = new Set(cv.display.dismissedDuplicates ?? []);
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      keys.add(duplicatePairKey(members[i]!, members[j]!));
    }
  }
  return {
    ...cv,
    display: { ...cv.display, dismissedDuplicates: [...keys] },
    sections: cv.sections.map((s) => ({
      ...s,
      items: s.items.map((it) =>
        ids.has(it.id) && (it.meta.reviewFlag === "duplicate" || it.meta.duplicateOf !== undefined)
          ? { ...it, meta: clearedDuplicateHint(it) }
          : it,
      ),
    })),
  };
}

/**
 * "Keep hidden" on a review candidate (an ORCID-discovered `orcid-doi` work, or
 * a name+org-matched `name-matched` registry entry): the user has triaged it and
 * wants it OFF the CV without nagging — and WITHOUT recording a "not mine"
 * disambiguation claim (it may well be theirs; they just don't want it shown).
 * Records the item id in `display.dismissedReviewCandidates` so the review badge
 * and the CV-health checklist stop flagging it, and keeps the item hidden
 * (`included:false`). Pure + immutable. The decision survives re-sync (the id is
 * stable for both flavours). A no-op when the item is absent or already
 * dismissed (preserve identity → no needless re-render).
 */
export function dismissReviewCandidate(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
): CanonicalCv {
  const item = cv.sections.find((s) => s.id === sectionId)?.items.find((it) => it.id === itemId);
  if (!item) return cv;
  const existing = cv.display.dismissedReviewCandidates ?? [];
  if (existing.includes(itemId) && !item.included) return cv;
  const dismissedReviewCandidates = existing.includes(itemId) ? existing : [...existing, itemId];
  return {
    ...cv,
    display: { ...cv.display, dismissedReviewCandidates },
    sections: cv.sections.map((s) =>
      s.id === sectionId
        ? { ...s, items: s.items.map((it) => (it.id === itemId ? { ...it, included: false } : it)) }
        : s,
    ),
  };
}

/**
 * "Yes, it's mine" on a `likely-misattributed` work: the user has confirmed the
 * heuristic was wrong and the paper IS theirs. UNLIKE "Keep hidden", the work stays
 * SHOWN (`included` untouched) — we only record its id in
 * `display.dismissedReviewCandidates` so the misattribution badge + the CV-health
 * count stop flagging it. Pure + immutable; survives re-sync (the flag is recomputed
 * every build but the dismissal silences it). No-op if already dismissed.
 */
export function confirmMisattribution(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
): CanonicalCv {
  const item = cv.sections.find((s) => s.id === sectionId)?.items.find((it) => it.id === itemId);
  if (!item) return cv;
  const existing = cv.display.dismissedReviewCandidates ?? [];
  if (existing.includes(itemId)) return cv;
  return {
    ...cv,
    display: { ...cv.display, dismissedReviewCandidates: [...existing, itemId] },
  };
}

/**
 * Bulk "they're all mine": confirm EVERY visible, still-flagged
 * `likely-misattributed` work at once (the escape hatch for a high-namesake user
 * facing several flags). Records each id in `display.dismissedReviewCandidates`,
 * leaving the works shown. Pure + immutable; only ever the SAFE direction (never a
 * bulk hide/disown). No-op when nothing is outstanding.
 */
export function confirmAllMisattributed(cv: CanonicalCv): CanonicalCv {
  const existing = cv.display.dismissedReviewCandidates ?? [];
  const seen = new Set(existing);
  const add: string[] = [];
  for (const s of cv.sections) {
    for (const it of s.items) {
      if (it.meta.reviewFlag === "likely-misattributed" && !isHidden(it) && !seen.has(it.id)) {
        add.push(it.id);
        seen.add(it.id);
      }
    }
  }
  if (add.length === 0) return cv;
  return {
    ...cv,
    display: { ...cv.display, dismissedReviewCandidates: [...existing, ...add] },
  };
}
