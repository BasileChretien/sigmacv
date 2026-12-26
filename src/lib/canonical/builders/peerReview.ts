/** Peer Review section (ORCID per-venue counts, Crossref open reviews). */

import type { CvItem, CvSection } from "../schema";
import { nameVariants } from "../nameVariants";
import type { CslItem } from "@/types/csl";
import type { OrcidPeerReviewGroup } from "@/lib/orcid/client";
import type { CrossrefPeerReview } from "@/lib/crossref/client";
import { carriedEnrichmentMeta, carriedCitationOverrides } from "./carryOver";
import { normInstitution, reindexItems, makeEntryItem } from "./entryItem";

/** Stable item id for a Crossref open peer review (keyed by its DOI). */
function peerReviewItemId(doi: string): string {
  return `peer-review:crossref:${doi.replace(/[^a-z0-9]+/gi, "-")}`;
}

/**
 * A DOI-bearing open peer review as a CITATION item, so it renders through
 * citeproc like every other cited output (CSL type "article": every style
 * prints it plainly, whereas "review" needs a `reviewed-title` some styles
 * then require). The reviewer's name as deposited (matched by ORCID) is the CSL
 * author, which also drives the identifier-based self-highlight; without a
 * deposited name the entry has no author and no highlight — never a name guess.
 * Curation (hide / not-mine / order / reviewed) is carried from `prev` exactly
 * like the works path.
 */
function makePeerReviewItem(
  r: CrossrefPeerReview,
  prev: CvItem | undefined,
  order: number,
  now: string,
): CvItem {
  const id = peerReviewItemId(r.doi);
  const reviewer = r.reviewer;
  const printed = reviewer ? [reviewer.given, reviewer.family].filter(Boolean).join(" ") : "";
  const csl: CslItem = {
    id,
    type: "article",
    title: r.title ?? `Peer review (${r.doi})`,
    DOI: r.doi,
  };
  if (reviewer && (reviewer.given || reviewer.family)) csl.author = [{ ...reviewer }];
  if (r.venue) csl["container-title"] = r.venue;
  if (r.year) csl.issued = { "date-parts": [[r.year]] };
  if (r.url) csl.URL = r.url;
  const meta: CvItem["meta"] = { doi: r.doi, lastVerifiedAt: now };
  if (r.year) meta.year = r.year;
  if (r.reviewOf) meta.reviewOf = r.reviewOf;
  // The owner's year / venue edits, plus the DOI-keyed bounded enrichment results
  // (retraction flag + OpenCitations count and their sentinels reach a
  // DOI-bearing citation item in any section). No fresh retraction signal here,
  // so a carried `retracted: true` is kept as-is.
  Object.assign(
    meta,
    carriedCitationOverrides(prev),
    carriedEnrichmentMeta(prev),
    prev?.meta.retracted === true ? { retracted: true } : {},
  );
  return {
    id,
    source: "crossref",
    sourceId: r.doi,
    csl,
    included: prev?.included ?? true,
    notMine: prev?.notMine ?? false,
    notMineAssertedAt: prev?.notMineAssertedAt,
    notMineReason: prev?.notMineReason,
    featured: prev?.featured,
    reviewedAt: prev?.reviewedAt,
    order: prev?.order ?? order,
    // ORCID-matched by the publisher's deposit: the account holder IS the reviewer.
    authoredBySelf: true,
    selfNameVariants: printed ? nameVariants(printed) : [],
    meta,
  };
}

/** Peer-review section: one entry per journal with a review count (ORCID),
 *  labelled by the resolved JOURNAL name (falls back to the convening
 *  org/publisher) — PLUS one citation entry per DOI-bearing open review Crossref
 *  registered against the ORCID, de-duplicated by DOI (within the list, and
 *  against `excludeDois`: the OpenAlex works, which also index Crossref
 *  peer-review records, so a review never lists twice). */
export function buildPeerReviewSection(
  groups: OrcidPeerReviewGroup[],
  reviews: CrossrefPeerReview[],
  excludeDois: ReadonlySet<string>,
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
): CvSection | null {
  const items: CvItem[] = [];
  let rank = 0;
  const seenDois = new Set<string>(excludeDois);
  const sorted = [...reviews].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  for (const r of sorted) {
    if (seenDois.has(r.doi)) continue;
    seenDois.add(r.doi);
    items.push(makePeerReviewItem(r, prevItems.get(peerReviewItemId(r.doi)), rank++, now));
  }
  const seenIds = new Map<string, number>();
  for (const g of groups) {
    const label = g.journal ?? g.organization;
    // Stable id keyed by ISSN when available, else the label.
    const key = g.issn ?? normInstitution(label);
    let id = `peer-review:orcid:${key.replace(/[^a-z0-9]+/g, "-")}`;
    // Disambiguate two ISSN-less venues that normalize to the same label, so the
    // second's curation isn't lost to an id collision with the first.
    const dupe = seenIds.get(id) ?? 0;
    seenIds.set(id, dupe + 1);
    if (dupe > 0) id = `${id}-${dupe}`;
    const text = `${label} — ${g.count} review${g.count === 1 ? "" : "s"}`;
    items.push(
      makeEntryItem(id, "orcid", "peer-review", text, prevItems.get(id), rank++, undefined, {
        lastVerifiedAt: now,
      }),
    );
  }
  for (const m of manual) {
    items.push({ ...m, order: prevItems.get(m.id)?.order ?? rank++ });
  }
  if (items.length === 0) return null;
  return {
    id: "peer-review",
    type: "peer-review",
    title: "Peer Review",
    visible: true,
    order: 7,
    items: reindexItems(items),
  };
}
