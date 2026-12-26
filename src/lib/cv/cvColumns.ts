/** The denormalised `Cv` columns every write derives from the document, and the
 *  publish flags a write reads to decide what the OAI endpoint serves. */
import { Prisma } from "@/generated/prisma/client";
import { currentAffiliation } from "@/lib/cv/publicJsonLd";
import { computeCvAggregates } from "@/lib/institutions/cvAggregates";
import type { CanonicalCv } from "@/lib/canonical/schema";

/**
 * The denormalised `Cv.currentRorId` column: the bare ROR id of the owner's
 * first VISIBLE current position (the same rule as the public JSON-LD
 * affiliation), or null. Rewritten from the document on EVERY write — save,
 * sync/resync and publish-state change — so it can never go stale: it is the
 * key of the OAI-PMH `ror:<id>` set an opted-in CV is listed under, and a CV
 * whose current position disappears must drop out of the set at once.
 */
export function currentRorKey(cv: CanonicalCv): string | null {
  return currentAffiliation(cv)?.rorId ?? null;
}

/** The canonical institution name written beside {@link currentRorKey}: the
 *  `ListSets` set name, chosen deterministically across every opted-in CV. */
export function affiliationSetName(cv: CanonicalCv): string | null {
  return currentAffiliation(cv)?.setName ?? null;
}

/**
 * The `Cv.institutionAggregates` column: the counts-only aggregate of the works
 * the public page lists (`computeCvAggregates`), written beside
 * {@link currentRorKey} at EVERY write — sync, save and publish-state change —
 * so the column follows the document and the institution page never sums a
 * stale figure. A row with no parseable document gets a database null, which
 * the page counts as "not yet computed".
 */
export function aggregatesColumn(
  cv: CanonicalCv | null,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return cv ? (computeCvAggregates(cv) as unknown as Prisma.InputJsonValue) : Prisma.DbNull;
}

/** The publish flags a write reads to decide what the OAI endpoint serves
 *  (`oaiState.ts`), with the fingerprint and the exposure it compares
 *  against. */
export const HARVEST_FLAGS = {
  published: true,
  publicIndexable: true,
  publicSlug: true,
  listUnderAffiliation: true,
  currentRorId: true,
  oaiFingerprint: true,
  oaiExposure: true,
} as const;

/** The flags of a row that does not exist yet: nothing is served. */
export const NOT_HARVESTABLE = {
  published: false,
  publicIndexable: false,
  publicSlug: null,
  listUnderAffiliation: false,
};
