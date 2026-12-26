/** The owner's corrections to an item's fields: text, role, institution, dates, supervision details. */

import type {
  CanonicalCv,
  CvItem,
  DegreeLevel,
  SupervisionRole,
  SupervisionStatus,
} from "../schema";
import { rederiveEntryLine } from "../entryLine";
import { mapSection, bareDoi } from "./shared";

/**
 * Set (or clear) a USER OVERRIDE of a SOURCE-DERIVED entry's display text — the
 * editable title on a Positions / Education line that came from ORCID/OpenAlex.
 * A meaningful value is stored in `displayTextOverride` (shown everywhere in
 * place of the source-built `displayText`, and carried across re-sync); a BLANK
 * value — OR text equal to the current source text — CLEARS the override, so the
 * line reverts to the live source value. Pure + immutable; a no-op for an unknown
 * section/item id. Manual entries instead edit `displayText` directly via
 * `updateItemText` (items.ts).
 */
export function setItemTextOverride(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  text: string,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const trimmed = text.trim();
      // Blank, or identical to the source line → no override (revert to source).
      const override =
        trimmed.length === 0 || trimmed === (it.displayText ?? "").trim() ? undefined : text;
      return { ...it, displayTextOverride: override };
    }),
  }));
}

/**
 * Set (or clear) the USER role/title for a source-derived Positions / Education
 * entry — the value typed into the editor's "Role / title" field. A meaningful
 * value is stored in `meta.roleTitleOverride` (shown in place of the source
 * `meta.roleTitle`, carried across re-sync); a BLANK value — OR text equal to the
 * current source role — CLEARS it, reverting to the source role. The line
 * `displayText` is re-derived in place from the item's structured `meta` so the
 * change shows everywhere immediately (and `build.ts` re-derives it identically on
 * the next re-sync). Pure + immutable; a no-op for an unknown section/item id, or
 * for an item that carries no institution (cannot be re-derived).
 */
export function setItemRoleTitle(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  role: string,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const trimmed = role.trim();
      // Blank, or identical to the source role → no override (revert to source).
      // Otherwise store the RAW value (not the trimmed one) so a trailing space
      // isn't stripped on every keystroke — the user must be able to type the
      // space in "Group Leader". Edge whitespace is harmless and trimmed on render.
      const override =
        trimmed.length === 0 || trimmed === (it.meta.roleTitle ?? "").trim() ? undefined : role;
      const meta = { ...it.meta, roleTitleOverride: override };
      const next: CvItem = { ...it, meta };
      const line = rederiveEntryLine(next);
      return line === undefined ? next : { ...next, displayText: line };
    }),
  }));
}

/**
 * Set (or clear) the USER institution NAME for a source-derived positions/
 * education entry — the editor's "Institution" field. Stored in
 * `meta.institutionOverride` (wins over the source `meta.institution`, carried
 * across re-sync); a BLANK value, or one equal to the source name, CLEARS it
 * (revert to source). Editing it makes the text authoritative, so its ROR
 * auto-link/localized variant no longer applies. The line is re-derived in place.
 * Pure + immutable; a no-op for an unknown id or a non-re-derivable item.
 */
export function setItemInstitution(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  name: string,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const trimmed = name.trim();
      const override =
        trimmed.length === 0 || trimmed === (it.meta.institution ?? "").trim() ? undefined : name;
      const meta = { ...it.meta, institutionOverride: override };
      const next: CvItem = { ...it, meta };
      const line = rederiveEntryLine(next);
      return line === undefined ? next : { ...next, displayText: line };
    }),
  }));
}

/**
 * Set (or clear) the USER publication-YEAR override for a citation item — the
 * editor's year field. Stored in `meta.yearOverride`; `null`, or a value equal to
 * the source `meta.year`, CLEARS it (revert to source). `render/cslOverride.ts`
 * patches `csl.issued` with it so the rendered citation matches everywhere. Pure +
 * immutable; a no-op for an unknown id, or for a year outside the schema bounds
 * (integer 1–3000) so an invalid value can't be stored and then break the save.
 */
export function setItemYear(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  year: number | null,
): CanonicalCv {
  // Reject out-of-range / non-integer years up front (CvItemSchema bounds
  // yearOverride to an integer 1–3000). null still means "clear the override".
  if (year !== null && (!Number.isInteger(year) || year < 1 || year > 3000)) return cv;
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const override = year === null || year === it.meta.year ? undefined : year;
      return { ...it, meta: { ...it.meta, yearOverride: override } };
    }),
  }));
}

/**
 * Set (or clear) the USER journal/venue override for a citation item — the editor's
 * venue field (e.g. a common abbreviation). Stored in `meta.venueOverride`; a BLANK
 * value, or one equal to the source `csl["container-title"]`, CLEARS it. The raw
 * value is stored (not trimmed) so a trailing space survives mid-typing.
 * `render/cslOverride.ts` patches the CSL with it. Pure + immutable; a no-op for a
 * value over the schema's 500-char cap so it can't be stored and then break the save.
 */
export function setItemVenue(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  venue: string,
): CanonicalCv {
  // Reject over-long values up front (CvItemSchema caps venueOverride at 500 chars).
  if (venue.length > 500) return cv;
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const trimmed = venue.trim();
      const source =
        typeof it.csl?.["container-title"] === "string" ? it.csl["container-title"].trim() : "";
      const override = trimmed.length === 0 || trimmed === source ? undefined : venue;
      return { ...it, meta: { ...it.meta, venueOverride: override } };
    }),
  }));
}

/**
 * Set (or clear) the USER department/sub-unit for a source-derived positions/
 * education entry — the editor's "Department" field. Stored in
 * `meta.departmentOverride` (wins over the source `meta.department`, carried across
 * re-sync); a BLANK value, or one equal to the source, CLEARS it (revert to
 * source). The raw value is stored (not trimmed) so a trailing space survives mid-
 * typing. The line is re-derived in place. Pure + immutable; a no-op for an unknown
 * id or a non-re-derivable item.
 */
export function setItemDepartment(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  name: string,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const trimmed = name.trim();
      const override =
        trimmed.length === 0 || trimmed === (it.meta.department ?? "").trim() ? undefined : name;
      const meta = { ...it.meta, departmentOverride: override };
      const next: CvItem = { ...it, meta };
      const line = rederiveEntryLine(next);
      return line === undefined ? next : { ...next, displayText: line };
    }),
  }));
}

/**
 * Set (or clear) the USER link for an entry — the editor's "Link" field. Stored
 * in `meta.entryUrlOverride` (wins over the source `meta.entryUrl`, carried
 * across re-sync); a BLANK value, or one equal to the source URL, CLEARS it
 * (revert to the URL the source recorded). The raw value is stored (not
 * trimmed) so a trailing space survives mid-typing, and it is NOT validated
 * here — a URL is typed a character at a time, so rejecting an incomplete one
 * would make the field unusable. Every renderer puts it through `safeHref`
 * instead, which drops anything that is not an http(s) link. The entry LINE is
 * not re-derived: the link is attached to the entry, never part of its text.
 * Pure + immutable; a no-op for an unknown id, or for a value over the schema's
 * 2048-char cap (which would be stored and then fail the save).
 */
export function setItemEntryUrl(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  url: string,
): CanonicalCv {
  if (url.length > 2048) return cv;
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const trimmed = url.trim();
      const override =
        trimmed.length === 0 || trimmed === (it.meta.entryUrl ?? "").trim() ? undefined : url;
      return { ...it, meta: { ...it.meta, entryUrlOverride: override } };
    }),
  }));
}

/**
 * Set (or clear) the USER date range for a source-derived positions/education
 * entry — the editor's start/end year + "Ongoing" controls. A `range` object is
 * stored in `meta.dateRangeOverride` (replacing the source dates; an absent
 * `endYear` means ongoing/present), carried across re-sync; passing `null`
 * CLEARS it (revert to the source dates). The line is re-derived in place. Pure +
 * immutable; a no-op for an unknown id or a non-re-derivable item.
 */
export function setItemDateRange(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  range: { startYear?: number; endYear?: number } | null,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const override =
        range === null ? undefined : { startYear: range.startYear, endYear: range.endYear };
      const meta = { ...it.meta, dateRangeOverride: override };
      const next: CvItem = { ...it, meta };
      const line = rederiveEntryLine(next);
      return line === undefined ? next : { ...next, displayText: line };
    }),
  }));
}

/**
 * The structured supervision fields the editor can set on a supervision item.
 * A key PRESENT in the patch is applied; a blank string / undefined value CLEARS
 * that field (so every text field can be emptied back to "not recorded").
 */
export interface SupervisionPatch {
  superviseeName?: string;
  degreeLevel?: DegreeLevel | "";
  supervisionRole?: SupervisionRole | "";
  status?: SupervisionStatus | "";
  startYear?: number;
  endYear?: number;
  thesisTitle?: string;
  thesisDoi?: string;
  thesisUrl?: string;
  currentPosition?: string;
  institution?: string;
}

/** A trimmed text value, or undefined when blank — the "cleared" state. */
function textOrUndefined(v: string | undefined): string | undefined {
  const t = (v ?? "").trim();
  return t ? t : undefined;
}

/** A finite integer year, or undefined (blank / non-numeric / absurd). */
function yearOrUndefined(v: number | undefined): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 3000 ? v : undefined;
}

/**
 * Set / clear the STRUCTURED supervision fields on a supervision item (the
 * editor's "Supervision details" form). Only the keys present in `patch` change.
 * Text is stored RAW (like {@link setItemRoleTitle}) so a trailing space survives
 * typing, except the DOI (normalized to its bare form) — blanks clear. Editing the
 * institution NAME drops any stored `rorId` (it named the previous text; the next
 * sync's enrichment re-resolves it). The free-text `displayText` is left alone: it
 * stays the fallback line for an entry with no structured lead. Pure + immutable;
 * a no-op for an unknown id.
 */
export function setSupervisionDetails(
  cv: CanonicalCv,
  sectionId: string,
  itemId: string,
  patch: SupervisionPatch,
): CanonicalCv {
  return mapSection(cv, sectionId, (s) => ({
    ...s,
    items: s.items.map((it) => {
      if (it.id !== itemId) return it;
      const meta = { ...it.meta };
      if ("superviseeName" in patch) {
        meta.superviseeName = patch.superviseeName?.trim() ? patch.superviseeName : undefined;
      }
      if ("degreeLevel" in patch) meta.degreeLevel = patch.degreeLevel || undefined;
      if ("supervisionRole" in patch) meta.supervisionRole = patch.supervisionRole || undefined;
      if ("status" in patch) meta.status = patch.status || undefined;
      if ("startYear" in patch) meta.startYear = yearOrUndefined(patch.startYear);
      if ("endYear" in patch) meta.endYear = yearOrUndefined(patch.endYear);
      if ("thesisTitle" in patch) {
        meta.thesisTitle = patch.thesisTitle?.trim() ? patch.thesisTitle : undefined;
      }
      if ("thesisDoi" in patch) {
        const doi = textOrUndefined(patch.thesisDoi);
        meta.thesisDoi = doi ? bareDoi(doi).toLowerCase() : undefined;
      }
      if ("thesisUrl" in patch) meta.thesisUrl = textOrUndefined(patch.thesisUrl);
      if ("currentPosition" in patch) {
        meta.currentPosition = patch.currentPosition?.trim() ? patch.currentPosition : undefined;
      }
      if ("institution" in patch) {
        const inst = patch.institution?.trim() ? patch.institution : undefined;
        if (inst !== it.meta.institution) {
          meta.institution = inst;
          meta.rorId = undefined;
          meta.institutionNames = undefined;
          meta.institutionUrl = undefined;
        }
      }
      return { ...it, meta };
    }),
  }));
}
