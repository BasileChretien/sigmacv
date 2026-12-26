/** Grants section (ORCID, Crossref, national funders). */

import type { CvItem, CvSection } from "../schema";
import type { OpenAlexWork } from "@/lib/openalex/types";
import type { OrcidFunding } from "@/lib/orcid/client";
import type { CrossrefGrant } from "@/lib/crossref/client";
import type { FunderGrant } from "@/lib/grants/match";
import { reindexItems, makeEntryItem, grantYears } from "./entryItem";
import { normalizeOpenAlexFunderId } from "./workFunders";

function formatFundingText(f: OrcidFunding): string {
  const label = f.organization ? `${f.title}, ${f.organization}` : f.title;
  const yrs = grantYears(f.startYear, f.endYear);
  return yrs ? `${label} ${yrs}` : label;
}

/**
 * Index OpenAlex paper-level `awards[]` by award number (lower-cased) so a
 * person-attributed ORCID funding lacking a disambiguated identifier can borrow
 * the matching OpenAlex funder id/name. OpenAlex awards are NOT a standalone
 * source (they're often co-authors' funding) — only used to attach identifiers
 * to a grant the user already asserted via ORCID.
 */
export function indexFundersByAward(
  works: OpenAlexWork[],
): Map<string, { funderId?: string; funderName?: string }> {
  const out = new Map<string, { funderId?: string; funderName?: string }>();
  for (const w of works) {
    for (const a of w.awards ?? []) {
      const award = a.funder_award_id?.trim().toLowerCase();
      if (!award || out.has(award)) continue;
      out.set(award, {
        // Canonical OpenAlex URL form (OpenAlex returns the URL, but the bare
        // "F…" form appears in filters and older payloads) — the same
        // normalisation `meta.funders` uses, so a grant that borrows this id
        // and the works' own funder ids agree byte-for-byte.
        funderId: normalizeOpenAlexFunderId(a.funder_id),
        funderName: a.funder_display_name ?? undefined,
      });
    }
  }
  return out;
}

/**
 * Resolve the interoperable funder identifiers for one ORCID funding record.
 * ORCID's own disambiguated-organization id + org name + award number are
 * authoritative; an OpenAlex `awards[]` match (by award number) fills only the
 * funder id/name that ORCID didn't carry. Never invents an identifier.
 */
export function resolveFunderIds(
  f: OrcidFunding,
  fundersByAward: Map<string, { funderId?: string; funderName?: string }>,
): { funderId?: string; funderName?: string; awardId?: string } {
  const oa = f.awardId ? fundersByAward.get(f.awardId.trim().toLowerCase()) : undefined;
  return {
    funderId: f.funderId ?? oa?.funderId,
    funderName: f.organization ?? oa?.funderName,
    awardId: f.awardId,
  };
}

/**
 * Grants & funding from the user's OWN ORCID funding records (person-attributed),
 * NOT OpenAlex paper-level awards (which are often co-authors'). Funder/award
 * identifiers come from ORCID's disambiguated organization + external ids, with
 * OpenAlex `awards[]` (matched by award number) filling a missing funder id only.
 * Manual entries are carried over.
 */
/** "<title>, <funder> (<years>)" for a Crossref Grant Linking System grant. */
function formatCrossrefGrantText(g: CrossrefGrant): string {
  const label = g.funderName ? `${g.title}, ${g.funderName}` : g.title;
  const yrs = grantYears(g.startYear, g.endYear);
  return yrs ? `${label} ${yrs}` : label;
}

/** "<title>, <funder> (<years>)" for a national-funder (UKRI/NIH/NSF) grant. */
function formatFunderGrantText(g: FunderGrant): string {
  const label = g.funder ? `${g.title}, ${g.funder}` : g.title;
  const yrs = grantYears(g.startYear, g.endYear);
  return yrs ? `${label} ${yrs}` : label;
}

/**
 * Grants & Funding. Three signals merge here:
 *  - ORCID funding records (person-attributed) — the primary, auto-included set;
 *  - Crossref Grant Linking System grants (ORCID-matched) — auto-included,
 *    deduped against an ORCID funding the user already has (by award number);
 *  - national funder grants (UKRI/NIH/NSF), matched by NAME + organization — added
 *    as REVIEW CANDIDATES (hidden by default, `meta.reviewFlag = "name-matched"`),
 *    never auto-included because there is no identifier match.
 * Manual entries are carried over.
 */
export function buildGrantsSection(
  fundings: OrcidFunding[],
  crossrefGrants: CrossrefGrant[],
  nationalGrants: FunderGrant[],
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
  fundersByAward: Map<string, { funderId?: string; funderName?: string }>,
): CvSection | null {
  const items: CvItem[] = [];
  let rank = 0;
  const seenAwards = new Set<string>();
  const sorted = [...fundings].sort((a, b) => (b.startYear ?? 0) - (a.startYear ?? 0));
  for (const f of sorted) {
    if (f.awardId) seenAwards.add(f.awardId.trim().toLowerCase());
    const id = `grant:orcid:${f.putCode}`;
    const funder = resolveFunderIds(f, fundersByAward);
    items.push(
      makeEntryItem(
        id,
        "orcid",
        f.putCode,
        formatFundingText(f),
        prevItems.get(id),
        rank++,
        f.startYear,
        {
          lastVerifiedAt: now,
          funderId: funder.funderId,
          funderName: funder.funderName,
          awardId: funder.awardId,
        },
      ),
    );
  }
  const crSorted = [...crossrefGrants].sort((a, b) => (b.startYear ?? 0) - (a.startYear ?? 0));
  for (const g of crSorted) {
    if (g.award && seenAwards.has(g.award.trim().toLowerCase())) continue; // ORCID already has it
    const id = `grant:crossref:${g.doi.replace(/[^a-z0-9]+/gi, "-")}`;
    items.push(
      makeEntryItem(
        id,
        "crossref",
        g.doi,
        formatCrossrefGrantText(g),
        prevItems.get(id),
        rank++,
        g.startYear,
        {
          lastVerifiedAt: now,
          funderId: g.funderId,
          funderName: g.funderName,
          awardId: g.award,
        },
      ),
    );
  }
  const natSorted = [...nationalGrants].sort((a, b) => (b.startYear ?? 0) - (a.startYear ?? 0));
  for (const g of natSorted) {
    const id = `grant:${g.source}:${g.externalId.replace(/[^a-z0-9]+/gi, "-")}`;
    const prev = prevItems.get(id);
    const it = makeEntryItem(
      id,
      g.source,
      g.externalId,
      formatFunderGrantText(g),
      prev,
      rank++,
      g.startYear,
      {
        lastVerifiedAt: now,
        funderName: g.funder,
        awardId: g.externalId,
      },
    );
    // NAME+org match → review candidate: hidden by default, flagged for review.
    items.push({
      ...it,
      included: prev?.included ?? false,
      meta: { ...it.meta, reviewFlag: "name-matched" },
    });
  }
  for (const m of manual) {
    items.push({ ...m, order: prevItems.get(m.id)?.order ?? rank++ });
  }

  if (items.length === 0) return null;
  return {
    id: "grants",
    type: "grants",
    title: "Grants & Funding",
    visible: true,
    order: 8,
    items: reindexItems(items),
  };
}
