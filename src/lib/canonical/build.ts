/**
 * Public entry point for assembling a `CanonicalCv` from the resolved author and
 * the open sources. The code lives in `builders/`, one module per CV section or
 * source; import from here, not from those modules.
 */

export { indexFundersByAward, resolveFunderIds } from "./builders/grants";
export {
  isPreprint,
  isPeerReviewed,
  orcidTypeClass,
  isSupplementaryMaterial,
  isFigshareDoi,
  isFigshareWork,
  isFigshareOrSupplement,
  isPreregistration,
  openalexTypeClass,
} from "./builders/workRouting";
export {
  reviewFlagFor,
  selfWorkInstitutions,
  selfWorkCountries,
  authorRoleLabel,
  makeSelfMatcher,
  selfNameVariants,
} from "./builders/authorship";
export { depositDoisOf, doubleOf, extendsDepositDoi } from "./builders/deposits";
export { isDepositOnShow } from "./builders/depositPlace";
export { entryReplacedHere } from "./builders/entryItem";
export { computeResearchAreas, deriveFirstPublicationYear } from "./builders/ownerContext";
export { workOaUrl } from "./builders/workItem";
export { buildCanonicalCv } from "./builders/assemble";
