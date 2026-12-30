"use client";

import {
  clearDuplicateFlag,
  confirmMisattribution,
  dismissDuplicateGroup,
  dismissReviewCandidate,
  isItemShownInView,
  moveItem,
  moveItemTo,
  removeItem,
  setCreditRoles,
  setItemDateRange,
  setItemDepartment,
  setItemEntryUrl,
  setItemFeatured,
  setItemIncluded,
  setItemInstitution,
  setItemInView,
  setItemNotMine,
  setItemReviewed,
  setItemRoleTitle,
  setItemTextOverride,
  setItemVenue,
  setItemYear,
  setSupervisionDetails,
  updateItemText,
} from "@/lib/canonical/curate";
import type { CanonicalCv, CvItem, CvSection } from "@/lib/canonical/schema";
import { type Locale, t } from "@/lib/i18n";
import { fill } from "@/lib/i18n/fill";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import { oepSnapshotDate } from "@/lib/oep/snapshot";
import ItemRow from "../ItemRow";
import type { Located } from "./duplicateGroups";
import type { BulkSelection } from "./useBulkSelection";
import type { SectionNavigation } from "./useSectionNavigation";

/** The entry being dragged. */
export type DragItem = { sectionId: string; itemId: string };

/** The entries of an open section, each with its edits. */
export default function SectionItems({
  cv,
  section,
  locale,
  onChange,
  items,
  listItems,
  sortActive,
  bulk,
  bulkActive,
  nav,
  dupGroups,
  dismissedReview,
  orcidSimilar,
  dragItem,
  setDragItem,
}: {
  cv: CanonicalCv;
  section: CvSection;
  locale: Locale;
  onChange: (next: CanonicalCv) => void;
  items: readonly CvItem[];
  /** The entries that match the bulk filter; all of them when it is off. */
  listItems: readonly CvItem[];
  /** An automatic sort decides the order: no manual reorder. */
  sortActive: boolean;
  bulk: BulkSelection;
  bulkActive: boolean;
  nav: SectionNavigation;
  dupGroups: ReadonlyMap<string, Located[]>;
  dismissedReview: ReadonlySet<string>;
  orcidSimilar: ReadonlyMap<string, string>;
  dragItem: DragItem | null;
  setDragItem: (item: DragItem | null) => void;
}) {
  const wu = workspaceUi(locale);
  const { bulkSelected, setBulkSelected } = bulk;
  const { reviewDupId, setReviewDupId, advanceAfter, dupRowRefs, focusItem } = nav;
  const sortLabelKey =
    cv.display.publicationOrder === "year-asc"
      ? "sortYearAsc"
      : cv.display.publicationOrder === "citations"
        ? "sortCitations"
        : "sortYearDesc";
  if (items.length === 0) {
    return <p className="muted empty-note">{t(locale, "noItems")}</p>;
  }
  if (bulkActive && listItems.length === 0) {
    return <p className="muted empty-note">{wu.bulkNoMatches}</p>;
  }
  return (
    <>
      {sortActive ? (
        <p className="muted sort-locked-hint">
          {t(locale, "sortLockedHint").replace("{sort}", t(locale, sortLabelKey))}
        </p>
      ) : null}
      {/* Open Editors Plus is a yearly dataset, not a live
          source: say when it was collected, so a role that
          is missing or has ended reads as a matter of date. */}
      {items.some((it) => it.source === "oep") ? (
        <p className="muted source-snapshot-note">
          {fill(t(locale, "oepSnapshotNote"), {
            date: oepSnapshotDate(locale),
          })}
        </p>
      ) : null}
      <ul className="cv-item-list">
        {listItems.map((item, ii) => (
          <ItemRow
            key={item.id}
            item={item}
            locale={locale}
            sectionType={section.type}
            isFirst={bulkActive || ii === 0}
            isLast={bulkActive || ii === listItems.length - 1}
            selectable={bulkActive}
            selected={bulkSelected.has(item.id)}
            onSelectedChange={(sel) =>
              setBulkSelected((prev) => {
                const next = new Set(prev);
                if (sel) next.add(item.id);
                else next.delete(item.id);
                return next;
              })
            }
            onToggleIncluded={() =>
              onChange(setItemIncluded(cv, section.id, item.id, !item.included))
            }
            onToggleNotMine={() =>
              onChange(
                setItemNotMine(cv, section.id, item.id, !item.notMine, {
                  now: new Date().toISOString(),
                }),
              )
            }
            onToggleFeatured={() =>
              onChange(setItemFeatured(cv, section.id, item.id, !item.featured))
            }
            shownInView={isItemShownInView(cv.display, section.id, item.id)}
            onToggleInView={() =>
              onChange(
                setItemInView(
                  cv,
                  section.id,
                  item.id,
                  !isItemShownInView(cv.display, section.id, item.id),
                ),
              )
            }
            onSetNotMineReason={(reason) =>
              onChange(
                setItemNotMine(cv, section.id, item.id, true, {
                  reason,
                  now: new Date().toISOString(),
                }),
              )
            }
            duplicateGroup={
              item.meta.duplicateOf
                ? dupGroups.get(item.meta.duplicateOf.groupId)?.map((m) => ({
                    item: m.item,
                    sectionTitle: m.sectionTitle,
                  }))
                : undefined
            }
            dupOpen={reviewDupId === item.id}
            onDupToggle={() => setReviewDupId((cur) => (cur === item.id ? null : item.id))}
            rowRef={(el) => {
              const m = dupRowRefs.current;
              if (el) m.set(item.id, el);
              else m.delete(item.id);
            }}
            reviewDismissed={dismissedReview.has(item.id)}
            similarTitle={orcidSimilar.get(item.id)}
            onDismissReview={() => onChange(dismissReviewCandidate(cv, section.id, item.id))}
            onConfirmMine={() => onChange(confirmMisattribution(cv, section.id, item.id))}
            onToggleReviewed={() =>
              onChange(setItemReviewed(cv, section.id, item.id, !item.reviewedAt))
            }
            flash={focusItem?.id === item.id}
            onKeepOnly={(keepId) => {
              const members = item.meta.duplicateOf
                ? (dupGroups.get(item.meta.duplicateOf.groupId) ?? [])
                : [];
              // Hide every OTHER member; clear the kept member's
              // badge so it resolves immediately. No dismissal:
              // the detector ignores the now-hidden members, so
              // the cluster won't re-form.
              let next = cv;
              for (const m of members) {
                if (m.item.id !== keepId) {
                  next = setItemIncluded(next, m.sectionId, m.item.id, false);
                }
              }
              const keep = members.find((m) => m.item.id === keepId);
              if (keep) {
                next = clearDuplicateFlag(next, keep.sectionId, keep.item.id);
              }
              onChange(next);
              advanceAfter(next, item.id);
            }}
            onKeepAll={() => {
              const members = item.meta.duplicateOf
                ? (dupGroups.get(item.meta.duplicateOf.groupId) ?? [])
                : [];
              const next = dismissDuplicateGroup(
                cv,
                members.map((m) => m.item.id),
              );
              onChange(next);
              advanceAfter(next, item.id);
            }}
            reorderLocked={sortActive}
            onMoveUp={() => onChange(moveItem(cv, section.id, item.id, "up"))}
            onMoveDown={() => onChange(moveItem(cv, section.id, item.id, "down"))}
            onDragStart={
              bulkActive || sortActive
                ? undefined
                : () => setDragItem({ sectionId: section.id, itemId: item.id })
            }
            onDropOver={
              bulkActive || sortActive
                ? undefined
                : () => {
                    if (dragItem && dragItem.sectionId === section.id) {
                      onChange(moveItemTo(cv, section.id, dragItem.itemId, ii));
                    }
                    setDragItem(null);
                  }
            }
            onUpdateText={(text) => onChange(updateItemText(cv, section.id, item.id, text))}
            onSetTextOverride={(text) =>
              onChange(setItemTextOverride(cv, section.id, item.id, text))
            }
            onSetRole={(role) => onChange(setItemRoleTitle(cv, section.id, item.id, role))}
            onSetDepartment={(name) => onChange(setItemDepartment(cv, section.id, item.id, name))}
            onSetInstitution={(name) => onChange(setItemInstitution(cv, section.id, item.id, name))}
            onSetEntryUrl={(url) => onChange(setItemEntryUrl(cv, section.id, item.id, url))}
            onSetDateRange={(range) => onChange(setItemDateRange(cv, section.id, item.id, range))}
            onSetYear={(y) => onChange(setItemYear(cv, section.id, item.id, y))}
            onSetVenue={(v) => onChange(setItemVenue(cv, section.id, item.id, v))}
            onSetCreditRoles={(roles) => onChange(setCreditRoles(cv, section.id, item.id, roles))}
            onSetSupervision={(patch) =>
              onChange(setSupervisionDetails(cv, section.id, item.id, patch))
            }
            superviseeNamesHidden={cv.display.hideSuperviseeNames === true}
            onRemove={() => onChange(removeItem(cv, section.id, item.id))}
          />
        ))}
      </ul>
    </>
  );
}
