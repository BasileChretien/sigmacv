/** Display choices: settings, saved presets, per-view item selection, language. */

import { isProseSectionType, type CanonicalCv, type DisplayChoices } from "../schema";
import { isDefaultSectionTitle, sectionTitle } from "@/lib/i18n";
import { visibleItems } from "./items";
import { orderedSections } from "./sections";

/** Update one or more display choices (citation style, highlight, etc.). */
export function updateDisplay(cv: CanonicalCv, patch: Partial<DisplayChoices>): CanonicalCv {
  return { ...cv, display: { ...cv.display, ...patch } };
}

/** Stable preset id derived from its name (so re-saving a name updates it). */
function presetId(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `preset:${slug || "view"}`;
}

/**
 * Save the current display choices + section visibility as a NAMED preset (a
 * reusable "view" of the same curated data — e.g. full CV vs. grant biosketch).
 * Upserts by name. No-op for a blank name. Curation data is never duplicated.
 */
export function savePreset(cv: CanonicalCv, name: string): CanonicalCv {
  const trimmed = name.trim();
  if (!trimmed) return cv;
  const id = presetId(trimmed);
  const preset = {
    id,
    name: trimmed,
    display: cv.display,
    sectionVisibility: Object.fromEntries(cv.sections.map((s) => [s.id, s.visible])),
    // Snapshot the EFFECTIVE section order (what the user currently sees), so the
    // preset restores this version's section sequence, not just its visibility.
    sectionOrder: orderedSections(cv).map((s) => s.id),
  };
  const others = (cv.presets ?? []).filter((p) => p.id !== id);
  return { ...cv, presets: [...others, preset] };
}

/** Apply a saved preset: restore its display choices, section visibility and (for
 *  presets saved with one) section order. The underlying items/curation are
 *  untouched. No-op if the id is unknown. */
export function applyPreset(cv: CanonicalCv, id: string): CanonicalCv {
  const preset = (cv.presets ?? []).find((p) => p.id === id);
  if (!preset) return cv;
  // Section order: a section in the preset's snapshot takes that index; any newer
  // section (added since the preset was saved) sorts after, keeping its relative
  // order. Empty snapshot (legacy preset) ⇒ order untouched.
  const order = preset.sectionOrder ?? [];
  const hasSavedOrder = order.length > 0;
  const orderIndex = new Map(order.map((sid, i) => [sid, i]));
  // A section the view never saw: a PROSE one was created by a layout applied
  // after the view was saved (its heading is that layout's), so the view hides it;
  // an ITEM section (a data section a later sync added) keeps its visibility.
  const knowsAny = Object.keys(preset.sectionVisibility).length > 0;
  const sections = cv.sections.map((s) => {
    const visible =
      s.id in preset.sectionVisibility
        ? preset.sectionVisibility[s.id]!
        : knowsAny && isProseSectionType(s.type)
          ? false
          : s.visible;
    if (!hasSavedOrder) return { ...s, visible };
    return { ...s, visible, order: orderIndex.get(s.id) ?? order.length + s.order };
  });
  // With a saved order, restore the display verbatim — it carries the
  // `sectionsCustomized` flag from the same state the order was snapshotted in, so
  // a custom order renders and a default-order snapshot stays default. A LEGACY
  // preset (no saved order) must not touch ordering at all, so keep the LIVE
  // `sectionsCustomized` flag — otherwise restoring an old `false` would flip a
  // currently-customized CV back to default ordering and silently reorder it.
  const display = hasSavedOrder
    ? { ...preset.display }
    : { ...preset.display, sectionsCustomized: cv.display.sectionsCustomized };
  return { ...cv, display, sections };
}

/** Delete a saved preset by id (no-op if unknown). */
export function deletePreset(cv: CanonicalCv, id: string): CanonicalCv {
  const presets = cv.presets ?? [];
  const next = presets.filter((p) => p.id !== id);
  return next.length === presets.length ? cv : { ...cv, presets: next };
}

// ─── Per-view item selection (display.excludedItems) ─────────────────────────
// A preset captures the WHOLE `display`, so these per-view show/hide choices are
// saved + restored with presets automatically — no preset-specific code needed.

/** Immutable: set (or prune-when-empty) a section's exclusion list. Exported
 *  for the bulk ops (`bulkCurate.ts`), which rewrite a whole list at once. */
export function withExcludedItems(cv: CanonicalCv, sectionId: string, ids: string[]): CanonicalCv {
  const rest: Record<string, string[]> = { ...(cv.display.excludedItems ?? {}) };
  if (ids.length === 0) delete rest[sectionId];
  else rest[sectionId] = ids;
  const excludedItems = Object.keys(rest).length > 0 ? rest : undefined;
  return { ...cv, display: { ...cv.display, excludedItems } };
}

/** Item ids excluded from the current view for a section (empty if none). */
export function viewExcludedIds(display: DisplayChoices, sectionId: string): Set<string> {
  return new Set(display.excludedItems?.[sectionId] ?? []);
}

/** True if `itemId` is shown (not excluded) in the current view. */
export function isItemShownInView(
  display: DisplayChoices,
  sectionId: string,
  itemId: string,
): boolean {
  return !(display.excludedItems?.[sectionId] ?? []).includes(itemId);
}

/**
 * Show or hide ONE item in the CURRENT view — a cosmetic per-view choice, NOT
 * "not mine". Hiding adds it to the section's exclusion list; showing removes it.
 * Immutable; empty lists are pruned so an untouched section leaves no trace.
 */
export function setItemInView(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  show: boolean,
): CanonicalCv {
  const existing = cv.display.excludedItems?.[sectionId] ?? [];
  const next = show
    ? existing.filter((id) => id !== itemId)
    : existing.includes(itemId)
      ? existing
      : [...existing, itemId];
  return withExcludedItems(cv, sectionId, next);
}

/** Show ALL of a section's items in the current view (clear its exclusions). */
export function clearViewExclusions(cv: CanonicalCv, sectionId: string): CanonicalCv {
  return withExcludedItems(cv, sectionId, []);
}

/**
 * Show ONLY `keepIds` in the current view (hide every other currently-visible
 * item in the section) — the "show just these" shortcut on top of the deny-list.
 * A later-synced item, absent from the section now, is NOT pre-hidden.
 */
export function showOnlyInView(cv: CanonicalCv, sectionId: string, keepIds: string[]): CanonicalCv {
  const section = cv.sections.find((s) => s.id === sectionId);
  if (!section) return cv;
  const keep = new Set(keepIds);
  const excluded = visibleItems(section)
    .map((it) => it.id)
    .filter((id) => !keep.has(id));
  return withExcludedItems(cv, sectionId, excluded);
}

/**
 * Switch the document language. Beyond setting `display.locale` (which drives
 * citeproc's citation language), this RE-LOCALIZES every section heading that
 * still holds its default title — so changing the language immediately changes
 * the visible section titles in the rendered CV, not just the editor chrome.
 * Headings the user deliberately renamed are left untouched.
 */
export function setLocale(cv: CanonicalCv, locale: string): CanonicalCv {
  return {
    ...cv,
    display: { ...cv.display, locale },
    sections: cv.sections.map((s) =>
      isDefaultSectionTitle(s.type, s.title) ? { ...s, title: sectionTitle(locale, s.type) } : s,
    ),
  };
}
