import { isProseSectionType, proseSectionHasContent } from "@/lib/canonical/schema";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { selectSections } from "@/lib/render/citationItems";
import { filterCvForView, parseViewFilters, viewFilterQuery, type ViewFilters } from "./viewFilter";

/**
 * One section of a published CV, shown on another website (`/p/<slug>/embed`).
 *
 * Pure. Reads the request (`section`, the public page's own `since` / `type` /
 * `oa` filters, an optional `limit`) and narrows the ALREADY PUBLIC-PROJECTED CV
 * to that one section, so the embed can only ever show what the public page
 * shows: hidden sections, hidden entries and the published view's exclusions are
 * gone before this runs. The narrowed CV then goes through the ordinary renderer
 * (`render/embed.ts`), so citations, ordering and the identifier-matched self
 * highlight are the page's own.
 */

/** Largest `limit` a request may ask for. */
export const EMBED_MAX_LIMIT = 50;

/** Section ids are a type (`publications`) or `statement:<n>:<m>`; anything else is refused. */
const SECTION_ID = /^[A-Za-z0-9:_.-]{1,200}$/;
const LIMIT = /^\d{1,3}$/;

/** What one embed shows. */
export interface EmbedRequest {
  sectionId: string;
  filters: ViewFilters;
  /** Cap on the Publications list (the same cap as "Selected publications"). */
  limit?: number;
}

/** The request in the query string, or null without a well-formed `section`. */
export function parseEmbedRequest(params: URLSearchParams): EmbedRequest | null {
  const sectionId = params.get("section");
  if (!sectionId || !SECTION_ID.test(sectionId)) return null;
  const rawLimit = params.get("limit") ?? "";
  const limit = LIMIT.test(rawLimit) ? Number(rawLimit) : 0;
  return {
    sectionId,
    filters: parseViewFilters(params),
    ...(limit >= 1 && limit <= EMBED_MAX_LIMIT ? { limit } : {}),
  };
}

/** A stable key for one embed of one CV (the render cache keys on it). */
export function embedVariantKey(request: EmbedRequest): string {
  return `${request.sectionId}${viewFilterQuery(request.filters)}&limit=${request.limit ?? ""}`;
}

/** The tighter of the owner's own cap and the one the embed asks for. */
function publicationsCap(own: number | undefined, asked: number | undefined): number | undefined {
  if (asked === undefined) return own;
  return own && own > 0 ? Math.min(own, asked) : asked;
}

/**
 * The public CV narrowed to the requested section, or null when that section is
 * not on the public page, or has nothing to show under the request's filters.
 * Every other section is hidden (not removed, so a narrative's references to
 * works elsewhere on the CV still resolve to their links), and the research
 * summary block is held to the header, which the embed does not render: an embed
 * never carries the header's figures.
 */
export function embedCv(cv: CanonicalCv, request: EmbedRequest): CanonicalCv | null {
  const target = cv.sections.find((s) => s.id === request.sectionId && s.visible);
  if (!target) return null;
  const narrowed = filterCvForView(
    {
      ...cv,
      sections: cv.sections.map((s) => (s.id === target.id ? s : { ...s, visible: false })),
      display: {
        ...cv.display,
        summaryBlockPosition: "header",
        publicationsLimit:
          target.type === "publications"
            ? publicationsCap(cv.display.publicationsLimit, request.limit)
            : cv.display.publicationsLimit,
      },
    },
    request.filters,
  );
  const listed = selectSections(narrowed).find((s) => s.section.id === target.id);
  /* v8 ignore next -- the target is visible, so selectSections always lists it */
  if (!listed) return null;
  const hasContent = isProseSectionType(listed.section.type)
    ? proseSectionHasContent(listed.section)
    : listed.items.length > 0;
  return hasContent ? narrowed : null;
}
