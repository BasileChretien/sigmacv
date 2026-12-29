"use client";

import { forwardRef, useImperativeHandle, useMemo, useState } from "react";
import { Reorder } from "motion/react";
import { isUnfilledNarrativeModule } from "@/lib/ai/sections";
import { filterSectionItems } from "@/lib/canonical/bulkCurate";
import {
  clearViewExclusions,
  isItemShownInView,
  orderedSections,
  reorderSections,
  viewExcludedIds,
} from "@/lib/canonical/curate";
import { similarVisibleForOrcidCandidates } from "@/lib/canonical/duplicates";
import { publicationSortActive, sortPublicationItems } from "@/lib/canonical/publicationSort";
import { type CanonicalCv, isProseSectionType } from "@/lib/canonical/schema";
import type { CvHealthCategory } from "@/lib/cv/health";
import { type Locale, t } from "@/lib/i18n";
import ClaimByDoi from "./ClaimByDoi";
import ImportBib from "./ImportBib";
import AddEntryForms from "./sections-list/AddEntryForms";
import AddSectionRow from "./sections-list/AddSectionRow";
import BulkBar from "./sections-list/BulkBar";
import { useDuplicateGroups } from "./sections-list/duplicateGroups";
import ProseSection from "./sections-list/ProseSection";
import SectionCard from "./sections-list/SectionCard";
import SectionHeader from "./sections-list/SectionHeader";
import SectionItems, { type DragItem } from "./sections-list/SectionItems";
import useBulkSelection from "./sections-list/useBulkSelection";
import useEntryDrafts from "./sections-list/useEntryDrafts";
import useSectionNavigation from "./sections-list/useSectionNavigation";

/** Imperative surface the editor uses to drive cross-region "jump to item". */
export interface SectionsListHandle {
  /** Expand + scroll to the first outstanding item of a CV-health category. */
  resolveHealth: (category: CvHealthCategory) => void;
  /** Expand + scroll to a SPECIFIC item by id — used by the sync banner's
   *  "to review" jump. No-op if the id isn't in the current CV. */
  jumpToItem: (itemId: string) => void;
  /** Expand a prose section and focus its text box — the preview's placeholder
   *  links (`#cv-edit=<sectionId>`) land here. No-op if the id isn't a section. */
  jumpToSection: (sectionId: string) => void;
}

interface SectionsListProps {
  cv: CanonicalCv;
  /** Interface language (independent of the CV's own rendered language). */
  locale: Locale;
  onChange: (next: CanonicalCv) => void;
  /** A DOI-claimed work was added server-side; replace the CV with the saved one. */
  onClaimAdded?: (cv: CanonicalCv) => void;
  /** No-login preview: hide the add-by-DOI panel (it saves server-side, which
   *  requires an account). Also hides the (account-only) AI draft assistant. */
  anonymous?: boolean;
}

const SectionsList = forwardRef<SectionsListHandle, SectionsListProps>(function SectionsList(
  { cv, locale, onChange, onClaimAdded = () => {}, anonymous = false },
  ref,
) {
  const sections = orderedSections(cv);
  const { itemIndex, dupGroups } = useDuplicateGroups(cv);
  const nav = useSectionNavigation(cv, locale, itemIndex);
  const forms = useEntryDrafts(cv, onChange);
  const bulk = useBulkSelection(cv, onChange);

  // Review candidates the user kept hidden (resolved, no longer flagged), and the
  // "you may already have this" matches for pending ORCID-discovered candidates.
  const dismissedReview = useMemo(
    () => new Set(cv.display.dismissedReviewCandidates ?? []),
    [cv.display.dismissedReviewCandidates],
  );
  const orcidSimilar = useMemo(() => similarVisibleForOrcidCandidates(cv), [cv]);

  // Expose the cross-region jumps to the editor (the persistent CV-health panel
  // and the sync banner live outside this component and drive them). Re-created
  // each render so they always close over the current `healthTargets`/index.
  const { resolveHealth, jumpToItem, jumpToSection } = nav;
  useImperativeHandle(ref, () => ({ resolveHealth, jumpToItem, jumpToSection }));

  // Drag-and-drop reorder state (mouse only; the ↑/↓ buttons remain the
  // accessible fallback). Items reorder within their section via native DnD;
  // sections reorder via Motion `Reorder` (the held card tracks the pointer and
  // the rest spring out of the way) — that drag state lives inside Motion.
  const [dragItem, setDragItem] = useState<DragItem | null>(null);

  return (
    <>
      <p className="editor-hint">{t(locale, "editorHints")}</p>

      {/* Where the checklist walk landed. Politely announced, so the jump is
          perceptible without sight; the row itself also takes real focus. */}
      <span className="visually-hidden" role="status" aria-live="polite">
        {nav.walkStatus}
      </span>

      <Reorder.Group
        axis="y"
        as="div"
        className="sections-list"
        values={sections.map((s) => s.id)}
        onReorder={(ids) => onChange(reorderSections(cv, ids))}
      >
        {sections.map((section, si) => {
          // The editor list mirrors the RENDERED order: for Publications/Preprints a
          // non-"custom" `publicationOrder` (e.g. "Newest first") re-sorts here exactly
          // as it does at render, so a freshly-synced work appears where it will
          // actually show — not dumped at the end by its append-order. When the sort is
          // active, `order` no longer decides the sequence, so manual reorder is locked.
          const sortActive = publicationSortActive(section.type, cv.display.publicationOrder);
          const orderedItems = [...section.items].sort((a, b) => a.order - b.order);
          const items = sortActive
            ? sortPublicationItems(orderedItems, cv.display.publicationOrder)
            : orderedItems;
          // Bulk-selection mode for THIS section: filter narrows the rendered
          // list; reorder affordances are disabled (moving within a filtered
          // subset would be ambiguous).
          const bulkActive = bulk.bulkSectionId === section.id;
          const canBulk = !isProseSectionType(section.type) && items.length >= 5;
          const listItems = bulkActive ? filterSectionItems(section, bulk.bulkFilter) : items;
          const isExpanded = nav.expanded.has(section.id);
          // An empty narrative module a funder-CV model added: pulse it so the
          // writer sees which sections still need drafting. Clears once written.
          const needsDraft = isUnfilledNarrativeModule(section);
          return (
            <SectionCard key={section.id} value={section.id}>
              {(controls) => (
                <>
                  {/* The "add a publication by DOI" + "import a .bib file" panels sit
                      directly above the Publications section and move with it when
                      sections reorder. Both append works via the same onClaimAdded path,
                      and both are hidden in the no-login preview (they save server-side). */}
                  {section.type === "publications" && !anonymous ? (
                    <>
                      <ClaimByDoi locale={locale} onAdded={onClaimAdded} />
                      <ImportBib locale={locale} onImported={onClaimAdded} />
                    </>
                  ) : null}
                  <div
                    className={`section-block${isExpanded ? " is-expanded" : " is-collapsed"}${
                      section.visible ? "" : " is-section-hidden"
                    }${needsDraft ? " is-attention" : ""}`}
                  >
                    <SectionHeader
                      cv={cv}
                      section={section}
                      locale={locale}
                      onChange={onChange}
                      items={items}
                      isExpanded={isExpanded}
                      isFirst={si === 0}
                      isLast={si === sections.length - 1}
                      controls={controls}
                      nav={nav}
                    />

                    {isExpanded && isProseSectionType(section.type) ? (
                      <ProseSection
                        cv={cv}
                        section={section}
                        locale={locale}
                        onChange={onChange}
                        anonymous={anonymous}
                        proseRefs={nav.proseRefs}
                      />
                    ) : isExpanded ? (
                      <>
                        {viewExcludedIds(cv.display, section.id).size > 0 ? (
                          <p className="view-selection-note muted">
                            {t(locale, "viewCount")
                              .replace(
                                "{n}",
                                String(
                                  items.filter(
                                    (it) =>
                                      it.included &&
                                      !it.notMine &&
                                      isItemShownInView(cv.display, section.id, it.id),
                                  ).length,
                                ),
                              )
                              .replace(
                                "{m}",
                                String(items.filter((it) => it.included && !it.notMine).length),
                              )}
                            {" · "}
                            <button
                              type="button"
                              className="linklike"
                              onClick={() => onChange(clearViewExclusions(cv, section.id))}
                            >
                              {t(locale, "viewShowAll")}
                            </button>
                          </p>
                        ) : null}
                        {canBulk ? (
                          <BulkBar
                            section={section}
                            locale={locale}
                            bulk={bulk}
                            bulkActive={bulkActive}
                            listItems={listItems}
                          />
                        ) : null}
                        <SectionItems
                          cv={cv}
                          section={section}
                          locale={locale}
                          onChange={onChange}
                          items={items}
                          listItems={listItems}
                          sortActive={sortActive}
                          bulk={bulk}
                          bulkActive={bulkActive}
                          nav={nav}
                          dupGroups={dupGroups}
                          dismissedReview={dismissedReview}
                          orcidSimilar={orcidSimilar}
                          dragItem={dragItem}
                          setDragItem={setDragItem}
                        />
                        <AddEntryForms type={section.type} locale={locale} forms={forms} />
                      </>
                    ) : null}
                  </div>
                </>
              )}
            </SectionCard>
          );
        })}
      </Reorder.Group>

      <AddSectionRow cv={cv} locale={locale} onChange={onChange} onAdded={nav.expand} />
    </>
  );
});

export default SectionsList;
