/** Entries the owner adds: typed, structured, or claimed by DOI. */

import {
  DEFAULT_SECTION_ORDER,
  type CanonicalCv,
  type CvItem,
  type CvSection,
  type CvSectionType,
} from "../schema";
import { sectionTitle } from "@/lib/i18n";
import { toCslName } from "@/lib/openalex/toCsl";
import { nameVariants } from "../nameVariants";
import type { CslItem, CslName } from "@/types/csl";
import { mapSection, bareDoi } from "./shared";

// ─── Manual entries (user-authored positions / grants / skills / …) ──────────

/**
 * Add a user-authored ("manual") item to the section of the given type, creating
 * that section if it doesn't exist yet. Manual items are preserved across
 * OpenAlex/ORCID re-syncs (see `previousManualItems` in builders/carryOver.ts). The caller
 * supplies a stable unique id (e.g. `position:manual:<uuid>`).
 */
export function addManualEntry(
  cv: CanonicalCv,
  sectionType: CvSectionType,
  displayText: string,
  id: string,
): CanonicalCv {
  const text = displayText.trim();
  if (!text) return cv;

  return appendManualItem(cv, sectionType, {
    id,
    source: "manual",
    sourceId: "manual",
    displayText: text,
    included: true,
    notMine: false,
    order: 0,
    authoredBySelf: false,
    selfNameVariants: [],
    meta: {},
  });
}

/** Append a manual item to its section (creating the section if absent), giving
 *  it the next order. Shared by the free-text and structured add-entry paths. */
function appendManualItem(cv: CanonicalCv, sectionType: CvSectionType, item: CvItem): CanonicalCv {
  const existing = cv.sections.find((s) => s.type === sectionType);
  if (existing) {
    const maxOrder = existing.items.reduce((m, it) => Math.max(m, it.order), -1);
    return mapSection(cv, existing.id, (s) => ({
      ...s,
      items: [...s.items, { ...item, order: maxOrder + 1 }],
    }));
  }

  const newSection: CvSection = {
    id: sectionType,
    type: sectionType,
    title: sectionTitle(cv.display.locale, sectionType),
    visible: true,
    order: DEFAULT_SECTION_ORDER[sectionType],
    items: [{ ...item, order: 0 }],
  };
  return { ...cv, sections: [...cv.sections, newSection] };
}

/** Fields for a structured (citation-style) manual entry. Only `title` is
 *  required; the rest are optional and omitted from the CSL when blank. */
export interface ManualEntryFields {
  /** CSL type (e.g. "article-journal", "paper-conference", "chapter"). */
  type?: string;
  title: string;
  /** Authors, one per line or separated by ";" — ideally "Family, Given". */
  authors?: string;
  /** Journal / conference / publisher (CSL container-title). */
  venue?: string;
  year?: number | string;
  doi?: string;
  url?: string;
}

/** Split an authors string ("Smith, J; Doe, A") into CSL names (one per
 *  line/semicolon), reusing the OpenAlex name splitter (handles CJK + commas). */
function parseAuthors(raw: string | undefined): CslName[] {
  return (raw ?? "")
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map(toCslName);
}

/**
 * Build a CSL-JSON item from structured manual fields, so the entry renders
 * through the SAME citeproc pipeline (and chosen citation style) as imported
 * works — no per-entry formatting. Returns null when the title is blank.
 */
export function buildManualCsl(id: string, fields: ManualEntryFields): CslItem | null {
  const title = fields.title.trim();
  if (!title) return null;

  const csl: CslItem = {
    id,
    type: fields.type?.trim() || "article-journal",
    title,
  };
  const authors = parseAuthors(fields.authors);
  if (authors.length) csl.author = authors;

  const year = typeof fields.year === "string" ? parseInt(fields.year, 10) : fields.year;
  if (typeof year === "number" && Number.isFinite(year)) {
    csl.issued = { "date-parts": [[year]] };
  }
  const venue = fields.venue?.trim();
  if (venue) csl["container-title"] = venue;

  // The editor offers a single "DOI or URL" field: a value that looks like a
  // DOI becomes a DOI (+ doi.org URL); anything else is kept as a plain URL.
  const rawDoi = (fields.doi ?? "").trim();
  if (rawDoi) {
    const stripped = bareDoi(rawDoi);
    if (/^10\.\d+\/\S+$/.test(stripped)) {
      csl.DOI = stripped;
      csl.URL = `https://doi.org/${stripped}`;
    } else {
      csl.URL = rawDoi;
    }
  } else if (fields.url?.trim()) {
    csl.URL = fields.url.trim();
  }
  return csl;
}

/**
 * Printed-name variants for a USER-ASSERTED self author on a manual entry, so
 * the highlighter can wrap the right substring in any citation style. Delegates
 * to the shared {@link nameVariants} (raw input + family name + both orders) —
 * the same helper the claim flow uses for a "claimed" author, so manual and
 * claimed self-works highlight identically.
 */
export function manualSelfNameVariants(rawName: string): string[] {
  return nameVariants(rawName);
}

/** Options for {@link addStructuredEntry}. */
export interface StructuredEntryOptions {
  /**
   * The author name (as typed in the form) that IS the account holder. When set,
   * the entry is marked `authoredBySelf` with `matchBasis: "claimed"` — the same
   * user-asserted basis as the claim-by-DOI flow (NEVER an automatic name match;
   * the user ticked "this is my work" and chose which author they are) — and the
   * self-name highlight applies to it like any imported work.
   */
  selfAuthorName?: string;
}

/**
 * Add a STRUCTURED manual entry to the section of the given type. Builds a CSL
 * item (rendered via citeproc, consistent with the chosen style) rather than a
 * free-text string. Preserved across re-sync like every manual item. No-op when
 * the title is blank.
 */
export function addStructuredEntry(
  cv: CanonicalCv,
  sectionType: CvSectionType,
  fields: ManualEntryFields,
  id: string,
  opts: StructuredEntryOptions = {},
): CanonicalCv {
  const csl = buildManualCsl(id, fields);
  if (!csl) return cv;

  const selfName = opts.selfAuthorName?.trim();
  const authoredBySelf = Boolean(selfName);
  const year = typeof fields.year === "string" ? parseInt(fields.year, 10) : fields.year;
  return appendManualItem(cv, sectionType, {
    id,
    source: "manual",
    sourceId: "manual",
    csl,
    included: true,
    notMine: false,
    order: 0,
    authoredBySelf,
    selfNameVariants: selfName ? manualSelfNameVariants(selfName) : [],
    meta: {
      year: typeof year === "number" && Number.isFinite(year) ? year : undefined,
      type: csl.type,
      doi: csl.DOI,
      matchBasis: authoredBySelf ? "claimed" : undefined,
    },
  });
}

/**
 * Append a DOI-claimed work (built by `buildClaimedItem` from OpenAlex data) to
 * the right section — Preprints if it's a preprint, else Publications — creating
 * the section if needed. The metadata is source-driven; only ownership is asserted.
 */
export function addClaimedWork(cv: CanonicalCv, item: CvItem, isPreprint: boolean): CanonicalCv {
  return appendManualItem(cv, isPreprint ? "preprints" : "publications", item);
}

/**
 * Whether the CV already contains a work with the given OpenAlex id or DOI, so
 * the "add by DOI" flow can refuse a duplicate rather than list it twice.
 */
export function cvHasWork(cv: CanonicalCv, opts: { id?: string; doi?: string }): boolean {
  const doi = opts.doi?.toLowerCase();
  return cv.sections.some((s) =>
    s.items.some(
      (it) =>
        (opts.id !== undefined && it.id === opts.id) ||
        (doi !== undefined &&
          (it.csl?.DOI?.toLowerCase() === doi || it.meta.doi?.toLowerCase() === doi)),
    ),
  );
}
