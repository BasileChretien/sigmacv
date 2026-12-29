/** Where a dataset or software deposit was, and is, on show in the owner's CV. */

import { isHidden, type CanonicalCv, type CvItem, type CvSection } from "../schema";
import { isSoftwareItem } from "../softwareItem";

type Previous = CanonicalCv | null | undefined;

/** The section a deposit goes to, by its recorded type. */
const sectionTypeOf = (it: CvItem): "software" | "datasets" =>
  isSoftwareItem(it) ? "software" : "datasets";

const isSectionHidden = (previous: Previous, type: CvSection["type"]): boolean =>
  previous?.sections.find((s) => s.type === type)?.visible === false;

/**
 * Whether a deposit is on show in the section the owner has for it: neither may be hidden,
 * nor the entry left out of the current view, which may still list it under the section it
 * is leaving.
 */
export function isDepositOnShow(previous: Previous): (it: CvItem) => boolean {
  const excluded = new Set(Object.values(previous?.display.excludedItems ?? {}).flat());
  return (it) =>
    !isHidden(it) && !isSectionHidden(previous, sectionTypeOf(it)) && !excluded.has(it.id);
}

/**
 * `entries`, where one whose new type belongs in a section the owner hid keeps the type it
 * had while it was on show in the other: it would vanish from the CV otherwise, with nobody
 * having hidden it. The type, not only the place: the migration on read files by type too.
 * It moves at the first sync after the owner shows that section.
 */
export function keepOnShow(entries: readonly CvItem[], previous: Previous): CvItem[] {
  return entries.map((it) => {
    const type = sectionTypeOf(it);
    if (isHidden(it) || !isSectionHidden(previous, type)) return it;
    const from = previous?.sections.find(
      (s) => s.type === (type === "software" ? "datasets" : "software"),
    );
    if (!from?.visible) return it;
    const ids = new Set([it.id, ...(it.meta.replaces ?? [])]);
    const was = from.items.find((old) => ids.has(old.id) && !isHidden(old));
    return was ? { ...it, meta: { ...it.meta, type: was.meta.type } } : it;
  });
}
