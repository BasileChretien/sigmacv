"use client";

import { isNarrativeAiSection } from "@/lib/ai/sections";
import { setSectionBody } from "@/lib/canonical/curate";
import { narrativeEvidence } from "@/lib/canonical/narrativeEvidence";
import { proseSectionPages } from "@/lib/canonical/pageEstimate";
import { starterProseBody } from "@/lib/canonical/proseStarter";
import { type CanonicalCv, type CvSection, PROSE_BODY_MAX } from "@/lib/canonical/schema";
import { type Locale, sectionTitle } from "@/lib/i18n";
import { editorUi } from "@/lib/i18n/editorUi";
import { narrativeEvidenceLabel, narrativeGuidance } from "@/lib/i18n/narrativeGuidance";
import ContributionsEditor from "../ContributionsEditor";
import EvidencePicker from "../EvidencePicker";
import NarrativeAiDraft from "../NarrativeAiDraft";
import type { SectionNavigation } from "./useSectionNavigation";

/** The writing surface of an open prose section. */
export default function ProseSection({
  cv,
  section,
  locale,
  onChange,
  anonymous,
  proseRefs,
}: {
  cv: CanonicalCv;
  section: CvSection;
  locale: Locale;
  onChange: (next: CanonicalCv) => void;
  anonymous: boolean;
  proseRefs: SectionNavigation["proseRefs"];
}) {
  const eu = editorUi(locale);

  /** Insert an evidence reference token into a prose section's body at the text
   *  box's caret (at the end when the box isn't focused), with a space before it
   *  when needed, then put the caret right after the token so writing continues. */
  const insertEvidenceToken = (token: string) => {
    const el = proseRefs.current.get(section.id);
    const body = section.body ?? "";
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const before = body.slice(0, start);
    const pad = before && !/\s$/.test(before) ? " " : "";
    const head = `${before}${pad}${token}`;
    const next = `${head}${body.slice(end)}`.slice(0, PROSE_BODY_MAX);
    onChange(setSectionBody(cv, section.id, next));
    const caret = Math.min(head.length, next.length);
    requestAnimationFrame(() => {
      const box = proseRefs.current.get(section.id);
      box?.focus();
      box?.setSelectionRange(caret, caret);
    });
  };

  return (
    <>
      <label className="field prose-body-field">
        <span className="muted">{eu.proseBody}</span>
        {/* R4RI/Royal-Society narrative modules get a writing prompt
            (what belongs in this module) — a narrative CV is hard to
            start from a blank box. Other prose types (statement) have
            none. Editor-only; never rendered on the CV. */}
        {narrativeGuidance(locale, section.type) ? (
          <span className="field-hint narrative-guidance muted">
            {narrativeGuidance(locale, section.type)}
          </span>
        ) : null}
        {/* Evidence to draw on: counts of the owner's relevant outputs
            for this module (publications/datasets for "knowledge", etc.),
            so concrete contributions are at hand. Editor-only. */}
        {(() => {
          const ev = narrativeEvidence(cv, section.type);
          if (ev.length === 0) return null;
          return (
            <span className="field-hint narrative-evidence muted">
              {narrativeEvidenceLabel(locale)}{" "}
              {ev.map((e) => `${e.count} ${sectionTitle(locale, e.type)}`).join(" · ")}
            </span>
          );
        })()}
        <textarea
          ref={(el) => {
            if (el) proseRefs.current.set(section.id, el);
            else proseRefs.current.delete(section.id);
          }}
          className="prose-body"
          rows={6}
          value={section.body ?? ""}
          maxLength={PROSE_BODY_MAX}
          aria-label={`${section.title} — ${eu.proseBody}`}
          onChange={(e) =>
            onChange(setSectionBody(cv, section.id, e.target.value.slice(0, PROSE_BODY_MAX)))
          }
        />
        <span className="field-hint muted">
          {eu.proseBodyHint} ·{" "}
          {eu.proseCharsLeft.replace("{n}", String(PROSE_BODY_MAX - (section.body ?? "").length))}
          {(section.body ?? "").trim() ? (
            <>
              {" · "}
              <span title={eu.prosePagesHint}>
                {eu.prosePagesApprox.replace(
                  "{n}",
                  new Intl.NumberFormat(locale, {
                    maximumFractionDigits: 1,
                  }).format(proseSectionPages(section)),
                )}
              </span>
            </>
          ) : null}
        </span>
        {(section.body ?? "").trim().length === 0 ? (
          <span className="field-inline prose-starter">
            <button
              type="button"
              className="btn btn-sm"
              title={eu.proseStarterHint}
              onClick={() =>
                onChange(setSectionBody(cv, section.id, starterProseBody(cv, section.type)))
              }
            >
              {eu.proseStarterInsert}
            </button>
          </span>
        ) : null}
        {/* Verifiable narrative: reference an entry of the CV with
            [[id]] — every export renders it as a link / label to
            that entry. The picker offers the entries that support
            this module; the chips show what the body links to now. */}
        {/* A contributions section adds its entries as cards
            (below this box); every other prose section cites
            an entry at the caret. */}
        {section.type === "narrative-knowledge" ? null : (
          <EvidencePicker
            cv={cv}
            sectionType={section.type}
            body={section.body ?? ""}
            locale={locale}
            onInsert={(token) => insertEvidenceToken(token)}
          />
        )}
        {/* Optional AI first-draft — BRING-YOUR-OWN-KEY (opt-in,
            consented, the user's own provider). Only the four
            narrative modules, and never in the anonymous preview
            (it saves/relays server-side, which needs an account). */}
        {!anonymous && isNarrativeAiSection(section.type) ? (
          <NarrativeAiDraft
            section={section}
            locale={locale}
            onInsert={(text) => {
              const prev = section.body ?? "";
              const merged = (prev ? `${prev}\n\n` : "") + text;
              onChange(setSectionBody(cv, section.id, merged.slice(0, PROSE_BODY_MAX)));
            }}
          />
        ) : null}
      </label>
      {section.type === "narrative-knowledge" ? (
        <ContributionsEditor cv={cv} section={section} locale={locale} onChange={onChange} />
      ) : null}
    </>
  );
}
