"use client";

import type { DragControls } from "motion/react";
import {
  moveSection,
  removeSection,
  renameSection,
  setSectionPageBreak,
  setSectionVisible,
} from "@/lib/canonical/curate";
import {
  type CanonicalCv,
  type CvItem,
  type CvSection,
  isHidden,
  isProseSectionType,
} from "@/lib/canonical/schema";
import { type Locale, t } from "@/lib/i18n";
import { dupStrings } from "@/lib/i18n/duplicates";
import { ui } from "@/lib/i18n/ui";
import { orderedPendingDups } from "./duplicateGroups";
import type { SectionNavigation } from "./useSectionNavigation";

/** The bar of a section: drag handle, open/close, title, counts, show, page break, move, remove. */
export default function SectionHeader({
  cv,
  section,
  locale,
  onChange,
  items,
  isExpanded,
  isFirst,
  isLast,
  controls,
  nav,
}: {
  cv: CanonicalCv;
  section: CvSection;
  locale: Locale;
  onChange: (next: CanonicalCv) => void;
  items: readonly CvItem[];
  isExpanded: boolean;
  isFirst: boolean;
  isLast: boolean;
  controls: DragControls;
  nav: SectionNavigation;
}) {
  const u = ui(locale);
  const ds = dupStrings(locale);
  const shownCount = items.filter((i) => !isHidden(i)).length;
  // Pending (visible, unresolved) duplicate hints in this section.
  const dupCount = items.filter((i) => i.meta.reviewFlag === "duplicate" && !isHidden(i)).length;
  return (
    <div className="section-head">
      <span
        className="drag-handle"
        onPointerDown={(e) => controls.start(e)}
        title={u.dragSection}
        aria-hidden="true"
      >
        ⠿
      </span>
      <button
        type="button"
        className="section-toggle"
        onClick={() => nav.toggleExpanded(section.id)}
        aria-expanded={isExpanded}
        aria-label={t(locale, isExpanded ? "collapseSection" : "expandSection")}
        title={t(locale, isExpanded ? "collapseSection" : "expandSection")}
      >
        {isExpanded ? "▾" : "▸"}
      </button>
      <input
        className="section-title"
        value={section.title}
        onChange={(e) => onChange(renameSection(cv, section.id, e.target.value))}
        aria-label={u.sectionTitleAria}
      />
      {isProseSectionType(section.type) ? null : (
        <span className="section-count muted">
          {shownCount}/{items.length} {u.shownSuffix}
        </span>
      )}
      {dupCount > 0 ? (
        <button
          type="button"
          className="section-dup-flag"
          title={ds.summary.replace("{n}", String(dupCount))}
          aria-label={ds.summary.replace("{n}", String(dupCount))}
          onClick={() => {
            // Open the section and jump straight to its first
            // pending duplicate (panel open + scrolled into view).
            nav.expand(section.id);
            const first = orderedPendingDups(cv).find((d) => d.sectionId === section.id);
            if (first) nav.setReviewDupId(first.id);
          }}
        >
          ⚠ {dupCount}
        </button>
      ) : null}
      <label className="field-inline">
        <input
          type="checkbox"
          checked={section.visible}
          onChange={(e) => onChange(setSectionVisible(cv, section.id, e.target.checked))}
        />
        <span>{t(locale, "show")}</span>
      </label>
      <label className="field-inline" title={t(locale, "pageBreakBeforeTitle")}>
        <input
          type="checkbox"
          checked={(cv.display.pageBreakBefore ?? []).includes(section.id)}
          onChange={(e) => onChange(setSectionPageBreak(cv, section.id, e.target.checked))}
        />
        <span>{t(locale, "pageBreakBefore")}</span>
      </label>
      <button
        type="button"
        className="icon-btn"
        onClick={() => onChange(moveSection(cv, section.id, "up"))}
        disabled={isFirst}
        aria-label={u.moveSectionUp}
      >
        ↑
      </button>
      <button
        type="button"
        className="icon-btn"
        onClick={() => onChange(moveSection(cv, section.id, "down"))}
        disabled={isLast}
        aria-label={u.moveSectionDown}
      >
        ↓
      </button>
      <button
        type="button"
        className="icon-btn danger"
        onClick={() => onChange(removeSection(cv, section.id))}
        aria-label={t(locale, "removeSection")}
        title={t(locale, "removeSectionTitle")}
      >
        ×
      </button>
    </div>
  );
}
