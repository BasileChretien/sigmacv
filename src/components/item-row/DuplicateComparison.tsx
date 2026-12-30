"use client";

import { type CvItem, isHidden, itemDisplayText } from "@/lib/canonical/schema";
import { type Locale, t } from "@/lib/i18n";
import { dupReasonText, dupStrings } from "@/lib/i18n/duplicates";
import { ui } from "@/lib/i18n/ui";
import { stripInlineMarkup } from "@/lib/text/markup";
import { SOURCE_NAMES } from "./shared";
import type { ItemRowProps } from "./types";

/**
 * A compact factual summary of ONE entry, shown for both sides of the
 * duplicate-comparison panel so the user can see the full picture (title,
 * authors, year, venue, source, peer-review status, citations, DOI) and decide
 * which to keep. Read-only; works for citation and non-citation items alike.
 */
function DupFacts({ item, locale }: { item: CvItem; locale: Locale }) {
  const ds = dupStrings(locale);
  const u = ui(locale);
  // Flatten any kept inline tags (<i>/<sub>/…) — these read the raw CSL title,
  // which only citeproc renders; here a tag would show as literal text.
  const title = stripInlineMarkup(item.csl?.title ?? itemDisplayText(item) ?? u.itemUntitled);
  const authors = (item.csl?.author ?? [])
    .map((a) =>
      typeof a.family === "string" ? a.family : typeof a.literal === "string" ? a.literal : "",
    )
    .filter(Boolean);
  const authorLine = authors.length
    ? authors.slice(0, 3).join(", ") + (authors.length > 3 ? " et al." : "")
    : "";
  const venue =
    typeof item.csl?.["container-title"] === "string" ? item.csl["container-title"] : "";
  const sourceLabel =
    item.source === "manual"
      ? t(locale, "sourceManual")
      : (SOURCE_NAMES[item.source] ?? item.source);
  const doi = item.csl?.DOI ?? item.meta.doi;
  // Only build a doi.org link from a well-formed DOI — defence-in-depth so a
  // malformed/untrusted value can never become a non-DOI href.
  const doiLink = doi && /^10\.\d{4,9}\/\S+$/.test(doi) ? `https://doi.org/${doi}` : undefined;
  const facts: string[] = [];
  if (item.meta.year !== undefined) facts.push(String(item.meta.year));
  if (venue) facts.push(venue);
  facts.push(sourceLabel);
  if (item.meta.peerReviewed === true) facts.push(ds.peerReviewedTag);
  else if (item.meta.peerReviewed === false) facts.push(ds.notPeerReviewedTag);
  if (typeof item.meta.citedByCount === "number") {
    facts.push(`${item.meta.citedByCount} ${ds.citesTag}`);
  }
  return (
    <div className="cv-dup-facts">
      <div className="cv-dup-facts-title">{title}</div>
      {authorLine ? <div className="cv-dup-facts-authors muted">{authorLine}</div> : null}
      <div className="cv-dup-facts-meta muted">{facts.join(" · ")}</div>
      {doiLink ? (
        <a className="cv-dup-facts-doi" href={doiLink} target="_blank" rel="noopener noreferrer">
          doi.org/{doi}
        </a>
      ) : doi ? (
        <span className="cv-dup-facts-doi muted">{doi}</span>
      ) : null}
    </div>
  );
}

/**
 * Possible-duplicate COMPARISON. Advisory: NEVER auto-removes. Shows the full facts
 * for EVERY member of the group (2, 3, or more); "Keep this one" under any member
 * keeps it and hides the rest (kept on file); "Keep all" dismisses the whole group
 * (survives re-sync).
 */
export default function DuplicateComparison({
  item,
  locale,
  dup,
  duplicateGroup,
  onKeepOnly,
  onKeepAll,
}: Pick<ItemRowProps, "item" | "locale" | "onKeepOnly" | "onKeepAll"> & {
  dup: NonNullable<CvItem["meta"]["duplicateOf"]>;
  duplicateGroup: NonNullable<ItemRowProps["duplicateGroup"]>;
}) {
  const ds = dupStrings(locale);
  return (
    <div className="cv-dup-panel" role="group" aria-label={ds.panelAria}>
      <p className="cv-dup-why muted">{dupReasonText(locale, dup.tier, dup.relationship)}</p>
      <p className="cv-dup-prompt">{ds.comparePrompt}</p>
      <div className="cv-dup-compare">
        {duplicateGroup.map((member) => {
          const isSelf = member.item.id === item.id;
          return (
            <div className={`cv-dup-entry${isSelf ? " is-self" : ""}`} key={member.item.id}>
              <DupFacts item={member.item} locale={locale} />
              <div className="cv-dup-entry-where muted">
                {isSelf ? ds.thisEntryTag : ds.otherIn.replace("{s}", member.sectionTitle)}
                {isHidden(member.item) ? (
                  <span className="cv-dup-hidden-tag"> · {ds.hiddenTag}</span>
                ) : null}
              </div>
              {onKeepOnly ? (
                <button
                  type="button"
                  className="mine-btn is-restore cv-dup-keep"
                  onClick={() => onKeepOnly(member.item.id)}
                  title={ds.keepThisHint}
                >
                  {ds.keepThis}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {onKeepAll ? (
        <button
          type="button"
          className="mine-btn cv-dup-keepboth"
          onClick={onKeepAll}
          title={duplicateGroup.length > 2 ? ds.keepAllHint : ds.keepBothHint}
        >
          {duplicateGroup.length > 2 ? ds.keepAll : ds.keepBoth}
        </button>
      ) : null}
    </div>
  );
}
