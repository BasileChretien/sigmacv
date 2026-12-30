"use client";

import { addSection } from "@/lib/canonical/curate";
import { type CanonicalCv, type CvSectionType, SECTION_TYPES } from "@/lib/canonical/schema";
import { type Locale, sectionTitle, t } from "@/lib/i18n";

/**
 * Section types offered in the "Add a section" menu — EVERY type, so any
 * section the user removed can be re-added. Source-driven types (publications,
 * preprints, peer-review) re-add as an empty section that the next re-sync
 * repopulates from the open record.
 */
const ADDABLE_SECTIONS: readonly CvSectionType[] = SECTION_TYPES;

/** The "Add a section" buttons. */
export default function AddSectionRow({
  cv,
  locale,
  onChange,
  onAdded,
}: {
  cv: CanonicalCv;
  locale: Locale;
  onChange: (next: CanonicalCv) => void;
  /** A section was added: its id. */
  onAdded: (id: string) => void;
}) {
  const hasSection = (type: string): boolean => cv.sections.some((s) => s.type === type);

  // Which section types the "Add a section" menu offers. A type is addable when
  // it isn't already present — EXCEPT `statement`, a free-titled prose block the
  // user can add as many times as they like (so it's always offered).
  const isAddable = (type: CvSectionType): boolean => type === "statement" || !hasSection(type);
  if (!ADDABLE_SECTIONS.some(isAddable)) return null;
  return (
    <div className="add-section-row">
      <span className="muted add-section-label">{t(locale, "addSection")}:</span>
      {ADDABLE_SECTIONS.filter(isAddable).map((tp) => (
        <button
          key={tp}
          type="button"
          className="btn btn-sm"
          // `statement` is the recurring, user-titled free-text section — the way
          // to add "something the presets don't cover". Its section title IS
          // "Custom section" (SECTION_TITLES), so the button reads that too; the
          // hint spells out what it's for.
          title={tp === "statement" ? t(locale, "addCustomSectionHint") : undefined}
          onClick={() => {
            const next = addSection(cv, tp);
            onChange(next);
            // Expand the just-added section so it's visible and ready to rename +
            // fill. A single-instance type's id equals its type; a recurring
            // `statement` gets a generated id — read it off the appended section.
            const id = tp === "statement" ? next.sections[next.sections.length - 1]?.id : tp;
            if (id) onAdded(id);
          }}
        >
          + {sectionTitle(locale, tp)}
        </button>
      ))}
    </div>
  );
}
