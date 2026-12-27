"use client";

import type { CvSectionType } from "@/lib/canonical/schema";
import { type Locale, t } from "@/lib/i18n";
import { editorUi } from "@/lib/i18n/editorUi";
import { ui } from "@/lib/i18n/ui";
import type { EntryDrafts } from "./useEntryDrafts";

// Sections where a free-text "Add an entry" makes sense. Without this, a
// source-less section the user adds from the menu (talks/teaching/supervision/
// skills) would render with NO input at all — silently un-fillable.
const MANUAL_SECTIONS = new Set([
  "positions",
  "education",
  "awards",
  "service",
  "datasets",
  "software",
  "editorial",
  "grants",
  "talks",
  "teaching",
  "supervision",
  "skills",
  "other",
]);

// Citation-type sections where a STRUCTURED entry (title/authors/venue/…) is
// useful — it renders through citeproc with the chosen style, like an import.
const STRUCTURED_SECTIONS = new Set(["publications", "preprints", "conference", "other"]);

const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

type FormProps = { type: CvSectionType; locale: Locale; forms: EntryDrafts };

/** One line of free text. */
function TextEntryForm({ type, locale, forms }: FormProps) {
  const u = ui(locale);
  const { drafts, setDrafts, addEntry } = forms;
  return (
    <div className="add-entry-row">
      <input
        type="text"
        value={drafts[type] ?? ""}
        placeholder={type === "grants" ? u.grantsPlaceholder : t(locale, "addEntryPlaceholder")}
        onChange={(e) => setDrafts((d) => ({ ...d, [type]: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addEntry(type);
          }
        }}
        aria-label={u.addEntryAria}
      />
      <button
        type="button"
        className="btn"
        onClick={() => addEntry(type)}
        disabled={!(drafts[type] ?? "").trim()}
      >
        {t(locale, "add")}
      </button>
    </div>
  );
}

/** A citation-style entry: title, authors, venue, year, DOI. */
function StructuredEntryForm({ type, locale, forms }: FormProps) {
  const eu = editorUi(locale);
  const {
    structDrafts,
    setStructField,
    structSelf,
    setStructSelf,
    structSelfName,
    setStructSelfName,
    structAuthors,
    addStructured,
  } = forms;
  return (
    <details className="structured-entry">
      <summary>{eu.structuredEntry}</summary>
      <div className="structured-fields">
        <label className="field">
          <span>{eu.feTitle}</span>
          <input
            type="text"
            value={structDrafts[type]?.title ?? ""}
            onChange={(e) => setStructField(type, "title", e.target.value)}
          />
        </label>
        <label className="field">
          <span>{eu.feAuthors}</span>
          <textarea
            rows={2}
            value={structDrafts[type]?.authors ?? ""}
            placeholder={eu.feAuthorsHint}
            onChange={(e) => setStructField(type, "authors", e.target.value)}
          />
          <span className="field-hint muted">{eu.feAuthorsHint}</span>
        </label>
        <div className="structured-row">
          <label className="field">
            <span>{eu.feVenue}</span>
            <input
              type="text"
              value={structDrafts[type]?.venue ?? ""}
              onChange={(e) => setStructField(type, "venue", e.target.value)}
            />
          </label>
          <label className="field structured-year">
            <span>{eu.feYear}</span>
            <input
              type="number"
              inputMode="numeric"
              value={structDrafts[type]?.year ?? ""}
              onChange={(e) => setStructField(type, "year", e.target.value)}
            />
          </label>
        </div>
        <label className="field">
          <span>{eu.feDoi}</span>
          <input
            type="text"
            value={structDrafts[type]?.doi ?? ""}
            onChange={(e) => setStructField(type, "doi", e.target.value)}
          />
        </label>
        {/* User-ASSERTED ownership (matchBasis "claimed"), so
            the entry self-highlights like an imported work —
            never an automatic name match. */}
        <label className="field-inline">
          <input
            type="checkbox"
            checked={structSelf[type] ?? false}
            onChange={(e) =>
              setStructSelf((s) => ({
                ...s,
                [type]: e.target.checked,
              }))
            }
          />
          <span>{eu.feSelfWork}</span>
        </label>
        {structSelf[type] && structAuthors(type).length > 1 ? (
          <label className="field">
            <span>{eu.claimWhichAuthor}</span>
            <select
              value={
                structSelfName[type] && structAuthors(type).includes(structSelfName[type]!)
                  ? structSelfName[type]
                  : structAuthors(type)[0]
              }
              onChange={(e) =>
                setStructSelfName((s) => ({
                  ...s,
                  [type]: e.target.value,
                }))
              }
            >
              {structAuthors(type).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          className="btn"
          onClick={() => addStructured(type)}
          disabled={!structDrafts[type]?.title?.trim()}
        >
          {eu.feAdd}
        </button>
      </div>
    </details>
  );
}

function LanguageForm({ locale, forms }: Omit<FormProps, "type">) {
  const eu = editorUi(locale);
  const { langDraft, setLangDraft, addLanguage } = forms;
  return (
    <div className="add-entry-row lang-row">
      <input
        type="text"
        className="lang-name"
        value={langDraft.lang}
        placeholder={eu.langLabel}
        aria-label={eu.langLabel}
        onChange={(e) => setLangDraft((d) => ({ ...d, lang: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            addLanguage();
          }
        }}
      />
      <select
        value={langDraft.level}
        aria-label={eu.langLevel}
        onChange={(e) => setLangDraft((d) => ({ ...d, level: e.target.value }))}
      >
        {CEFR_LEVELS.map((c) => (
          <option key={c} value={`${c} (CEFR)`}>{`${c} (CEFR)`}</option>
        ))}
        <option value={eu.langNative}>{eu.langNative}</option>
        <option value="__other__">{eu.langOther}</option>
      </select>
      {langDraft.level === "__other__" ? (
        <input
          type="text"
          value={langDraft.other}
          placeholder="TOEFL iBT 110"
          aria-label={eu.langOther}
          onChange={(e) => setLangDraft((d) => ({ ...d, other: e.target.value }))}
        />
      ) : null}
      <button type="button" className="btn" onClick={addLanguage} disabled={!langDraft.lang.trim()}>
        {eu.feAdd}
      </button>
    </div>
  );
}

function ReferenceForm({ locale, forms }: Omit<FormProps, "type">) {
  const eu = editorUi(locale);
  const { refDraft, setRefDraft, addReference } = forms;
  return (
    <div className="structured-fields reference-fields">
      <div className="structured-row">
        <label className="field">
          <span>{eu.refName}</span>
          <input
            type="text"
            value={refDraft.name}
            onChange={(e) => setRefDraft((d) => ({ ...d, name: e.target.value }))}
          />
        </label>
        <label className="field">
          <span>{eu.refAffiliation}</span>
          <input
            type="text"
            value={refDraft.affiliation}
            onChange={(e) => setRefDraft((d) => ({ ...d, affiliation: e.target.value }))}
          />
        </label>
      </div>
      <div className="structured-row">
        <label className="field">
          <span>{eu.refEmail}</span>
          <input
            type="email"
            value={refDraft.email}
            onChange={(e) => setRefDraft((d) => ({ ...d, email: e.target.value }))}
          />
        </label>
        <label className="field">
          <span>{eu.refPhone}</span>
          <input
            type="tel"
            value={refDraft.phone}
            onChange={(e) => setRefDraft((d) => ({ ...d, phone: e.target.value }))}
          />
        </label>
      </div>
      <button type="button" className="btn" onClick={addReference} disabled={!refDraft.name.trim()}>
        {eu.feAdd}
      </button>
    </div>
  );
}

/** The forms that add an entry to a section, by its type. */
export default function AddEntryForms({ type, locale, forms }: FormProps) {
  return (
    <>
      {MANUAL_SECTIONS.has(type) ? (
        <TextEntryForm type={type} locale={locale} forms={forms} />
      ) : null}
      {STRUCTURED_SECTIONS.has(type) ? (
        <StructuredEntryForm type={type} locale={locale} forms={forms} />
      ) : null}
      {type === "languages" ? <LanguageForm locale={locale} forms={forms} /> : null}
      {type === "references" ? <ReferenceForm locale={locale} forms={forms} /> : null}
    </>
  );
}
