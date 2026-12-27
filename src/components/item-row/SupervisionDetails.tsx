"use client";

import { useRef, useState } from "react";
import type { SupervisionPatch } from "@/lib/canonical/curate";
import {
  type CvItem,
  DEGREE_LEVELS,
  type DegreeLevel,
  SUPERVISION_ROLES,
  SUPERVISION_STATUSES,
  type SupervisionRole,
  type SupervisionStatus,
} from "@/lib/canonical/schema";
import { type Locale, t } from "@/lib/i18n";
import { editorUi } from "@/lib/i18n/editorUi";
import {
  degreeLabel,
  renderStrings,
  supervisionRoleLabel,
  supervisionStatusLabel,
} from "@/lib/i18n/render";
import { ui } from "@/lib/i18n/ui";
import { localePrivacyPath } from "@/lib/seo";
import { parseYear } from "./shared";

/**
 * "Supervision details" — the structured form on a MANUAL supervision row. The
 * free-text line stays the fallback; once a supervisee / degree level / role /
 * thesis title is entered, every render shows the two-line record instead. Each
 * change goes through the pure `setSupervisionDetails` curate op (blank clears).
 * The supervisee's name is THIRD-PARTY personal data, hence the reminder beside
 * it; `display.hideSuperviseeNames` (Design tab, passed down as `namesHidden`)
 * swaps it for a degree noun on the public page + exports while this field keeps
 * it — and, being already on, makes the one-time hint below moot.
 */
export default function SupervisionDetails({
  item,
  locale,
  namesHidden,
  onSet,
}: {
  item: CvItem;
  locale: Locale;
  namesHidden: boolean;
  onSet: (patch: SupervisionPatch) => void;
}) {
  const eu = editorUi(locale);
  const rs = renderStrings(locale);
  const m = item.meta;
  // One-time third-party confirmation: shown the FIRST time a name is typed into
  // the empty supervisee field (never for edits to a name already on the record,
  // and never when the owner already hides names on the public page — the hint
  // would point them to a toggle they have switched on), dismissable inline, and
  // never re-shown for this row. A hint, not a modal — the always-on privacy
  // reminder below the field stays regardless.
  const [nameHint, setNameHint] = useState(false);
  const nameHintFired = useRef(false);
  const onNameTyped = (next: string) => {
    if (namesHidden) return;
    if (nameHintFired.current || (m.superviseeName ?? "").trim() || !next.trim()) return;
    nameHintFired.current = true;
    setNameHint(true);
  };
  const text = (
    key:
      | "superviseeName"
      | "thesisTitle"
      | "thesisDoi"
      | "thesisUrl"
      | "currentPosition"
      | "institution",
    label: string,
    maxLength: number,
    onTyped?: (next: string) => void,
  ) => (
    <div className="cv-item-edit-wrap">
      <input
        className="cv-item-edit"
        maxLength={maxLength}
        value={m[key] ?? ""}
        onChange={(e) => {
          onTyped?.(e.target.value);
          onSet({ [key]: e.target.value });
        }}
        placeholder={label}
        aria-label={label}
      />
    </div>
  );
  return (
    <details className="cv-item-details cv-supervision-details">
      <summary>{eu.supervisionDetails}</summary>
      <div className="cv-item-details-body">
        {text("superviseeName", eu.superviseeNameLabel, 120, onNameTyped)}
        {nameHint ? (
          <p role="status" className="field-note cv-supervision-name-hint">
            {eu.superviseeNameFirstHint}{" "}
            <a href={localePrivacyPath(locale)} target="_blank" rel="noopener noreferrer">
              {t(locale, "privacy")}
            </a>
            <button type="button" className="link-btn" onClick={() => setNameHint(false)}>
              {eu.coachGotIt}
            </button>
          </p>
        ) : null}
        <p className="muted field-note cv-supervision-privacy">{eu.superviseeNamePrivacyNote}</p>
        <div className="cv-item-selects">
          <select
            aria-label={eu.degreeLevelLabel}
            value={m.degreeLevel ?? ""}
            onChange={(e) => onSet({ degreeLevel: e.target.value as DegreeLevel | "" })}
          >
            <option value="">
              {eu.degreeLevelLabel}: {eu.notSpecified}
            </option>
            {DEGREE_LEVELS.map((l) => (
              <option key={l} value={l}>
                {degreeLabel(rs, l)}
              </option>
            ))}
          </select>
          <select
            aria-label={eu.supervisionRoleLabel}
            value={m.supervisionRole ?? ""}
            onChange={(e) => onSet({ supervisionRole: e.target.value as SupervisionRole | "" })}
          >
            <option value="">
              {eu.supervisionRoleLabel}: {eu.notSpecified}
            </option>
            {SUPERVISION_ROLES.map((r) => (
              <option key={r} value={r}>
                {supervisionRoleLabel(rs, r)}
              </option>
            ))}
          </select>
          <select
            aria-label={eu.supervisionStatusLabel}
            value={m.status ?? ""}
            onChange={(e) => onSet({ status: e.target.value as SupervisionStatus | "" })}
          >
            <option value="">
              {eu.supervisionStatusLabel}: {eu.notSpecified}
            </option>
            {SUPERVISION_STATUSES.map((s) => (
              <option key={s} value={s}>
                {supervisionStatusLabel(rs, s)}
              </option>
            ))}
          </select>
        </div>
        <div className="cv-item-dates">
          <input
            className="cv-item-year"
            type="number"
            inputMode="numeric"
            value={m.startYear ?? ""}
            onChange={(e) => onSet({ startYear: parseYear(e.target.value) })}
            aria-label={ui(locale).startYearAria}
            placeholder={ui(locale).startYearAria}
          />
          <span aria-hidden="true">–</span>
          <input
            className="cv-item-year"
            type="number"
            inputMode="numeric"
            value={m.endYear ?? ""}
            onChange={(e) => onSet({ endYear: parseYear(e.target.value) })}
            aria-label={ui(locale).endYearAria}
            placeholder={ui(locale).endYearAria}
          />
        </div>
        {text("thesisTitle", eu.thesisTitleLabel, 300)}
        {text("thesisDoi", eu.thesisDoiLabel, 1000)}
        {text("thesisUrl", eu.thesisUrlLabel, 2048)}
        {text("currentPosition", eu.currentPositionLabel, 160)}
        {text("institution", eu.supervisionInstitutionLabel, 500)}
      </div>
    </details>
  );
}
