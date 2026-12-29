"use client";

import { type ReactNode, useId } from "react";
import { type CvItem, itemEffectiveYear, itemVenue } from "@/lib/canonical/schema";
import { type Locale, t } from "@/lib/i18n";
import { fill } from "@/lib/i18n/fill";
import { ui } from "@/lib/i18n/ui";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import { guidelineCitationLine } from "@/lib/pubmed/guidelineText";
import { useDepositChips } from "../depositChipContext";
import { SOURCE_NAMES } from "./shared";
import type { ItemRowProps } from "./types";

type MetaProps = Pick<ItemRowProps, "item" | "locale"> & { dupBadge: ReactNode };

/** Where this entry's data came from (hover to see). "+ Crossref" when its
 *  bibliographic gaps were filled by Crossref. */
function SourceBadge({ item, locale }: Pick<ItemRowProps, "item" | "locale">) {
  const sourceName =
    item.source === "manual"
      ? t(locale, "sourceManual")
      : (SOURCE_NAMES[item.source] ?? item.source);
  const sourceText = item.meta.enriched ? `${sourceName} + Crossref` : sourceName;
  return (
    <span className="cv-source-badge" title={`${t(locale, "source")}: ${sourceText}`}>
      {sourceText}
    </span>
  );
}

/** The tooltip of a likely-misattributed work: names exactly which signals fired
 *  (blame-free, factual). */
function misattributionWhy(item: CvItem, locale: Locale): string {
  const clauseKey = {
    "no-coauthor-overlap": "misWhyCoauthor",
    "different-field": "misWhyField",
    "affiliation-novel": "misWhyAffiliation",
    "pre-career": "misWhyYear",
  } as const;
  const clauses = (item.meta.misattribution?.signals ?? []).map((s) => t(locale, clauseKey[s]));
  return clauses.length
    ? `${t(locale, "misWhyPrefix")} ${clauses.join("; ")}.`
    : t(locale, "reviewHintMisattributed");
}

/** The line of facts and badges under a CITATION row. */
export function CitationMeta({
  item,
  locale,
  dupBadge,
  isMisattributed,
  isPendingReviewCandidate,
}: MetaProps & {
  isMisattributed: boolean;
  isPendingReviewCandidate: boolean;
}) {
  const u = ui(locale);
  const wu = workspaceUi(locale);
  // The deposit chip — owner only: with no provider (the anonymous preview)
  // there is no chip. The one action's destination, jumping to the work's
  // row in the Open access tab.
  const depositChips = useDepositChips();
  const depositChip = depositChips?.chips.get(item.id);
  // The practice guidelines citing this work (owner sync's PubMed pass); the
  // anonymous preview never carries them, so it never shows the chip.
  const guidelineCitations = item.meta.guidelineCitations ?? [];
  const guidelineNoteId = useId();
  // The tooltip and the hidden note carry the same text: the coverage hint, then
  // the first guidelines, then how many more (a title of twenty lines is unreadable).
  const guidelineNote = [
    wu.guidelineChipHint,
    ...guidelineCitations.slice(0, 5).map((g) => `\u2022 ${guidelineCitationLine(g)}`),
    ...(guidelineCitations.length > 5 ? [`\u2026 +${guidelineCitations.length - 5}`] : []),
  ].join("\n");
  // Its hidden note: the chip's label is the action, so the note says the
  // button opens the tab (a title alone is not read by every screen reader).
  const depositChipNoteId = useId();
  // Effective (override-aware) year/venue, so the editor's facts line matches what
  // the rendered citation shows once the user overrides them.
  const year = itemEffectiveYear(item) ?? "—";
  const venue = itemVenue(item) ?? "";
  return (
    <div className="cv-item-meta">
      <span>{year}</span>
      {venue ? <span> · {venue}</span> : null}
      {item.authoredBySelf ? (
        <span
          className={`cv-self-badge${
            item.meta.matchBasis === "openalex-id" ? " is-weak-match" : ""
          }`}
          title={item.meta.matchBasis === "openalex-id" ? u.matchedByIdOnly : u.matchedByIdentifier}
        >
          {t(locale, "youBadge")}
        </span>
      ) : null}
      {item.notMine ? (
        <span className="cv-notmine-badge" title={t(locale, "notMineHint")}>
          {t(locale, "notMineBadge")}
        </span>
      ) : null}
      {item.authoredBySelf && item.meta.reviewFlag === "orcid-conflict" && !item.notMine ? (
        <span className="cv-review-badge" title={t(locale, "reviewHint")}>
          {t(locale, "reviewBadge")}
        </span>
      ) : null}
      {/* Likely a same-name over-merge: matched only by an OpenAlex author
          profile and out of step with the rest of the profile. Calm soft
          badge (not the ⚠ conflict cue); the tooltip names exactly why;
          silenced once confirmed ("Yes, it's mine") or "kept hidden". */}
      {isMisattributed ? (
        <span
          className="cv-review-badge cv-review-badge--soft"
          title={misattributionWhy(item, locale)}
        >
          {t(locale, "reviewBadgeSoft")}
        </span>
      ) : null}
      {/* ORCID-listed work OpenAlex didn't attribute: a hidden review
          candidate. Badge shows only while still pending — confirm with
          "Show" (includes it), mark "not mine", or "Keep hidden". */}
      {item.meta.reviewFlag === "orcid-doi" && isPendingReviewCandidate ? (
        <span
          className="cv-review-badge cv-review-badge--soft"
          title={t(locale, "reviewHintOrcidDoi")}
        >
          {t(locale, "reviewBadgeSoft")}
        </span>
      ) : null}
      {/* A newly-synced work held back because the owner chose "review new
          works before they appear" (display.holdNewForReview). Confirm with
          "Show" (includes it), mark "not mine", or "Keep hidden". */}
      {item.meta.reviewFlag === "held-for-review" && isPendingReviewCandidate ? (
        <span className="cv-review-badge cv-review-badge--soft" title={t(locale, "reviewHintHeld")}>
          {t(locale, "reviewBadgeNew")}
        </span>
      ) : null}
      {dupBadge}
      <SourceBadge item={item} locale={locale} />
      {depositChip && depositChips ? (
        <>
          <button
            type="button"
            className="cv-deposit-chip"
            title={wu.wlChipHint}
            aria-describedby={depositChipNoteId}
            onClick={() => depositChips.jumpToWorklist(item.id)}
          >
            {fill(depositChip.kind === "conditional" ? wu.wlChipDepositIf : wu.wlChipDeposit, {
              destination: depositChip.destination,
            })}
          </button>
          <span id={depositChipNoteId} className="visually-hidden">
            {wu.wlChipHint}
          </span>
        </>
      ) : null}
      {guidelineCitations.length > 0 ? (
        <>
          <span
            className="cv-guideline-chip"
            tabIndex={0}
            title={guidelineNote}
            aria-describedby={guidelineNoteId}
          >
            {fill(guidelineCitations.length === 1 ? wu.guidelineChipOne : wu.guidelineChipMany, {
              n: String(guidelineCitations.length),
            })}
          </span>
          {/* A title alone is not read by every screen reader, and a static
              span is not reached by a keyboard: focusable, with the same
              text in a hidden note. */}
          <span id={guidelineNoteId} className="visually-hidden">
            {guidelineNote}
          </span>
        </>
      ) : null}
    </div>
  );
}

/** The line of badges under a row that is not a citation. */
export function EntryMeta({
  item,
  locale,
  dupBadge,
  reviewDismissed,
}: MetaProps & { reviewDismissed: boolean }) {
  return (
    <div className="cv-item-meta">
      {item.notMine ? (
        <span className="cv-notmine-badge" title={t(locale, "notMineHint")}>
          {t(locale, "notMineBadge")}
        </span>
      ) : null}
      {/* Name+org-matched registry candidate (grants / trials): flag for
          review. Hidden by default until the user confirms it's theirs;
          suppressed once triaged with "Keep hidden". */}
      {item.meta.reviewFlag === "name-matched" && !reviewDismissed ? (
        <span
          className="cv-review-badge cv-review-badge--soft"
          title={t(
            locale,
            // The "name-matched" flag serves TWO provenances. For grants,
            // trials and patents it is a genuine name+organisation match.
            // For Open Editors Plus it is not: OEP resolves every row to an
            // ORCID or an OpenAlex author id and "never matches a name as
            // text" (oep/client.ts) — the weaker tiers are a softer
            // PROVENANCE of an identifier, not a name match. Telling an
            // editor their editorship was "matched by name" would state the
            // opposite of the one attribution invariant this project makes.
            item.source === "oep" ? "reviewHintOepInferred" : "reviewHintNameMatched",
          )}
        >
          {t(locale, "reviewBadgeSoft")}
        </span>
      ) : null}
      {/* Asserted by the user's institution via the ORCID Member API (not
          self-entered) — a higher-trust "verified" signal. Absent for
          self-entered ORCID entries and OpenAlex-inferred affiliations. */}
      {item.meta.verified ? (
        <span className="cv-verified-badge" title={t(locale, "orcidVerifiedTitle")}>
          {t(locale, "orcidVerified")}
        </span>
      ) : null}
      {dupBadge}
      <SourceBadge item={item} locale={locale} />
    </div>
  );
}
