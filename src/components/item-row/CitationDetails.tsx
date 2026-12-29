"use client";

import { CREDIT_ROLES } from "@/lib/canonical/credit";
import { itemEffectiveYear, itemVenue } from "@/lib/canonical/schema";
import { editorUi } from "@/lib/i18n/editorUi";
import { renderStrings } from "@/lib/i18n/render";
import { ui } from "@/lib/i18n/ui";
import { parseYear } from "./shared";
import type { ItemRowProps } from "./types";

/**
 * Correct a citation's bibliographic basics — publication year and journal/venue (e.g. a
 * common abbreviation). Patched into the CSL before citeproc (render/cslOverride.ts), so
 * the fix shows identically in every export. Each field reverts to the source when cleared.
 */
export default function CitationDetails({
  item,
  locale,
  onSetYear,
  onSetVenue,
  onSetCreditRoles,
}: Pick<ItemRowProps, "item" | "locale" | "onSetCreditRoles"> & {
  onSetYear: (year: number | null) => void;
  onSetVenue: (venue: string) => void;
}) {
  const u = ui(locale);
  return (
    <details className="cv-item-details">
      <summary>{u.editDetails}</summary>
      <div className="cv-item-details-body">
        <div className="cv-item-edit-wrap">
          <input
            className="cv-item-year"
            type="number"
            inputMode="numeric"
            min={1}
            max={3000}
            value={itemEffectiveYear(item) ?? ""}
            onChange={(e) => onSetYear(parseYear(e.target.value) ?? null)}
            aria-label={u.publicationYearAria}
            placeholder={u.publicationYearAria}
          />
          {item.meta.yearOverride !== undefined ? (
            <button
              type="button"
              className="icon-btn cv-item-revert"
              onClick={() => onSetYear(null)}
              title={u.revertToSourceHint}
              aria-label={u.revertToSource}
            >
              ↺
            </button>
          ) : null}
        </div>
        <div className="cv-item-edit-wrap">
          <input
            className="cv-item-edit"
            maxLength={500}
            value={itemVenue(item) ?? ""}
            onChange={(e) => onSetVenue(e.target.value)}
            aria-label={u.venueAria}
            placeholder={u.venueAria}
          />
          {item.meta.venueOverride !== undefined ? (
            <button
              type="button"
              className="icon-btn cv-item-revert"
              onClick={() => onSetVenue("")}
              title={u.revertToSourceHint}
              aria-label={u.revertToSource}
            >
              ↺
            </button>
          ) : null}
        </div>
        {onSetCreditRoles ? (
          // CRediT contribution roles: a compact multi-select of the 14
          // taxonomy roles. Roles read from the publisher's deposit
          // (Crossref) pre-fill the picker; any change becomes a SELF
          // declaration (labelled as such wherever the roles render).
          <fieldset className="cv-credit-picker">
            <legend>{editorUi(locale).creditRolesHeading}</legend>
            <p className="muted cv-credit-hint">{editorUi(locale).creditRolesHint}</p>
            <div className="cv-credit-options">
              {CREDIT_ROLES.map((role) => {
                const selected = item.meta.creditRoles ?? [];
                const on = selected.includes(role);
                return (
                  <label key={role} className="cv-credit-option">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={(e) =>
                        onSetCreditRoles(
                          e.target.checked
                            ? [...selected, role]
                            : selected.filter((r) => r !== role),
                        )
                      }
                    />
                    <span>{renderStrings(locale).creditRoles[role]}</span>
                  </label>
                );
              })}
            </div>
            {item.meta.creditRoles?.length ? (
              <div className="cv-credit-foot">
                <span className="muted">
                  {item.meta.creditRolesSource === "self"
                    ? editorUi(locale).creditRolesSelfDeclared
                    : editorUi(locale).creditRolesFromCrossref}
                </span>
                <button type="button" className="link-btn" onClick={() => onSetCreditRoles([])}>
                  {editorUi(locale).creditRolesClear}
                </button>
              </div>
            ) : null}
          </fieldset>
        ) : null}
      </div>
    </details>
  );
}
