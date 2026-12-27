"use client";

import { useMemo } from "react";
import { orderedSections } from "@/lib/canonical/curate";
import { type CanonicalCv, type CvItem, isHidden } from "@/lib/canonical/schema";

/**
 * Pending (visible, unresolved) duplicates in DOCUMENT order — across every
 * section, top to bottom — each tagged with a monotonic `pos` so "the next one"
 * is well-defined for the review flow. Order matches what the editor renders
 * (`orderedSections` + within-section `order`).
 */
export function orderedPendingDups(
  cv: CanonicalCv,
): Array<{ id: string; sectionId: string; pos: number }> {
  const out: Array<{ id: string; sectionId: string; pos: number }> = [];
  let pos = 0;
  for (const s of orderedSections(cv)) {
    for (const it of [...s.items].sort((a, b) => a.order - b.order)) {
      const here = pos++;
      if (it.meta.reviewFlag === "duplicate" && !isHidden(it)) {
        out.push({ id: it.id, sectionId: s.id, pos: here });
      }
    }
  }
  return out;
}

/** An entry with the section it is in. */
export type Located = { item: CvItem; sectionId: string; sectionTitle: string };

/** Every entry of the CV by id, and the members of each duplicate group. */
export function useDuplicateGroups(cv: CanonicalCv) {
  // Index every item by id with its full data + section (the editor owns the
  // whole CV; ItemRow only knows its own item). Used to resolve a duplicate's
  // group members side-by-side and to act on them across sections.
  const itemIndex = useMemo(() => {
    const m = new Map<string, Located>();
    for (const s of cv.sections) {
      for (const it of s.items) m.set(it.id, { item: it, sectionId: s.id, sectionTitle: s.title });
    }
    return m;
  }, [cv.sections]);

  // Resolve each duplicate GROUP (keyed by `duplicateOf.groupId`, the
  // representative's id) → all its located members (the representative + every
  // flagged member). A cluster can be 2, 3 or more items across sections.
  const dupGroups = useMemo(() => {
    const groups = new Map<string, Located[]>();
    const push = (gid: string, entry: Located | undefined) => {
      if (!entry) return;
      const list = groups.get(gid) ?? [];
      if (!list.some((e) => e.item.id === entry.item.id)) list.push(entry);
      groups.set(gid, list);
    };
    for (const loc of itemIndex.values()) {
      const gid = loc.item.meta.duplicateOf?.groupId;
      if (!gid) continue;
      push(gid, loc); // the flagged member
      push(gid, itemIndex.get(gid)); // the representative (carries no flag itself)
    }
    return groups;
  }, [itemIndex]);

  return { itemIndex, dupGroups };
}
