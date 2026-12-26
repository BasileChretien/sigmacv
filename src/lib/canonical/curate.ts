/**
 * Pure, immutable curation operations on the canonical CV object.
 *
 * Every function returns a NEW object and never mutates its input — these run
 * both client-side (optimistic editor state) and server-side, so they must be
 * dependency-free and side-effect-free. This is "display curation" only: it
 * touches the user's own document and writes nowhere external.
 */

/*
 * Public entry point: the operations live in `curation/`, one module per kind of
 * edit. Import from here, not from those modules.
 */

export {
  reviewedAtAfterInclude,
  setItemIncluded,
  reviewedAtAfterNotMine,
  setItemNotMine,
  setItemFeatured,
  setItemReviewed,
  moveItem,
  moveItemTo,
  updateItemText,
  setCreditRoles,
  removeItem,
  visibleItems,
} from "./curation/items";
export {
  setSectionVisible,
  removeSection,
  renameSection,
  setSectionPageBreak,
  moveSection,
  moveSectionTo,
  reorderSections,
  addSection,
  setSectionBody,
  orderedSections,
  visibleSections,
} from "./curation/sections";
export {
  updateDisplay,
  savePreset,
  applyPreset,
  deletePreset,
  withExcludedItems,
  viewExcludedIds,
  isItemShownInView,
  setItemInView,
  clearViewExclusions,
  showOnlyInView,
  setLocale,
} from "./curation/view";
export {
  updateOwner,
  setPublicationName,
  addCareerContextEntry,
  updateCareerContextEntry,
  removeCareerContextEntry,
  setFirstPublicationYear,
  setShowFirstPublicationYear,
  setNotes,
} from "./curation/owner";
export {
  addManualEntry,
  buildManualCsl,
  manualSelfNameVariants,
  addStructuredEntry,
  addClaimedWork,
  cvHasWork,
} from "./curation/manualEntries";
export type { ManualEntryFields } from "./curation/manualEntries";
export {
  dismissDuplicate,
  clearDuplicateFlag,
  dismissDuplicateGroup,
  dismissReviewCandidate,
  confirmMisattribution,
  confirmAllMisattributed,
} from "./curation/flags";
export {
  setItemTextOverride,
  setItemRoleTitle,
  setItemInstitution,
  setItemYear,
  setItemVenue,
  setItemDepartment,
  setItemEntryUrl,
  setItemDateRange,
  setSupervisionDetails,
} from "./curation/itemFields";
export type { SupervisionPatch } from "./curation/itemFields";
