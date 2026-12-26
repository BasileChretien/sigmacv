/** Reads of PUBLISHED CVs: the public page, OAI-PMH records and sets, the sitemap. */
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { harvestRecord } from "@/lib/cv/oaiState";
import { projectCvForPublic } from "@/lib/cv/publicProjection";
import {
  MIN_SET_MEMBERS,
  countListedCvsByRor,
  openAffiliationSets,
  trustedInstitutionNames,
} from "@/lib/cv/listed";
import { provenanceLedger, type ProvenanceLedger } from "@/lib/cv/provenanceLedger";
import { resolveCoauthorCvs, type CoauthorCvLink } from "@/lib/cv/coauthorLinks";
import { safeParseCanonicalCv, type CanonicalCv } from "@/lib/canonical/schema";
import { rorSetSpec, type ListPosition, type OaiRecordInput, type OaiSet } from "@/lib/oai/oai";
import { publicRecentAdditions, safeParseSyncReport, type RecentAddition } from "./syncReport";

/**
 * Load a published CV by slug (null if not found or unpublished). READ-ONLY:
 * freshness of the "living" page is owned by the scheduled re-sync job
 * (src/lib/cv/resync.ts via /api/internal/resync), not by public GETs.
 */
export async function getPublicCv(slug: string): Promise<CanonicalCv | null> {
  const row = await prisma.cv.findUnique({ where: { publicSlug: slug } });
  if (!row || !row.published) return null;
  const parsed = safeParseCanonicalCv(row.document);
  if (!parsed.success) return null;
  // Public projection: strip personal fields + opt-in-gated contact details.
  return projectCvForPublic(parsed.data);
}

/** Like getPublicCv, but also returns the indexing opt-in for robots/JSON-LD,
 *  and (when `resolveCoauthors`) the co-authors who have their OWN published,
 *  indexable SigmaCV CV — resolved from the UNPROJECTED document (the projection
 *  strips the raw co-author ORCID list) for the public JSON-LD `knows` graph.
 *  Only the page route asks for this; the OG-card path leaves it off to skip the
 *  extra query. */
export async function getPublicCvForPage(
  slug: string,
  opts?: { resolveCoauthors?: boolean },
): Promise<{
  cv: CanonicalCv;
  indexable: boolean;
  coauthorCvs: CoauthorCvLink[];
  recentlyAdded: RecentAddition[];
  /** The provenance ledger of the STORED document (computed before projection —
   *  the projection strips the attribution/review signals it counts). Rendered
   *  by the footer only when the owner opted in (`display.showProvenance`). */
  provenanceLedger: ProvenanceLedger;
} | null> {
  const row = await prisma.cv.findUnique({ where: { publicSlug: slug } });
  if (!row || !row.published) return null;
  const parsed = safeParseCanonicalCv(row.document);
  if (!parsed.success) return null;
  const cv = projectCvForPublic(parsed.data);
  const coauthorCvs = opts?.resolveCoauthors ? await resolveCoauthorCvs(parsed.data) : [];
  // The most recent sync's confirmed, still-visible additions → the public
  // "What's new" strip. From the persisted last-sync report, cross-checked against
  // the projected (visible) CV so a since-hidden work is never advertised.
  const recentlyAdded = publicRecentAdditions(safeParseSyncReport(row.lastSyncReport), cv);
  return {
    cv,
    indexable: row.publicIndexable,
    coauthorCvs,
    recentlyAdded,
    provenanceLedger: provenanceLedger(parsed.data),
  };
}

/** One second, the repository's datestamp granularity: an inclusive `until`
 *  second selects every row stamped before the next one. */
const DATESTAMP_GRANULARITY_MS = 1000;

/** A page of OAI CV records and where the next page starts. */
export interface PublicCvRecordPage {
  records: OaiRecordInput[];
  /** Where the next page starts — after the id of the last row this page
   *  read (corrupt rows included), or at the next offset for a harvest begun
   *  with an offset — or null when no row follows it. */
  next: ListPosition | null;
}

/**
 * Indexable published CVs for OAI-PMH harvesting — a page of {slug, datestamp,
 * public-projected cv, set membership}. Gated on `publicIndexable` (the same
 * discovery opt-in the sitemap uses). With `set` (a bare ROR id), ONLY the CVs
 * that opted into the affiliation listing under that id match — never a CV that
 * merely carries the affiliation. Ordered by row id and resumed AFTER the last
 * id read (`after`), so a CV that leaves or joins the list between two pages
 * shifts nothing and no slug can stall the list; `offset` serves the tokens
 * issued before that, in the slug order they were cut from. The datestamp
 * is `publicChangedAt` — when what the endpoint serves for the CV last changed
 * (`oaiState.ts`), not when the row was last written — and `from`/`until`
 * (both inclusive, to the second) filter on it. One row past the page is read
 * to tell whether another page follows. Unparseable rows are skipped.
 */
export async function listPublicCvRecords(opts: {
  limit: number;
  after?: string;
  offset?: number;
  from?: Date;
  until?: Date;
  set?: string;
}): Promise<PublicCvRecordPage> {
  // A set below the floor is not published: no live record is listed in it
  // (its deleted records still are — `oaiHarvest.ts`).
  if (opts.set && !(await openAffiliationSets([opts.set])).has(opts.set)) {
    return { records: [], next: null };
  }
  const where: Prisma.CvWhereInput = {
    published: true,
    publicIndexable: true,
    publicSlug: { not: null },
    ...(opts.after === undefined ? {} : { id: { gt: opts.after } }),
  };
  if (opts.set) {
    where.listUnderAffiliation = true;
    where.currentRorId = opts.set;
  }
  if (opts.from || opts.until) {
    where.publicChangedAt = {
      ...(opts.from ? { gte: opts.from } : {}),
      ...(opts.until ? { lt: new Date(opts.until.getTime() + DATESTAMP_GRANULARITY_MS) } : {}),
    };
  }
  const rows = await prisma.cv.findMany({
    where,
    select: {
      id: true,
      published: true,
      publicIndexable: true,
      publicSlug: true,
      publicChangedAt: true,
      document: true,
      listUnderAffiliation: true,
      currentRorId: true,
    },
    // By id (unique, short): the cursor. A harvest begun with an offset token
    // keeps the slug order that token was cut from, to its end.
    orderBy: opts.offset === undefined ? { id: "asc" } : { publicSlug: "asc" },
    take: opts.limit + 1,
    ...(opts.offset ? { skip: opts.offset } : {}),
  });
  const page = rows.slice(0, opts.limit);
  const open = opts.set
    ? new Set([opts.set])
    : await openAffiliationSets(page.flatMap((row) => setKey(row)));
  const records: OaiRecordInput[] = [];
  for (const row of page) {
    const parsed = safeParseCanonicalCv(row.document);
    const record = harvestRecord(row, parsed.success ? parsed.data : null, row.publicChangedAt);
    if (record) records.push(withinFloor(record, row, open));
  }
  if (rows.length <= opts.limit) return { records, next: null };
  // `limit` ≥ 1, so when a row follows the page the page has a last row.
  const next: ListPosition =
    opts.offset === undefined
      ? { after: page[page.length - 1]!.id }
      : { offset: opts.offset + page.length };
  return { records, next };
}

/** A single OAI record by slug (published + indexable), or null. */
export async function getPublicCvRecord(slug: string): Promise<OaiRecordInput | null> {
  const row = await prisma.cv.findUnique({ where: { publicSlug: slug } });
  if (!row) return null;
  const parsed = safeParseCanonicalCv(row.document);
  const record = harvestRecord(row, parsed.success ? parsed.data : null, row.publicChangedAt);
  if (!record?.setSpec) return record;
  return withinFloor(record, row, await openAffiliationSets(setKey(row)));
}

/** The set key of a row that is listed under one (zero or one id). */
function setKey(row: { listUnderAffiliation: boolean; currentRorId: string | null }): string[] {
  return row.listUnderAffiliation && row.currentRorId ? [row.currentRorId] : [];
}

/**
 * A record as the endpoint serves it under the set floor: its header names its
 * set only while that set is open (`MIN_SET_MEMBERS` listed researchers);
 * below, the record is served without it, as for a CV that never opted in.
 */
function withinFloor(
  record: OaiRecordInput,
  row: { currentRorId: string | null },
  open: ReadonlySet<string>,
): OaiRecordInput {
  return record.setSpec && !(row.currentRorId && open.has(row.currentRorId))
    ? { ...record, setSpec: undefined }
    : record;
}

/** Bound on the number of affiliation sets ListSets enumerates (one per
 *  distinct institution with an opted-in researcher — far above any near-term
 *  scale, and a hard ceiling on the query). */
const MAX_AFFILIATION_SETS = 5_000;

/**
 * The OAI-PMH `ror:<id>` sets: one per distinct current-affiliation ROR id
 * among the CVs that are published, indexable AND opted into the affiliation
 * listing, and only once at least `MIN_SET_MEMBERS` of them are (a smaller
 * set would name its members; `listed.ts`). The `listUnderAffiliation` filter
 * is the consent gate — a set must contain only researchers who chose to be
 * listed, so an institution with researchers on SigmaCV but no opt-in has no
 * set at all. The set name is the
 * institution's TRUSTED name — ROR's own record in the `Institution` table,
 * never anything from a CV (an owner controls a manual position's text) — and
 * falls back to the id; it is labelled as a self-declared affiliation by the
 * response builder, never as institutional output.
 */
export async function listAffiliationSets(): Promise<OaiSet[]> {
  // One grouped count under the consent gate — one small denormalised column,
  // never the documents (an unauthenticated verb must not load every opted-in
  // CV), and never `currentAffiliationName`.
  const counts = await countListedCvsByRor();
  const rorIds = [...counts]
    .filter(([, members]) => members >= MIN_SET_MEMBERS)
    .map(([rorId]) => rorId)
    .sort()
    .slice(0, MAX_AFFILIATION_SETS);
  const names = await trustedInstitutionNames(rorIds);
  return rorIds.map((rorId) => ({
    spec: rorSetSpec(rorId),
    rorId,
    name: names.get(rorId) ?? `ROR ${rorId}`,
  }));
}

/** Public slugs that the owner has opted into search-engine indexing — for the
 *  sitemap. Empty if none; never includes unpublished or non-indexable pages. */
export async function listIndexablePublicSlugs(): Promise<string[]> {
  const rows = await prisma.cv.findMany({
    where: { published: true, publicIndexable: true, publicSlug: { not: null } },
    select: { publicSlug: true },
    // Bound the sitemap so it can never grow into an unbounded scan/response as
    // the number of indexable public pages grows (well above any near-term scale).
    take: 50_000,
  });
  return rows.map((r) => r.publicSlug).filter((s): s is string => typeof s === "string");
}
