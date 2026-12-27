"use client";

import { useState } from "react";
import {
  type CvSectionType,
  isHidden,
  itemDisplayText,
  NOT_MINE_REASONS,
  type NotMineReason,
} from "@/lib/canonical/schema";
import { reasonLabel, t } from "@/lib/i18n";
import { dupStrings } from "@/lib/i18n/duplicates";
import { ui } from "@/lib/i18n/ui";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import { stripInlineMarkup } from "@/lib/text/markup";
import CitationDetails from "./item-row/CitationDetails";
import DuplicateComparison from "./item-row/DuplicateComparison";
import EntryLinkField from "./item-row/EntryLinkField";
import ItemActions from "./item-row/ItemActions";
import { CitationMeta, EntryMeta } from "./item-row/ItemMeta";
import StructuredEntryFields from "./item-row/StructuredEntryFields";
import SupervisionDetails from "./item-row/SupervisionDetails";
import type { ItemRowProps } from "./item-row/types";

/**
 * The sections whose entries are built from a live source (ORCID / OpenAlex) as
 * a plain line the owner may refine — as opposed to citation sections, which
 * render only through citeproc, and prose sections, which have no items.
 */
const ENTRY_SECTIONS = new Set<CvSectionType>([
  "positions",
  "education",
  "service",
  "talks",
  "awards",
]);

/**
 * The subset whose line `build.ts` DERIVES from structured meta (role /
 * department / institution / dates) and `curate.ts` re-derives in place after
 * each edit — so every piece is a field of its own. Awards are deliberately
 * absent: their line is a point-in-time form built by the entry builder's other
 * branch, so re-deriving it through {@link rederiveEntryLine} would rewrite it
 * into the wrong shape.
 */
const STRUCTURED_ENTRY_SECTIONS = new Set<CvSectionType>([
  "positions",
  "education",
  "service",
  "talks",
]);

export default function ItemRow({
  item,
  locale,
  sectionType,
  isFirst,
  isLast,
  reorderLocked = false,
  onToggleIncluded,
  onToggleNotMine,
  onToggleFeatured,
  onToggleReviewed,
  shownInView = true,
  onToggleInView,
  onSetNotMineReason,
  superviseeNamesHidden = false,
  duplicateGroup,
  onKeepOnly,
  onKeepAll,
  dupOpen,
  onDupToggle,
  rowRef,
  onMoveUp,
  onMoveDown,
  onDragStart,
  onDropOver,
  onUpdateText,
  onSetTextOverride,
  onSetRole,
  onSetDepartment,
  onSetInstitution,
  onSetEntryUrl,
  onSetDateRange,
  onSetYear,
  onSetVenue,
  onSetCreditRoles,
  onSetSupervision,
  onRemove,
  selectable = false,
  selected = false,
  onSelectedChange,
  reviewDismissed = false,
  similarTitle,
  onDismissReview,
  onConfirmMine,
  flash = false,
}: ItemRowProps) {
  const u = ui(locale);
  const wu = workspaceUi(locale);
  const ds = dupStrings(locale);
  // The compare panel is open when the editor focuses this duplicate (controlled
  // via `dupOpen`), or when the user clicks the badge (uncontrolled fallback).
  const [localDupOpen, setLocalDupOpen] = useState(false);
  const isDupOpen = dupOpen ?? localDupOpen;
  const toggleDup = () => {
    if (dupOpen !== undefined) onDupToggle?.();
    else setLocalDupOpen((v) => !v);
  };
  const dup = item.meta.duplicateOf;
  // Only nag about a VISIBLE duplicate the user hasn't resolved yet.
  const showDupBadge = item.meta.reviewFlag === "duplicate" && !!dup && !isHidden(item);
  // A still-pending review candidate the user can Show / mark "not mine" / keep
  // hidden: an ORCID-discovered work or a name+org-matched registry entry that
  // is hidden, not asserted "not mine", and not already dismissed ("Keep hidden").
  const isPendingReviewCandidate =
    (item.meta.reviewFlag === "orcid-doi" ||
      item.meta.reviewFlag === "name-matched" ||
      item.meta.reviewFlag === "held-for-review") &&
    !item.included &&
    !item.notMine &&
    !reviewDismissed;
  const dupBadge = showDupBadge ? (
    <button
      type="button"
      className="cv-review-badge is-duplicate"
      onClick={toggleDup}
      aria-expanded={isDupOpen}
      title={ds.badgeHint}
    >
      {ds.badge}
    </button>
  ) : null;
  const isCitation = Boolean(item.csl);
  const isManual = item.source === "manual";
  // A still-flagged likely-misattributed work the user can confirm ("Yes, it's
  // mine"), disclaim ("not mine") or hide — shown, not asserted not-mine, not yet
  // dismissed.
  const isMisattributed =
    item.meta.reviewFlag === "likely-misattributed" && !item.notMine && !reviewDismissed;
  // "Not mine" is a disambiguation correction for an item a THIRD PARTY
  // attributed to the account holder by IDENTIFIER match: bibliographic works
  // (citations, from OpenAlex), DataCite + OpenAIRE datasets/software, DBLP
  // conference papers (ORCID→PID matched), and Open Editors Plus editorial roles.
  // The NAME+org-matched registries (UKRI/NIH/NSF grants, clinical trials) are
  // review candidates curated via Hide/Show — there is no identifier to
  // contradict, so they never expose a "not mine" disambiguation claim.
  //
  // Positions are a special case: BOTH the OpenAlex-inferred affiliations (a
  // third party attributed an institution to the account holder by author id —
  // often noisy) AND the self-asserted ORCID employments expose "not mine", so a
  // wrong institution can be corrected uniformly. Only the section distinguishes
  // a Positions ORCID employment from an Education one (the item carries no
  // section context), hence the `sectionType` check. Manual entries stay
  // Delete-only everywhere — a self-typed row has no source attribution to
  // contradict, and it already has an explicit Delete action.
  const canMarkNotMine =
    isCitation ||
    item.source === "oep" ||
    item.source === "datacite" ||
    item.source === "openaire" ||
    item.source === "dblp" ||
    (sectionType === "positions" && !isManual);
  // Source-derived ENTRY lines (built from ORCID/OpenAlex) are free-text the
  // user may refine, in every section that carries them: Positions, Education,
  // Service & Memberships, Invited Talks and Awards. Citation rows are excluded
  // (they render only through citeproc); manual rows use the `onUpdateText` path
  // below.
  const canEditText =
    !isCitation && !isManual && sectionType !== undefined && ENTRY_SECTIONS.has(sectionType);
  // Of those, the ones whose line is DERIVED from structured meta (role,
  // department, institution, dates) and re-derived in place on every edit, so
  // each piece can be a field of its own: `buildOrcidEntrySection` builds
  // Service and Invited Talks exactly as it builds Education. Awards take its
  // other branch — a point-in-time line ("Fellowship, Royal Society (2019)")
  // with no structured role or range — so they are edited as one line of text
  // (`displayTextOverride`) plus the link, never through fields that would
  // re-derive the line into the wrong shape.
  const canEditStructured =
    canEditText && sectionType !== undefined && STRUCTURED_ENTRY_SECTIONS.has(sectionType);
  // Flatten any kept inline tags (<i>/<sub>/…) — these read the raw CSL title,
  // which only citeproc renders; here a tag would show as literal text.
  const title = stripInlineMarkup(item.csl?.title ?? itemDisplayText(item) ?? u.itemUntitled);
  const linkField = onSetEntryUrl ? (
    <EntryLinkField item={item} locale={locale} onSetEntryUrl={onSetEntryUrl} />
  ) : null;
  // Whether `StructuredEntryFields` will show its details panel — i.e. whether `linkField` is
  // already inside it. When it is not (Awards, or a line the owner rewrote
  // wholesale), the link gets a small disclosure of its own below the row.
  const structuredPanelShown =
    canEditStructured &&
    Boolean(onSetRole) &&
    item.displayTextOverride === undefined &&
    Boolean(onSetInstitution) &&
    Boolean(onSetDateRange);

  const rowClass = [
    "cv-item-row",
    isHidden(item) ? "is-excluded" : "",
    item.notMine ? "is-not-mine" : "",
    // Shown on the CV but omitted from the CURRENT view/preset (cosmetic).
    !isHidden(item) && onToggleInView && !shownInView ? "is-view-hidden" : "",
    // The duplicate currently being reviewed (panel open) — highlighted so the
    // banner-jump / auto-advance lands the eye on the right row.
    showDupBadge && isDupOpen ? "is-dup-active" : "",
    // Briefly highlighted after a CV-health checklist jump.
    flash ? "is-flash" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <li
      ref={rowRef}
      tabIndex={-1}
      className={rowClass}
      onDragOver={onDropOver ? (e) => e.preventDefault() : undefined}
      onDrop={
        onDropOver
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              onDropOver();
            }
          : undefined
      }
    >
      {selectable ? (
        <input
          type="checkbox"
          className="bulk-check"
          checked={selected}
          onChange={(e) => onSelectedChange?.(e.target.checked)}
          aria-label={`${wu.bulkSelectRow}: ${title}`}
        />
      ) : null}
      {onDragStart ? (
        <span
          className="drag-handle"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            onDragStart();
          }}
          title={u.dragItem}
          aria-hidden="true"
        >
          ⠿
        </span>
      ) : null}
      <div className="cv-item-body">
        {isManual && onUpdateText ? (
          <input
            className="cv-item-edit"
            value={item.displayText ?? ""}
            onChange={(e) => onUpdateText(e.target.value)}
            placeholder={u.manualPlaceholder}
            aria-label={u.entryTextAria}
          />
        ) : canEditStructured && onSetRole && item.displayTextOverride === undefined ? (
          <StructuredEntryFields
            item={item}
            locale={locale}
            onSetRole={onSetRole}
            onSetDepartment={onSetDepartment}
            onSetInstitution={onSetInstitution}
            onSetDateRange={onSetDateRange}
            linkField={linkField}
          />
        ) : canEditText && onSetTextOverride ? (
          <div className="cv-item-edit-wrap">
            <input
              className="cv-item-edit"
              value={itemDisplayText(item) ?? ""}
              onChange={(e) => onSetTextOverride(e.target.value)}
              placeholder={u.manualPlaceholder}
              aria-label={u.entryTextAria}
            />
            {item.displayTextOverride !== undefined ? (
              <button
                type="button"
                className="icon-btn cv-item-revert"
                onClick={() => onSetTextOverride("")}
                title={u.revertToSourceHint}
                aria-label={u.revertToSource}
              >
                ↺
              </button>
            ) : null}
          </div>
        ) : (
          <div className="cv-item-title">{title}</div>
        )}
        {/* Awards, and any entry whose whole line the owner rewrote, have no
            structured panel to hold the link — give it one of its own. */}
        {canEditText && !structuredPanelShown && linkField ? (
          <details className="cv-item-details">
            <summary>{u.editDetails}</summary>
            <div className="cv-item-details-body">{linkField}</div>
          </details>
        ) : null}
        {isCitation ? (
          <CitationMeta
            item={item}
            locale={locale}
            dupBadge={dupBadge}
            isMisattributed={isMisattributed}
            isPendingReviewCandidate={isPendingReviewCandidate}
          />
        ) : (
          <EntryMeta
            item={item}
            locale={locale}
            dupBadge={dupBadge}
            reviewDismissed={reviewDismissed}
          />
        )}
        {isManual && sectionType === "supervision" && onSetSupervision ? (
          <SupervisionDetails
            item={item}
            locale={locale}
            namesHidden={superviseeNamesHidden}
            onSet={onSetSupervision}
          />
        ) : null}
        {isCitation && onSetYear && onSetVenue ? (
          <CitationDetails
            item={item}
            locale={locale}
            onSetYear={onSetYear}
            onSetVenue={onSetVenue}
            onSetCreditRoles={onSetCreditRoles}
          />
        ) : null}
        {/* "You may already have this": a pending ORCID-discovered candidate
            whose title/identifier matches a work already shown on the CV. */}
        {similarTitle && item.meta.reviewFlag === "orcid-doi" && isPendingReviewCandidate ? (
          <p className="cv-review-similar muted">
            {t(locale, "reviewSimilarShown").replace("{title}", similarTitle)}
          </p>
        ) : null}
        {showDupBadge && dup && isDupOpen && duplicateGroup && duplicateGroup.length >= 2 ? (
          <DuplicateComparison
            item={item}
            locale={locale}
            dup={dup}
            duplicateGroup={duplicateGroup}
            onKeepOnly={onKeepOnly}
            onKeepAll={onKeepAll}
          />
        ) : null}
        {canMarkNotMine && item.notMine && onSetNotMineReason ? (
          <select
            className="cv-reason-select"
            value={item.notMineReason ?? ""}
            onChange={(e) =>
              onSetNotMineReason(e.target.value ? (e.target.value as NotMineReason) : undefined)
            }
            aria-label={t(locale, "reasonAria")}
            title={t(locale, "reasonAria")}
          >
            <option value="">{t(locale, "reasonPrompt")}</option>
            {NOT_MINE_REASONS.map((r) => (
              <option key={r} value={r}>
                {reasonLabel(locale, r)}
              </option>
            ))}
          </select>
        ) : null}
        <ItemActions
          item={item}
          locale={locale}
          isFirst={isFirst}
          isLast={isLast}
          reorderLocked={reorderLocked}
          shownInView={shownInView}
          onMoveUp={onMoveUp}
          onMoveDown={onMoveDown}
          onToggleReviewed={onToggleReviewed}
          onToggleFeatured={onToggleFeatured}
          onToggleIncluded={onToggleIncluded}
          onToggleInView={onToggleInView}
          onToggleNotMine={onToggleNotMine}
          onConfirmMine={onConfirmMine}
          onDismissReview={onDismissReview}
          onRemove={onRemove}
          title={title}
          isMisattributed={isMisattributed}
          canMarkNotMine={canMarkNotMine}
          isPendingReviewCandidate={isPendingReviewCandidate}
        />
      </div>
    </li>
  );
}
