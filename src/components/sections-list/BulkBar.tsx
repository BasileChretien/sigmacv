"use client";

import {
  notMineEligibleIds,
  setItemsIncluded,
  setItemsInView,
  setItemsNotMine,
} from "@/lib/canonical/bulkCurate";
import type { CvItem, CvSection } from "@/lib/canonical/schema";
import type { Locale } from "@/lib/i18n";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import type { BulkSelection } from "./useBulkSelection";

/** Bulk selection of a section: the button that starts it, then the filters and actions. */
export default function BulkBar({
  section,
  locale,
  bulk,
  bulkActive,
  listItems,
}: {
  section: CvSection;
  locale: Locale;
  bulk: BulkSelection;
  bulkActive: boolean;
  /** The entries that match the filter. */
  listItems: readonly CvItem[];
}) {
  const wu = workspaceUi(locale);
  const {
    bulkSelected,
    setBulkSelected,
    bulkText,
    setBulkText,
    bulkYearFrom,
    setBulkYearFrom,
    bulkYearTo,
    setBulkYearTo,
    bulkFlagged,
    setBulkFlagged,
    enterBulk,
    exitBulk,
    applyToSelection,
  } = bulk;
  const bulkEligibleNotMine = bulkActive ? notMineEligibleIds(section, [...bulkSelected]) : [];
  return (
    <div className="bulk-bar">
      {!bulkActive ? (
        <button type="button" className="btn btn-sm" onClick={() => enterBulk(section.id)}>
          {wu.bulkSelect}
        </button>
      ) : (
        <>
          <div className="bulk-filters">
            <input
              type="search"
              className="bulk-filter-text"
              value={bulkText}
              placeholder={wu.bulkFilterText}
              aria-label={wu.bulkFilterText}
              onChange={(e) => setBulkText(e.target.value)}
            />
            <input
              type="number"
              className="bulk-year"
              value={bulkYearFrom}
              placeholder={wu.bulkYearFrom}
              aria-label={wu.bulkYearFrom}
              onChange={(e) => setBulkYearFrom(e.target.value)}
            />
            <input
              type="number"
              className="bulk-year"
              value={bulkYearTo}
              placeholder={wu.bulkYearTo}
              aria-label={wu.bulkYearTo}
              onChange={(e) => setBulkYearTo(e.target.value)}
            />
            <label className="field-inline">
              <input
                type="checkbox"
                checked={bulkFlagged}
                onChange={(e) => setBulkFlagged(e.target.checked)}
              />
              <span>{wu.bulkFlaggedOnly}</span>
            </label>
          </div>
          <div className="bulk-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setBulkSelected(new Set(listItems.map((i) => i.id)))}
            >
              {wu.bulkSelectAll.replace("{n}", String(listItems.length))}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={bulkSelected.size === 0}
              onClick={() => setBulkSelected(new Set())}
            >
              {wu.bulkClear}
            </button>
            <span className="muted bulk-count">
              {wu.bulkSelected.replace("{n}", String(bulkSelected.size))}
            </span>
            <button
              type="button"
              className="btn btn-sm"
              disabled={bulkSelected.size === 0}
              onClick={() =>
                applyToSelection((doc, ids) => setItemsIncluded(doc, section.id, ids, false))
              }
            >
              {wu.bulkHide}
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={bulkSelected.size === 0}
              onClick={() =>
                applyToSelection((doc, ids) => setItemsIncluded(doc, section.id, ids, true))
              }
            >
              {wu.bulkShow}
            </button>
            {bulkEligibleNotMine.length > 0 ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  applyToSelection((doc) =>
                    setItemsNotMine(doc, section.id, bulkEligibleNotMine, true, {
                      now: new Date().toISOString(),
                    }),
                  )
                }
              >
                {wu.bulkNotMine}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-sm"
              disabled={bulkSelected.size === 0}
              onClick={() =>
                applyToSelection((doc, ids) => setItemsInView(doc, section.id, ids, false))
              }
            >
              {wu.bulkExcludeView}
            </button>
            <button type="button" className="btn btn-sm bulk-done" onClick={exitBulk}>
              {wu.bulkDone}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
