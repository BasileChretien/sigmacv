import type { SupervisionPatch } from "@/lib/canonical/curate";
import type { CvItem, CvSectionType, NotMineReason } from "@/lib/canonical/schema";
import type { Locale } from "@/lib/i18n";

export interface ItemRowProps {
  item: CvItem;
  locale: Locale;
  /**
   * The type of the section this row sits in. Used to decide whether "not mine"
   * is offered for Positions entries (which carry no third-party identifier on
   * the item itself, so the section is what distinguishes a Positions ORCID
   * employment from, say, an Education one). Optional — back-compat for callers
   * that don't pass it; "not mine" then falls back to the source-based rule.
   */
  sectionType?: CvSectionType;
  isFirst: boolean;
  isLast: boolean;
  /** Manual reorder (↑/↓ and drag) is disabled because an automatic sort — e.g.
   *  "Newest first" for Publications — decides the order, not the dragged position.
   *  The caller also omits `onDragStart`/`onDropOver` so the drag handle is hidden. */
  reorderLocked?: boolean;
  onToggleIncluded: () => void;
  onToggleNotMine: () => void;
  /** Pin / unpin this publication as a "selected / featured" work (citation rows only). */
  onToggleFeatured?: () => void;
  /**
   * Record / un-record that the user has CHECKED this work is theirs. Offered only
   * on reviewable rows (source-attributed citations — see `isReviewable`), and never
   * on a row already asserted "not mine", which is adjudicated the other way. Purely
   * a record: it changes nothing about what renders.
   */
  onToggleReviewed?: () => void;
  /** Whether this item is shown in the CURRENT view/preset (per-view selection). */
  shownInView?: boolean;
  /** Toggle this item in/out of the current view only (not a global hide). */
  onToggleInView?: () => void;
  /** Set/clear the structured reason for a "not mine" assertion. */
  onSetNotMineReason?: (reason: NotMineReason | undefined) => void;
  /** `display.hideSuperviseeNames`: the owner already hides supervisee names on the
   *  public page + exports, so the one-time third-party hint on the supervisee
   *  name field is skipped (it would point to a toggle that is already on). */
  superviseeNamesHidden?: boolean;
  /** Every member of this item's duplicate GROUP (≥2, including this row's item),
   *  with full data + localized section name — resolved by the editor and shown
   *  side-by-side so the user can compare them all and choose which to keep. */
  duplicateGroup?: ReadonlyArray<{ item: CvItem; sectionTitle: string }>;
  /** "Keep this one" on a group member → keep it, hide the rest of the group. */
  onKeepOnly?: (itemId: string) => void;
  /** "Keep all" — dismiss the whole group so it isn't re-flagged on re-sync. */
  onKeepAll?: () => void;
  /** Controlled open-state of the compare panel — the editor drives this so it
   *  can focus a duplicate (banner jump) and auto-advance to the next one.
   *  When omitted, the badge toggles the panel locally (uncontrolled). */
  dupOpen?: boolean;
  /** Badge click handler when `dupOpen` is controlled. */
  onDupToggle?: () => void;
  /** Ref to this row's <li>, so the editor can scroll it into view during review.
   *  The row also carries `tabIndex={-1}`: script-focusable but never in the tab
   *  sequence, so a checklist jump can move REAL focus to it. A screen reader
   *  then announces the row it landed on, and the next Tab reaches that row's own
   *  controls. Without it the jump was scroll-only — perceptible only visually,
   *  and it left the keyboard user's position back in the panel above. */
  rowRef?: (el: HTMLLIElement | null) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  /** Drag-and-drop reorder: this row started being dragged. */
  onDragStart?: () => void;
  /** Drag-and-drop reorder: a dragged row was dropped onto this one. */
  onDropOver?: () => void;
  /** Edit a manual entry's text (only passed for source === "manual"). */
  onUpdateText?: (text: string) => void;
  /**
   * Set/clear the user override of a SOURCE-DERIVED entry's text — the editable
   * title on a Positions/Education line from ORCID/OpenAlex. Passing "" reverts
   * to the live source text. Only acted on for non-citation positions/education
   * rows (the editor passes it for every row; the gate is in `ItemRow.tsx`).
   */
  onSetTextOverride?: (text: string) => void;
  /**
   * Set/clear the user's structured role on a SOURCE-DERIVED Positions/Education
   * entry — the editor's "Role / title" field. Passing "" reverts to the source
   * role. The editor passes it for every row; the gate (positions/education) is in
   * `ItemRow.tsx`.
   */
  onSetRole?: (role: string) => void;
  /** Set/clear the department override on a source-derived positions/education
   *  entry — the "Edit details" disclosure. Passing "" reverts to source. */
  onSetDepartment?: (name: string) => void;
  /** Set/clear the institution-name override on a source-derived positions/
   *  education entry — the "Edit details" disclosure. Passing "" reverts to source. */
  onSetInstitution?: (name: string) => void;
  /** Set/clear the entry's own LINK — the "Edit details" disclosure. Passing ""
   *  reverts to the URL the source recorded (ORCID's url for that activity). */
  onSetEntryUrl?: (url: string) => void;
  /** Set/replace the date-range override (an omitted `endYear` = ongoing), or
   *  clear it with `null` (revert to the source dates). */
  onSetDateRange?: (range: { startYear?: number; endYear?: number } | null) => void;
  /** Set/clear the publication-YEAR override on a CITATION row — the "Edit details"
   *  disclosure. `null` reverts to the source year. */
  onSetYear?: (year: number | null) => void;
  /** Set/clear the journal/venue override on a CITATION row — the "Edit details"
   *  disclosure. Passing "" reverts to the source venue. */
  onSetVenue?: (venue: string) => void;
  /** Declare the account holder's CRediT roles on a CITATION row — the "Edit
   *  details" disclosure. An empty list clears them. */
  onSetCreditRoles?: (roles: string[]) => void;
  /**
   * Set/clear the STRUCTURED supervision fields on a manual SUPERVISION row — the
   * "Supervision details" disclosure (supervisee, degree level, role, years,
   * status, thesis, current position, institution). The editor passes it for
   * every row; the gate (supervision + manual) is in `ItemRow.tsx`.
   */
  onSetSupervision?: (patch: SupervisionPatch) => void;
  /** Delete a manual entry (only passed for source === "manual"). */
  onRemove?: () => void;
  /** Bulk-selection mode: render a leading checkbox instead of drag affordances. */
  selectable?: boolean;
  /** Whether this row is in the current bulk selection. */
  selected?: boolean;
  /** Toggle this row's membership in the bulk selection. */
  onSelectedChange?: (selected: boolean) => void;
  /** True when this review candidate was triaged with "Keep hidden" — its review
   *  badge + the "Keep hidden" action are suppressed (the decision is recorded). */
  reviewDismissed?: boolean;
  /** For a pending ORCID-discovered candidate: the display title of a work
   *  already shown on the CV that looks like the same one — surfaced as an
   *  advisory "you may already have this" note. */
  similarTitle?: string;
  /** "Keep hidden" on a pending review candidate (orcid-doi / name-matched):
   *  keep it off the CV and stop flagging it for review, with no "not mine" claim. */
  onDismissReview?: () => void;
  /** "Yes, it's mine" on a likely-misattributed work: confirm it's the user's, keep
   *  it shown, and stop flagging it (records the id; no "not mine" claim). */
  onConfirmMine?: () => void;
  /** Briefly highlight this row — set when the CV-health checklist jumps the
   *  user here, so the just-scrolled-to item stands out. */
  flash?: boolean;
}
