"use client";

import { type ReactNode, useRef } from "react";
import {
  displayInstitution,
  itemDateRange,
  itemDepartment,
  itemInstitution,
  itemRoleTitle,
} from "@/lib/canonical/schema";
import { ui } from "@/lib/i18n/ui";
import { parseYear } from "./shared";
import type { ItemRowProps } from "./types";

/**
 * Source-derived Positions/Education: a dedicated, fillable "Role / title" field (the
 * institution + dates come from ORCID/ROR and show as context + in the preview). An
 * empty field invites the missing role; the revert restores the source role. A legacy
 * whole-line override takes over the row until it's cleared.
 */
export default function StructuredEntryFields({
  item,
  locale,
  onSetRole,
  onSetDepartment,
  onSetInstitution,
  onSetDateRange,
  linkField,
}: Pick<
  ItemRowProps,
  "item" | "locale" | "onSetDepartment" | "onSetInstitution" | "onSetDateRange"
> & {
  onSetRole: (role: string) => void;
  linkField: ReactNode;
}) {
  const u = ui(locale);
  // The institution-rename control lives inside the "Edit details" disclosure,
  // which testers didn't discover (they saw the institution as fixed context).
  // These refs let the visible institution "context" itself open that disclosure
  // and focus the rename field — making the edit findable where users look for it.
  const instDetailsRef = useRef<HTMLDetailsElement>(null);
  const instInputRef = useRef<HTMLInputElement>(null);
  // Institution name (ROR-localized) shown as read-only context beside the
  // editable role, so "Add your title…" has something to attach to.
  const institution = displayInstitution(item, locale);
  // "Edit details" date controls: the effective range + whether it's ongoing.
  const { startYear: dateStart, endYear: dateEnd } = itemDateRange(item);
  // "Ongoing" (open end) means a START year with no end. An entry with NO dates at
  // all is NOT ongoing, so its empty form shows an editable end field instead of a
  // disabled, pre-checked "ongoing" one — the common case when ADDING dates to a
  // degree that ORCID listed without them.
  const ongoing = dateStart !== undefined && dateEnd === undefined;
  // Whether the entry already has structured dates baked into meta (a current
  // build, or a carried-over override). Legacy items predate this.
  const hasStructuredDates =
    item.meta.startYear !== undefined ||
    item.meta.endYear !== undefined ||
    item.meta.dateRangeOverride !== undefined;
  // Dates are editable — and can be ADDED when the source supplied none — whenever
  // the line is re-derivable from structured meta, i.e. the entry has an effective
  // institution (every ORCID/OpenAlex position & education entry does). ORCID
  // degrees frequently carry no dates; without this they'd dead-end on the re-sync
  // note below with no way to add a range. Only a legacy entry with no structured
  // institution (whose line can't be re-derived) still needs a re-sync first.
  const datesEditable = Boolean(itemInstitution(item)) || hasStructuredDates;
  return (
    <>
      <div className="cv-item-edit-wrap">
        <input
          className="cv-item-edit cv-item-role"
          value={itemRoleTitle(item) ?? ""}
          onChange={(e) => onSetRole(e.target.value)}
          placeholder={u.rolePlaceholder}
          aria-label={u.roleAria}
        />
        {institution ? (
          onSetInstitution && onSetDateRange ? (
            // The institution reads as fixed context, but it IS editable — make
            // that findable: clicking it opens "Edit details" and focuses the
            // rename field (a subtle ✎ signals it). Falls back to plain text
            // when the row has no editor wired.
            <button
              type="button"
              className="cv-item-edit-context cv-item-inst-edit"
              title={u.editInstitutionHint}
              aria-label={`${institution} — ${u.editInstitutionHint}`}
              onClick={() => {
                if (instDetailsRef.current) instDetailsRef.current.open = true;
                instInputRef.current?.focus();
              }}
            >
              · {institution}
              <span className="cv-item-inst-pencil" aria-hidden="true">
                ✎
              </span>
            </button>
          ) : (
            <span className="cv-item-edit-context" title={institution}>
              · {institution}
            </span>
          )
        ) : null}
        {item.meta.roleTitleOverride !== undefined ? (
          <button
            type="button"
            className="icon-btn cv-item-revert"
            onClick={() => onSetRole("")}
            title={u.revertToSourceHint}
            aria-label={u.revertToSource}
          >
            ↺
          </button>
        ) : null}
      </div>
      {onSetInstitution && onSetDateRange ? (
        <details ref={instDetailsRef} className="cv-item-details">
          <summary>{u.editDetails}</summary>
          <div className="cv-item-details-body">
            {onSetDepartment ? (
              <div className="cv-item-edit-wrap">
                <input
                  className="cv-item-edit"
                  value={itemDepartment(item) ?? ""}
                  onChange={(e) => onSetDepartment(e.target.value)}
                  placeholder={u.departmentAria}
                  aria-label={u.departmentAria}
                />
                {item.meta.departmentOverride !== undefined ? (
                  <button
                    type="button"
                    className="icon-btn cv-item-revert"
                    onClick={() => onSetDepartment("")}
                    title={u.revertToSourceHint}
                    aria-label={u.revertToSource}
                  >
                    ↺
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className="cv-item-edit-wrap">
              <input
                ref={instInputRef}
                className="cv-item-edit"
                value={itemInstitution(item) ?? ""}
                onChange={(e) => onSetInstitution(e.target.value)}
                placeholder={u.institutionAria}
                aria-label={u.institutionAria}
              />
              {item.meta.institutionOverride !== undefined ? (
                <button
                  type="button"
                  className="icon-btn cv-item-revert"
                  onClick={() => onSetInstitution("")}
                  title={u.revertToSourceHint}
                  aria-label={u.revertToSource}
                >
                  ↺
                </button>
              ) : null}
            </div>
            {linkField}
            {datesEditable ? (
              <div className="cv-item-dates">
                <input
                  className="cv-item-year"
                  type="number"
                  inputMode="numeric"
                  value={dateStart ?? ""}
                  onChange={(e) =>
                    onSetDateRange({
                      startYear: parseYear(e.target.value),
                      endYear: ongoing ? undefined : dateEnd,
                    })
                  }
                  aria-label={u.startYearAria}
                  placeholder={u.startYearAria}
                />
                <span aria-hidden="true">–</span>
                <input
                  className="cv-item-year"
                  type="number"
                  inputMode="numeric"
                  value={ongoing ? "" : (dateEnd ?? "")}
                  disabled={ongoing}
                  onChange={(e) =>
                    onSetDateRange({
                      startYear: dateStart,
                      endYear: parseYear(e.target.value),
                    })
                  }
                  aria-label={u.endYearAria}
                  placeholder={u.endYearAria}
                />
                <label className="cv-item-ongoing">
                  <input
                    type="checkbox"
                    checked={ongoing}
                    onChange={(e) =>
                      onSetDateRange({
                        startYear: dateStart,
                        endYear: e.target.checked ? undefined : (dateEnd ?? dateStart),
                      })
                    }
                  />
                  {u.ongoingLabel}
                </label>
                {item.meta.dateRangeOverride !== undefined ? (
                  <button
                    type="button"
                    className="icon-btn cv-item-revert"
                    onClick={() => onSetDateRange(null)}
                    title={u.revertToSourceHint}
                    aria-label={u.revertToSource}
                  >
                    ↺
                  </button>
                ) : null}
              </div>
            ) : (
              <p className="cv-item-dates-note">{u.resyncForDates}</p>
            )}
          </div>
        </details>
      ) : null}
    </>
  );
}
