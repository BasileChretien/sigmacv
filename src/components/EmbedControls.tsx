"use client";

import { useId, useMemo, useState } from "react";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { embeddableSections, embedPath, embedSnippet } from "@/lib/cv/embed";
import {
  allowsAnySite,
  ANY_EMBED_SITE,
  checkEmbedSites,
  MAX_EMBED_ORIGINS,
  type EmbeddingColumns,
  type EmbeddingRequest,
} from "@/lib/cv/embedConsent";
import { embedControlsStrings } from "@/lib/i18n/embedControls";
import { fill } from "@/lib/i18n/fill";

/** The lengths offered for Publications, besides "all". */
const LIMITS = [5, 10, 20];

interface EmbedControlsProps {
  locale: string;
  slug: string;
  /** The CV being edited, for the sections its public page has to show. */
  cv: CanonicalCv | null;
  /** The stored consent and websites, as the server last answered them. */
  embedding: EmbeddingColumns;
  busy: boolean;
  /** Post one change; answers whether it was stored. The host shows a failure. */
  onChange: (next: EmbeddingRequest) => Promise<boolean>;
}

/**
 * "Let other websites show a section of my CV": a consent of its own, off by
 * default. Turning it on opens it to no website but those the owner had already
 * listed: they list them, or choose "any website" on purpose. What is typed is
 * sent only by the Save button and only when every line is a website, so a
 * half-typed address is never stored.
 */
export default function EmbedControls({
  locale,
  slug,
  cv,
  embedding,
  busy,
  onChange,
}: EmbedControlsProps) {
  const s = embedControlsStrings(locale);
  const ids = useId();
  const stored = embedding.embedOrigins;
  const any = allowsAnySite(stored);
  const [list, setList] = useState(any ? "" : stored.join("\n"));
  /** What "only the ones I list" goes back to: the list that was stored when "any
   *  website" was last chosen here, since on the server that choice replaces it. */
  const [savedList, setSavedList] = useState(any ? [] : stored);
  const [listError, setListError] = useState("");
  const [status, setStatus] = useState("");

  const setMode = (toAny: boolean) => {
    setStatus("");
    setListError("");
    if (toAny) setSavedList(stored);
    void onChange({ origins: toAny ? [ANY_EMBED_SITE] : savedList });
  };

  const saveList = async () => {
    setStatus("");
    const { sites, invalid, tooMany } = checkEmbedSites(list);
    if (invalid !== undefined || tooMany) {
      setListError(
        invalid !== undefined
          ? fill(s.notAWebsite, { site: invalid })
          : fill(s.tooMany, { n: String(MAX_EMBED_ORIGINS) }),
      );
      return;
    }
    setListError("");
    if (await onChange({ origins: sites })) {
      setList(sites.join("\n"));
      setStatus(s.saved);
    }
  };

  return (
    <>
      <label className="field-inline publish-affiliation-toggle">
        <input
          type="checkbox"
          data-testid="embed-toggle"
          checked={embedding.allowEmbedding}
          disabled={busy}
          onChange={(e) => {
            setStatus("");
            void onChange({ allow: e.target.checked });
          }}
        />
        <span>{s.allow}</span>
      </label>
      <p className="publish-summary muted">{s.body}</p>
      {embedding.allowEmbedding ? (
        <div className="publish-embed-options">
          <fieldset>
            <legend>{s.websites}</legend>
            <label className="field-inline">
              <input
                type="radio"
                name={`${ids}-sites`}
                checked={!any}
                disabled={busy}
                onChange={() => setMode(false)}
              />
              <span>{s.onlyListed}</span>
            </label>
            <label className="field-inline">
              <input
                type="radio"
                name={`${ids}-sites`}
                checked={any}
                disabled={busy}
                onChange={() => setMode(true)}
              />
              <span>{s.anyWebsite}</span>
            </label>
          </fieldset>
          {any ? null : (
            <>
              <label htmlFor={`${ids}-list`}>
                {fill(s.listLabel, { n: String(MAX_EMBED_ORIGINS) })}
              </label>
              <textarea
                id={`${ids}-list`}
                rows={3}
                value={list}
                spellCheck={false}
                placeholder="https://www.example.org"
                aria-invalid={listError ? true : undefined}
                aria-describedby={`${ids}-list-note`}
                onChange={(e) => {
                  setList(e.target.value);
                  setListError("");
                  setStatus("");
                }}
              />
              <div id={`${ids}-list-note`}>
                {listError ? (
                  <p className="consent-error" role="alert">
                    {listError}
                  </p>
                ) : stored.length === 0 ? (
                  <p className="consent-reask">{s.noneYet}</p>
                ) : null}
              </div>
              <div className="publish-embed-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => void saveList()}
                >
                  {s.saveList}
                </button>
              </div>
            </>
          )}
          <EmbedCode locale={locale} slug={slug} cv={cv} onCopied={() => setStatus(s.copied)} />
          <p className="muted" role="status">
            {status}
          </p>
        </div>
      ) : null}
    </>
  );
}

/** The section, its length and the code to paste: choices of the code, not of the consent. */
function EmbedCode({
  locale,
  slug,
  cv,
  onCopied,
}: Pick<EmbedControlsProps, "locale" | "slug" | "cv"> & { onCopied: () => void }) {
  const s = embedControlsStrings(locale);
  const ids = useId();
  const sections = useMemo(() => (cv ? embeddableSections(cv) : []), [cv]);
  const [chosen, setChosen] = useState("");
  const [limit, setLimit] = useState(0);
  const section = sections.find((x) => x.id === chosen) ?? sections[0];
  if (!cv || !section) return <p className="muted">{s.noSection}</p>;

  const path = embedPath(slug, section.id, section.type === "publications" ? limit : 0);
  const code = embedSnippet(
    `${window.location.origin}${path}`,
    `${section.title}, ${cv.owner.displayName}`,
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      onCopied();
    } catch {
      // The clipboard may be unavailable; the code is on screen to select.
    }
  };

  return (
    <>
      <label className="publish-embed-label" htmlFor={`${ids}-section`}>
        {s.section}
      </label>
      <select id={`${ids}-section`} value={section.id} onChange={(e) => setChosen(e.target.value)}>
        {sections.map((x) => (
          <option key={x.id} value={x.id}>
            {x.title}
          </option>
        ))}
      </select>
      {section.type === "publications" ? (
        <>
          <label className="publish-embed-label" htmlFor={`${ids}-limit`}>
            {s.howMany}
          </label>
          <select
            id={`${ids}-limit`}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          >
            <option value={0}>{s.all}</option>
            {LIMITS.map((n) => (
              <option key={n} value={n}>
                {fill(s.first, { n: String(n) })}
              </option>
            ))}
          </select>
        </>
      ) : null}
      <label className="publish-embed-label" htmlFor={`${ids}-code`}>
        {s.code}
      </label>
      <textarea
        id={`${ids}-code`}
        data-testid="embed-code"
        rows={4}
        readOnly
        value={code}
        onFocus={(e) => e.target.select()}
      />
      <div className="publish-embed-actions">
        <button type="button" className="btn btn-sm" onClick={() => void copy()}>
          {s.copy}
        </button>
        <a href={path} target="_blank" rel="noreferrer">
          {s.open}
        </a>
      </div>
    </>
  );
}
