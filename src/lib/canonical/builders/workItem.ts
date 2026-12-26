/** One OpenAlex work as a CV item. */

import type { CvItem, ReviewFlag } from "../schema";
import { workTopDecile } from "@/lib/openalex/deriveMetrics";
import type { CslItem } from "@/types/csl";
import { shortId, type OpenAlexWork } from "@/lib/openalex/types";
import { carriedEnrichmentMeta, carriedCitationOverrides } from "./carryOver";
import { isPeerReviewed } from "./workRouting";
import {
  reviewFlagFor,
  selfWorkInstitutions,
  selfWorkCountries,
  authorRoleLabel,
  makeSelfMatcher,
  selfNameVariants,
  collectCoauthorOrcids,
} from "./authorship";
import { workFunders } from "./workFunders";

/**
 * Reuse license of a work, from OpenAlex's `primary_location.license`, falling
 * back to `best_oa_location.license` (a work can be closed at its primary
 * location but openly licensed via an OA copy). Undefined when neither carries one.
 */
function workLicense(work: OpenAlexWork): string | undefined {
  return work.primary_location?.license ?? work.best_oa_location?.license ?? undefined;
}

/**
 * Bare PubMed id from OpenAlex `ids.pmid`, which is a URL
 * ("https://pubmed.ncbi.nlm.nih.gov/12345678"). Returns just the numeric id, or
 * undefined when absent / not numeric.
 */
function workPmid(work: OpenAlexWork): string | undefined {
  const pmid = work.ids?.pmid;
  if (!pmid) return undefined;
  const m = /(\d+)\/?$/.exec(pmid.trim());
  return m ? m[1] : undefined;
}

/**
 * The work's primary topic reduced to FIELD + DOMAIN display names, or undefined
 * when OpenAlex carries neither (older/unclassified works). Stored on the item for
 * the misattribution heuristic's cross-domain check; never invented.
 */
function workTopic(work: OpenAlexWork): { field?: string; domain?: string } | undefined {
  const field = work.primary_topic?.field?.display_name?.trim() || undefined;
  const domain = work.primary_topic?.domain?.display_name?.trim() || undefined;
  return field || domain ? { field, domain } : undefined;
}

/**
 * Open-access full-text URL for a work (OpenAlex `open_access.oa_url`): a direct
 * link to the freely-readable version, surfaced under the entry on the public page.
 * Only kept for an OA work with an http(s) URL within bounds (the render layer
 * re-validates via `safeHref`); undefined otherwise. Never invented.
 */
export function workOaUrl(work: OpenAlexWork): string | undefined {
  if (!work.open_access?.is_oa) return undefined;
  const url = work.open_access.oa_url?.trim();
  if (!url) return undefined;
  return /^https?:\/\//i.test(url) && url.length <= 2048 ? url : undefined;
}

export function dedupeWorks(works: OpenAlexWork[]): OpenAlexWork[] {
  const seen = new Set<string>();
  const out: OpenAlexWork[] = [];
  for (const w of works) {
    const id = shortId(w.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(w);
  }
  return out;
}

/** Newest first, then by title for stable ordering. */
export function byRecency(a: OpenAlexWork, b: OpenAlexWork): number {
  const ya = a.publication_year ?? 0;
  const yb = b.publication_year ?? 0;
  if (yb !== ya) return yb - ya;
  return (a.title ?? "").localeCompare(b.title ?? "");
}

interface WorkItemOptions {
  /** Pre-computed CSL (callers already need `csl.id`/`csl.DOI`). */
  csl: CslItem;
  /** Prior curation for this work (preserves included / "not mine" / order). */
  prev?: CvItem;
  /** Order to assign when there is no prior curation. */
  order: number;
  /** `included` when there is no prior curation (review candidates start hidden). */
  defaultIncluded: boolean;
  /**
   * Forced `meta.reviewFlag` (review candidates). When omitted the orcid-conflict
   * heuristic applies (an own work whose authorship lists a different ORCID).
   */
  reviewFlagOverride?: ReviewFlag;
  /**
   * Forced `meta.peerReviewed`, used when ORCID's work type reclassifies where a
   * work lands: `true` for a publication-type rescue (journal-article /
   * conference-paper), `false` for an "Other Research Outputs" item. Omitted
   * (undefined) keeps the source heuristic `isPeerReviewed(work)`.
   */
  peerReviewedOverride?: boolean;
  /**
   * Short OpenAlex ids ("W…") of the owner's own works in THIS sync, so a work's
   * `referenced_works` can be counted as self-references (`meta.selfRefs`).
   * Omitted → no reference counts are stored.
   */
  ownWorkIds?: ReadonlySet<string>;
}

const MAX_COUNTRIES = 50;

/**
 * Distinct ISO-3166 alpha-2 country codes across the work's authorships,
 * uppercased, deduped, capped at {@link MAX_COUNTRIES}; undefined when OpenAlex
 * carried none. Defensive: ignores non-string / non-2-letter entries.
 */
function workCountries(work: OpenAlexWork): string[] | undefined {
  const seen = new Set<string>();
  for (const a of work.authorships ?? []) {
    for (const c of Array.isArray(a.countries) ? a.countries : []) {
      if (typeof c !== "string") continue;
      const code = c.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code)) seen.add(code);
      if (seen.size >= MAX_COUNTRIES) return [...seen];
    }
  }
  return seen.size > 0 ? [...seen] : undefined;
}

/**
 * Reference counts for the work: how many works it cites (`referenced_works`
 * length) and how many of those are the owner's OWN works in this sync. Raw
 * per-work counts only — no rate is derived here. Empty when OpenAlex carried
 * no reference list or no own-id set was supplied.
 */
function workReferences(
  work: OpenAlexWork,
  ownWorkIds: ReadonlySet<string> | undefined,
): { refCount?: number; selfRefs?: number } {
  const refs = Array.isArray(work.referenced_works) ? work.referenced_works : undefined;
  if (!refs || !ownWorkIds) return {};
  let selfRefs = 0;
  for (const r of refs) if (typeof r === "string" && ownWorkIds.has(shortId(r))) selfRefs++;
  return { refCount: refs.length, selfRefs };
}

/**
 * Build a publication/preprint CvItem from one OpenAlex work. The metadata —
 * year, citations, FWCI, author position, peer-reviewed status — is entirely
 * source-driven (un-paddable). Shared by the primary author-id pull and the
 * ORCID-discovered review candidates so the two can never drift apart.
 */
export function buildWorkCvItem(
  work: OpenAlexWork,
  matcher: ReturnType<typeof makeSelfMatcher>,
  ownerOrcid: string,
  now: string,
  opts: WorkItemOptions,
): CvItem {
  const { matches, basisFor } = matcher;
  const { prev, order, defaultIncluded, reviewFlagOverride, peerReviewedOverride, ownWorkIds } =
    opts;
  // Persist a previously gap-filled abstract (Crossref) across re-sync: OpenAlex
  // rebuilds the CSL each sync WITHOUT an abstract for many works, so without this
  // carry the Crossref abstract pass would re-fetch the same works forever. OpenAlex's
  // own abstract (when present) always wins.
  const csl: CslItem =
    !opts.csl.abstract && prev?.csl?.abstract
      ? { ...opts.csl, abstract: prev.csl.abstract }
      : opts.csl;
  const selfIndex = (work.authorships ?? []).findIndex(matches);
  const selfAuth = selfIndex >= 0 ? work.authorships![selfIndex] : undefined;
  const authoredBySelf = Boolean(selfAuth);
  const coauthors = collectCoauthorOrcids(work, ownerOrcid);
  return {
    id: csl.id,
    source: "openalex",
    sourceId: work.id,
    csl,
    // Keep the user's earlier display + disambiguation decisions on re-sync, so a
    // re-pull never resurfaces a hidden or asserted-not-mine work.
    included: prev?.included ?? defaultIncluded,
    notMine: prev?.notMine ?? false,
    notMineAssertedAt: prev?.notMineAssertedAt,
    notMineReason: prev?.notMineReason,
    // "Selected / featured" pin is a display choice — carry it across re-sync
    // (undefined ⇒ not pinned; the field is omitted from the stored item).
    featured: prev?.featured,
    // Review adjudication survives re-sync (see `reviewedAt` in schema.ts).
    reviewedAt: prev?.reviewedAt,
    order: prev ? prev.order : order,
    authoredBySelf,
    selfNameVariants: authoredBySelf ? selfNameVariants(work, matches) : [],
    meta: {
      // The bounded post-build enrichment results + rotation sentinels (iCite,
      // retraction check, OpenCitations, Software Heritage, Sciety, data links,
      // FORRT) and the owner's year / venue edits, all carried from the previous
      // item — see `BOUNDED_ENRICHMENT_KEYS` / `carriedCitationOverrides` for why.
      // Spread FIRST so a source-driven field below always wins where both exist.
      ...carriedEnrichmentMeta(prev),
      ...carriedCitationOverrides(prev),
      // The policy record is DOI-keyed: carried only while the DOI is unchanged,
      // so a corrected DOI is asked about afresh rather than keeping the old DOI's
      // policy through the pass's seven-day refresh window.
      ...(prev && prev.csl?.DOI?.trim().toLowerCase() !== csl.DOI?.trim().toLowerCase()
        ? {
            selfArchiving: undefined,
            selfArchivingCheckedAt: undefined,
            selfArchivingTriedAt: undefined,
            selfArchivingOpfAt: undefined,
            selfArchivingOpfIssn: undefined,
            // The repository copies are DOI-keyed too.
            repositoryCopies: undefined,
            repositoryCopiesCheckedAt: undefined,
            repositoryCopiesTriedAt: undefined,
          }
        : {}),
      year: work.publication_year ?? undefined,
      type: work.type ?? undefined,
      doi: csl.DOI,
      citedByCount: work.cited_by_count,
      // CRediT roles survive re-sync: a self-declaration is the user's own
      // assertion, and a Crossref-sourced set keeps the bounded enrichment from
      // re-fetching the same works every sync.
      creditRoles: prev?.meta.creditRoles,
      creditRolesSource: prev?.meta.creditRoles ? prev.meta.creditRolesSource : undefined,
      // Per-work field-normalized data, stored so the FWCI mean + top-10% share
      // recompute over the CURATED works (excluding "not mine"/hidden).
      fwci: typeof work.fwci === "number" ? work.fwci : undefined,
      topDecile: workTopDecile(work),
      // OpenAlex's own retraction flag — a SECOND signal, UNIONED with the carried
      // Crossref retraction enrichment: either source's `true` sticks, and a
      // fresh OpenAlex `false` never clears a flag Crossref set on a prior sync
      // (the enrichment only ever sets true, and skips already-flagged works).
      retracted: work.is_retracted === true || prev?.meta.retracted === true ? true : undefined,
      // Per-work assessment context stored for a later PR (no aggregate is computed
      // or displayed here): authorship countries + reference / self-reference counts.
      countries: workCountries(work),
      ...workReferences(work, ownWorkIds),
      // Funders acknowledged on the work (OpenAlex `awards[]`), stored per work for
      // a later funder join. Source-driven for a work OpenAlex returned: rebuilt
      // from `work` here, not from `prev` (a dropped award disappears). A work
      // the sync CARRIES instead (manual / DOI-claimed / orcid-doi candidates,
      // `carryOverUserItems`) never reaches this function and keeps its previous
      // `meta.funders` verbatim.
      funders: workFunders(work),
      oaStatus:
        work.open_access?.is_oa && work.open_access.oa_status
          ? work.open_access.oa_status
          : undefined,
      // OA determination (open/closed/unknown) for the honest OA-share denominator.
      oaIsOpen: typeof work.open_access?.is_oa === "boolean" ? work.open_access.is_oa : undefined,
      // Direct open-access full-text link (public-page "Full text" affordance).
      oaUrl: workOaUrl(work),
      // Reuse license + PubMed id (FAIR / open-science surfacing).
      license: workLicense(work),
      // OpenAlex's PMID wins; else keep one Europe PMC back-filled on a prior sync.
      pmid: workPmid(work) ?? prev?.meta.pmid,
      // Per-item freshness: this work came from a live OpenAlex fetch.
      lastVerifiedAt: now,
      authorRole: authorRoleLabel(selfAuth),
      authorCount: work.authorships?.length,
      // 1-based position of the account holder among the authors (authorship
      // table) + corresponding flag.
      authorPosition: authoredBySelf ? selfIndex + 1 : undefined,
      isCorresponding: selfAuth?.is_corresponding === true ? true : undefined,
      // Co-author ORCIDs (identifier-only) for the public JSON-LD `knows` graph;
      // omitted when none of the co-authors carry an ORCID.
      coauthorOrcids: coauthors.length ? coauthors : undefined,
      // Which identifier made the self-match (ORCID > OpenAlex id). Recorded so
      // the disambiguation-error study can stratify errors by match strength.
      matchBasis: selfAuth ? (basisFor(selfAuth) ?? undefined) : undefined,
      peerReviewed: peerReviewedOverride ?? isPeerReviewed(work),
      // Primary research field/domain — denormalized for the misattribution
      // heuristic (cross-domain check); see annotateMisattribution.
      topic: workTopic(work),
      // ROR ids of the user's affiliation on THIS paper — for the misattribution
      // affiliation check; only set for own works that carry a ROR'd institution.
      workInstitutions: authoredBySelf ? selfWorkInstitutions(selfAuth) : undefined,
      // The affiliation COUNTRY on this paper (own authorship) — the owner
      // worklist's statutory self-archiving line (`archiving/statutoryRights.ts`).
      workCountries: authoredBySelf ? selfWorkCountries(selfAuth) : undefined,
      reviewFlag:
        reviewFlagOverride ?? (authoredBySelf ? reviewFlagFor(selfAuth, ownerOrcid) : undefined),
    },
  };
}
