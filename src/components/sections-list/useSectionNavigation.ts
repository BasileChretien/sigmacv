"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { type CanonicalCv, isProseSectionType } from "@/lib/canonical/schema";
import { type CvHealthCategory, healthTargets, nextHealthTarget } from "@/lib/cv/health";
import type { Locale } from "@/lib/i18n";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import { stripInlineMarkup } from "@/lib/text/markup";
import { type Located, orderedPendingDups } from "./duplicateGroups";

/** True when the user has asked the OS to minimise motion (smooth-scroll → instant). */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** What is open, focused and being reviewed in the sections list, and the jumps to a
 *  section or an entry. */
export default function useSectionNavigation(
  cv: CanonicalCv,
  locale: Locale,
  itemIndex: ReadonlyMap<string, Located>,
) {
  const wu = workspaceUi(locale);

  // ── Duplicate REVIEW flow ──────────────────────────────────────────────────
  // The id of the duplicate currently being reviewed (its compare panel is open).
  // Lifted here so the section banner can jump to a duplicate and so resolving one
  // can auto-advance to the next. `null` = nothing focused.
  const [reviewDupId, setReviewDupId] = useState<string | null>(null);
  // Live refs to each duplicate row's <li>, for scroll-into-view on focus.
  const dupRowRefs = useRef(new Map<string, HTMLLIElement>());
  // The prose text boxes by section id: the "Insert evidence" picker inserts at
  // the caret, and a CV-health jump to a prose section focuses its box.
  const proseRefs = useRef(new Map<string, HTMLTextAreaElement>());

  // Scroll the focused duplicate into view (section auto-expanded first, so its
  // row is mounted by the time this effect runs).
  useEffect(() => {
    if (!reviewDupId) return;
    dupRowRefs.current.get(reviewDupId)?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "center",
    });
  }, [reviewDupId]);

  // ── CV-health checklist jump ────────────────────────────────────────────────
  // When the user clicks a "Needs your attention" row, scroll its first item
  // into view and briefly flash it. The `n` nonce makes a repeat click on the
  // same row re-run the effect; the flash auto-clears after a moment.
  const [focusItem, setFocusItem] = useState<{ id: string; n: number } | null>(null);
  useEffect(() => {
    if (!focusItem) return;
    // A prose section's health target is the section itself → its text box.
    const el = dupRowRefs.current.get(focusItem.id) ?? proseRefs.current.get(focusItem.id);
    // Focus BEFORE scrolling, with preventScroll so the browser's own jump does
    // not fight the smooth scroll below. Moving real focus is what makes the
    // walk perceptible to a screen reader and reachable from the keyboard.
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "center",
    });
    const handle = setTimeout(() => setFocusItem(null), 1600);
    return () => clearTimeout(handle);
  }, [focusItem]);

  // After resolving the current duplicate, focus the NEXT pending one (document
  // order, wrapping), expanding its section; clear focus when none remain.
  const advanceAfter = (next: CanonicalCv, resolvedId: string) => {
    const curPos = orderedPendingDups(cv).find((d) => d.id === resolvedId)?.pos ?? -1;
    const remaining = orderedPendingDups(next);
    const target = remaining.find((d) => d.pos > curPos) ?? remaining[0] ?? null;
    if (target) {
      setExpanded((prev) => new Set(prev).add(target.sectionId));
      setReviewDupId(target.id);
    } else {
      setReviewDupId(null);
    }
  };

  const targets = useMemo(() => healthTargets(cv), [cv]);
  /** Last row jumped to per category, so activating a checklist row again
   *  advances instead of pinning the first. */
  const lastJumped = useRef<Partial<Record<CvHealthCategory, string>>>({});
  /** Politely-announced position of the current checklist jump ("2 of 3: …"). */
  const [walkStatus, setWalkStatus] = useState("");

  // Sections are COLLAPSED by default (compact list that's easy to scan +
  // reorder); the chevron expands one. Only ids in this set are expanded.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // A VISIBLE prose section is the writing surface, so the first time one shows
  // up (a funder layout adding its narrative sections, filled with a starter draft
  // or not) it is auto-EXPANDED with its text box open and ready — a collapsed
  // prose card is only a title and a chevron, and a pre-filled section looked
  // uneditable to a user who never noticed the chevron. We remember which ids
  // we've already opened so re-collapsing one is respected and never fought.
  const autoExpandedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const fresh = cv.sections
      .filter((s) => s.visible && isProseSectionType(s.type))
      .map((s) => s.id)
      .filter((id) => !autoExpandedRef.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => autoExpandedRef.current.add(id));
    setExpanded((prev) => {
      const next = new Set(prev);
      fresh.forEach((id) => next.add(id));
      return next;
    });
  }, [cv.sections]);

  /** Jump to the next outstanding item of a health category: expand its section
   *  and scroll it into view (duplicates also open their compare panel).
   *
   *  CYCLES. Activating the same checklist row again advances to the next
   *  outstanding item and wraps at the end, so a set can be read through rather
   *  than only counted — including the included-but-flagged works, which no
   *  other walk in the editor reaches. */
  const resolveHealth = (category: CvHealthCategory) => {
    const list = targets[category];
    const target = nextHealthTarget(list, lastJumped.current[category]);
    if (!target) return;
    lastJumped.current[category] = target.itemId;
    // Announce WHERE the walk landed. A sighted user sees the row flash; without
    // this a screen-reader user got nothing at all, while the hidden cursor
    // advanced under them on every activation — strictly worse than the
    // jump-to-first it replaced.
    const at = list.findIndex((t) => t.itemId === target.itemId) + 1;
    const title =
      itemIndex.get(target.itemId)?.item.csl?.title ??
      itemIndex.get(target.itemId)?.item.displayText ??
      // A prose target (evidence / narrative categories) names its section.
      cv.sections.find((s) => s.id === target.sectionId)?.title ??
      "";
    setWalkStatus(
      wu.hpWalkPosition
        .replace("{n}", String(at))
        .replace("{total}", String(list.length))
        .replace("{title}", stripInlineMarkup(String(title)).slice(0, 120)),
    );
    setExpanded((prev) => new Set(prev).add(target.sectionId));
    if (category === "duplicates") {
      setReviewDupId(target.itemId);
    } else {
      setFocusItem((prev) => ({ id: target.itemId, n: (prev?.n ?? 0) + 1 }));
    }
  };

  /** Expand a prose section and focus its text box (the preview's placeholder
   *  links land here: `#cv-edit=<sectionId>`). No-op for an unknown id. */
  const jumpToSection = (sectionId: string) => {
    if (!cv.sections.some((s) => s.id === sectionId)) return;
    setExpanded((prev) => new Set(prev).add(sectionId));
    setFocusItem((prev) => ({ id: sectionId, n: (prev?.n ?? 0) + 1 }));
  };

  /** Expand the section holding `itemId` and scroll+flash that row (the sync
   *  banner's "to review" jump targets a specific item, not a health category). */
  const jumpToItem = (itemId: string) => {
    const sectionId = itemIndex.get(itemId)?.sectionId;
    if (!sectionId) return;
    setExpanded((prev) => new Set(prev).add(sectionId));
    setFocusItem((prev) => ({ id: itemId, n: (prev?.n ?? 0) + 1 }));
  };

  return {
    expanded,
    /** Open a section (it stays open if it was). */
    expand: (id: string) => setExpanded((prev) => new Set(prev).add(id)),
    toggleExpanded,
    reviewDupId,
    setReviewDupId,
    advanceAfter,
    dupRowRefs,
    proseRefs,
    focusItem,
    walkStatus,
    resolveHealth,
    jumpToItem,
    jumpToSection,
  };
}

export type SectionNavigation = ReturnType<typeof useSectionNavigation>;
