"use client";

import { itemReviewState, needsReview } from "@/lib/canonical/review";
import { t } from "@/lib/i18n";
import { ui } from "@/lib/i18n/ui";
import { workspaceUi } from "@/lib/i18n/workspaceUi";
import type { ItemRowProps } from "./types";

/** The buttons at the end of a row: reorder, review, feature, hide, "not mine", delete. */
export default function ItemActions({
  item,
  locale,
  isFirst,
  isLast,
  reorderLocked,
  shownInView,
  onMoveUp,
  onMoveDown,
  onToggleReviewed,
  onToggleFeatured,
  onToggleIncluded,
  onToggleInView,
  onToggleNotMine,
  onConfirmMine,
  onDismissReview,
  onRemove,
  title,
  isMisattributed,
  canMarkNotMine,
  isPendingReviewCandidate,
}: Pick<
  ItemRowProps,
  | "item"
  | "locale"
  | "isFirst"
  | "isLast"
  | "reorderLocked"
  | "shownInView"
  | "onMoveUp"
  | "onMoveDown"
  | "onToggleReviewed"
  | "onToggleFeatured"
  | "onToggleIncluded"
  | "onToggleInView"
  | "onToggleNotMine"
  | "onConfirmMine"
  | "onDismissReview"
  | "onRemove"
> & {
  /** The entry's title, for the names assistive technology reads. */
  title: string;
  isMisattributed: boolean;
  canMarkNotMine: boolean;
  isPendingReviewCandidate: boolean;
}) {
  const u = ui(locale);
  const wu = workspaceUi(locale);
  const isCitation = Boolean(item.csl);
  const isManual = item.source === "manual";
  // Derived: an explicit Confirm OR a review candidate the owner switched on.
  const reviewConfirmed = itemReviewState(item) === "confirmed";
  return (
    <div className="cv-item-actions">
      {/* Manual up/down reorder — hidden when an automatic sort (e.g. "Newest
          first") governs the order, since moving a row would have no effect. */}
      {reorderLocked ? null : (
        <>
          <button
            type="button"
            className="icon-btn"
            onClick={onMoveUp}
            disabled={isFirst}
            aria-label={t(locale, "moveUp")}
            title={t(locale, "moveUp")}
          >
            ↑
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onMoveDown}
            disabled={isLast}
            aria-label={t(locale, "moveDown")}
            title={t(locale, "moveDown")}
          >
            ↓
          </button>
        </>
      )}
      {onToggleReviewed && needsReview(item) && !item.notMine ? (
        <button
          type="button"
          className={`mine-btn is-review${reviewConfirmed ? " is-on" : ""}`}
          onClick={onToggleReviewed}
          aria-pressed={reviewConfirmed}
          aria-label={`${reviewConfirmed ? wu.reviewConfirmed : wu.reviewConfirm}: ${title}`}
          title={wu.reviewConfirmHint}
        >
          {reviewConfirmed ? `✓ ${wu.reviewConfirmed}` : wu.reviewConfirm}
        </button>
      ) : null}
      {isCitation && onToggleFeatured ? (
        <button
          type="button"
          className={`mine-btn is-feature${item.featured ? " is-on" : ""}`}
          onClick={onToggleFeatured}
          aria-pressed={Boolean(item.featured)}
          aria-label={`${u.featureItem}: ${title}`}
          title={u.featureItem}
        >
          {item.featured ? "★" : "☆"}
        </button>
      ) : null}
      <button
        type="button"
        className="mine-btn"
        onClick={onToggleIncluded}
        aria-pressed={!item.included}
        aria-label={`${item.included ? t(locale, "hide") : t(locale, "show")}: ${title}`}
        title={t(locale, "hideHint")}
      >
        {item.included ? t(locale, "hide") : t(locale, "show")}
      </button>
      {onToggleInView && item.included && !item.notMine ? (
        <button
          type="button"
          className={`mine-btn is-view${shownInView ? "" : " is-restore"}`}
          onClick={onToggleInView}
          aria-pressed={!shownInView}
          aria-label={`${shownInView ? t(locale, "viewExclude") : t(locale, "viewInclude")}: ${title}`}
          title={t(locale, "viewScopeHint")}
        >
          {shownInView ? t(locale, "viewExclude") : t(locale, "viewInclude")}
        </button>
      ) : null}
      {isMisattributed && onConfirmMine ? (
        <button
          type="button"
          className="mine-btn"
          onClick={onConfirmMine}
          aria-label={`${t(locale, "reviewMine")}: ${title}`}
          title={t(locale, "reviewMineHint")}
        >
          {t(locale, "reviewMine")}
        </button>
      ) : null}
      {canMarkNotMine ? (
        <button
          type="button"
          className={`mine-btn${item.notMine ? " is-restore" : ""}`}
          onClick={onToggleNotMine}
          aria-pressed={item.notMine}
          aria-label={`${item.notMine ? t(locale, "mine") : t(locale, "notMine")}: ${title}`}
          title={t(locale, "notMineHint")}
        >
          {item.notMine ? t(locale, "mine") : t(locale, "notMine")}
        </button>
      ) : null}
      {isPendingReviewCandidate && onDismissReview ? (
        <button
          type="button"
          className="mine-btn"
          onClick={onDismissReview}
          aria-label={`${t(locale, "reviewKeepHidden")}: ${title}`}
          title={t(locale, "reviewKeepHiddenHint")}
        >
          {t(locale, "reviewKeepHidden")}
        </button>
      ) : null}
      {isManual && onRemove ? (
        <button
          type="button"
          className="mine-btn is-delete"
          onClick={onRemove}
          title={t(locale, "delete")}
          aria-label={t(locale, "delete")}
        >
          {t(locale, "delete")}
        </button>
      ) : null}
    </div>
  );
}
