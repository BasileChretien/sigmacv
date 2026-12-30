/** Edits of a section, and the order sections display in. */

import {
  DEFAULT_SECTION_ORDER,
  PROSE_BODY_MAX,
  isProseSectionType,
  type CanonicalCv,
  type CvSection,
  type CvSectionType,
} from "../schema";
import { sectionTitle } from "@/lib/i18n";
import { type Direction, sortByOrder, mapSection } from "./shared";

export function setSectionVisible(
  cv: CanonicalCv,
  sectionId: string,
  visible: boolean,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({ ...s, visible }));
}

/**
 * Remove a section from the CV entirely (distinct from `setSectionVisible`,
 * which keeps it in the editor but hides it from the rendered CV). Re-addable
 * types reappear in the "Add a section" menu (it lists addable types not
 * currently present); a manual "other"/custom section is simply gone (re-add a
 * blank one anytime). Its items are dropped — source-driven sections are
 * rebuilt on the next re-sync, manual entries are not. No-op for unknown ids.
 */
export function removeSection(cv: CanonicalCv, sectionId: string): CanonicalCv {
  const next = cv.sections.filter((s) => s.id !== sectionId);
  return next.length === cv.sections.length ? cv : { ...cv, sections: next };
}

export function renameSection(cv: CanonicalCv, sectionId: string, title: string): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({ ...s, title }));
}

/**
 * Toggle the "start this section on a new page" manual page break (PDF/print).
 * Stored as a section-id list in `display.pageBreakBefore`; no-op if already in
 * the requested state.
 */
export function setSectionPageBreak(cv: CanonicalCv, sectionId: string, on: boolean): CanonicalCv {
  const current = cv.display.pageBreakBefore ?? [];
  if (on === current.includes(sectionId)) return cv;
  const next = on ? [...current, sectionId] : current.filter((id) => id !== sectionId);
  return { ...cv, display: { ...cv.display, pageBreakBefore: next } };
}

/** Move a whole section up/down. */
export function moveSection(cv: CanonicalCv, sectionId: string, direction: Direction): CanonicalCv {
  const sections = sortByOrder(cv.sections);
  const idx = sections.findIndex((s) => s.id === sectionId);
  if (idx < 0) return cv;
  const target = direction === "up" ? idx - 1 : idx + 1;
  if (target < 0 || target >= sections.length) return cv;
  const next = [...sections];
  const a = next[idx]!;
  const b = next[target]!;
  next[idx] = b;
  next[target] = a;
  return {
    ...cv,
    sections: next.map((s, i) => ({ ...s, order: i })),
    display: { ...cv.display, sectionsCustomized: true },
  };
}

/** Move a section to an explicit index (drag-and-drop). */
export function moveSectionTo(
  cv: CanonicalCv,
  sectionId: string,
  targetIndex: number,
): CanonicalCv {
  const sections = sortByOrder(cv.sections);
  const from = sections.findIndex((s) => s.id === sectionId);
  if (from < 0) return cv;
  const clamped = Math.max(0, Math.min(targetIndex, sections.length - 1));
  if (clamped === from) return cv;
  const next = [...sections];
  const [moved] = next.splice(from, 1);
  next.splice(clamped, 0, moved!);
  return {
    ...cv,
    sections: next.map((s, i) => ({ ...s, order: i })),
    display: { ...cv.display, sectionsCustomized: true },
  };
}

/**
 * Reorder sections to an explicit id sequence — the result of a pointer
 * drag-and-drop (Motion `Reorder` hands back the full new order). Any ids the
 * caller omits (defensive) keep their existing relative order, appended at the
 * end, so a stale/partial list can never drop a section.
 */
export function reorderSections(cv: CanonicalCv, orderedIds: readonly string[]): CanonicalCv {
  const sorted = sortByOrder(cv.sections);
  const byId = new Map(cv.sections.map((s) => [s.id, s]));
  const ordered: CvSection[] = [];
  for (const id of orderedIds) {
    const s = byId.get(id);
    if (s) {
      ordered.push(s);
      byId.delete(id);
    }
  }
  for (const s of sortByOrder([...byId.values()])) ordered.push(s);
  // No-op (preserve identity) when the order is unchanged — avoids a needless
  // save/re-render when Motion fires onReorder with the current order.
  const unchanged = ordered.every((s, i) => sorted[i]?.id === s.id);
  if (unchanged) return cv;
  return {
    ...cv,
    sections: ordered.map((s, i) => ({ ...s, order: i })),
    display: { ...cv.display, sectionsCustomized: true },
  };
}

/**
 * Create an empty section of the given type (if it doesn't already exist), at
 * its canonical order with a localized title. The user then adds entries via
 * the add-entry input. Used by the editor's "Add a section" menu.
 */
export function addSection(cv: CanonicalCv, sectionType: CvSectionType): CanonicalCv {
  // A `statement` section can legitimately recur (the user titles each one), so
  // it is NOT deduplicated by type; every other type is single-instance.
  if (sectionType !== "statement" && cv.sections.some((s) => s.type === sectionType)) {
    return cv;
  }
  const isProse = isProseSectionType(sectionType);
  // Unique id: a recurring `statement` needs a distinct id per instance.
  const id =
    sectionType === "statement"
      ? `statement:${
          /* a short unique suffix; Date.now keeps it stable + deterministic-enough */
          cv.sections.filter((s) => s.type === "statement").length
        }:${cv.sections.length}`
      : sectionType;
  const newSection: CvSection = {
    id,
    type: sectionType,
    title: sectionTitle(cv.display.locale, sectionType),
    visible: true,
    order: DEFAULT_SECTION_ORDER[sectionType],
    items: [],
    // Prose sections carry a (initially empty) free-text body instead of items.
    ...(isProse ? { body: "" } : {}),
  };
  return { ...cv, sections: [...cv.sections, newSection] };
}

/**
 * Set a prose section's free-text `body` (the heading + running prose a
 * `PROSE_SECTION_TYPES` section renders instead of items). Bounded to the schema
 * cap. Pure + immutable; no-op for an unknown section id. Non-prose sections are
 * left untouched in practice (the editor only calls this for prose sections), but
 * the op itself simply writes `body` on whatever section id it's given.
 */
export function setSectionBody(cv: CanonicalCv, sectionId: string, body: string): CanonicalCv {
  const clamped = body.slice(0, PROSE_BODY_MAX);
  return mapSection(cv, sectionId, (s) => ({ ...s, body: clamped }));
}

/**
 * Sections in their effective display order. Until the user has manually
 * reordered (sectionsCustomized), the canonical default order is applied at
 * display time — so a stored doc built before the default existed still shows
 * Positions/Education first WITHOUT needing a re-sync. Once customized, the
 * user's stored order wins.
 */
export function orderedSections(cv: CanonicalCv): CvSection[] {
  if (cv.display.sectionsCustomized) return sortByOrder(cv.sections);
  // Fall back to a high order for any unrecognised type (e.g. a section type
  // removed in a future schema version that survives in a stored doc) so the
  // comparator can never return NaN — a NaN comparator makes the result of
  // Array.prototype.sort implementation-defined.
  const orderOf = (s: CvSection): number => DEFAULT_SECTION_ORDER[s.type] ?? 999;
  return [...cv.sections].sort((a, b) => orderOf(a) - orderOf(b));
}

/** Visible sections that should appear, in effective display order. */
export function visibleSections(cv: CanonicalCv): CvSection[] {
  return orderedSections(cv).filter((s) => s.visible);
}
