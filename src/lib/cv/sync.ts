import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { visibleCurrentRorIds } from "@/lib/cv/institutionConsent";
import { invalidateOrcidPreview } from "@/lib/cv/orcidPreviewCache";
import { applyOaiDeletions } from "@/lib/cv/oaiDeletions";
import { applySetCrossings, readSetFloor } from "@/lib/cv/oaiSetFloor";
import { harvestRecord, harvestWrite } from "@/lib/cv/oaiState";
import { logger } from "@/lib/log";
import { getEnv } from "@/lib/env";
import { enrichCvWithSelfArchiving } from "@/lib/archiving/selfArchivingPass";
import { enrichCvWithDepositRepositories } from "@/lib/archiving/depositRepositoriesPass";
import { enrichCvWithRepositoryCopies } from "@/lib/archiving/repositoryCopiesPass";
import { enrichCvWithGuidelineCitations } from "@/lib/pubmed/guidelineCitationsPass";
import { CanonicalCvSchema, safeParseCanonicalCv, type CanonicalCv } from "@/lib/canonical/schema";
import { mergeOwnerEdits } from "@/lib/canonical/mergeEdits";
import { recordWorkFunders } from "@/lib/openalex/funders";
import { logCvSave } from "@/lib/research/log";
import { safeParseSyncReport, type SyncReport } from "./syncReport";
import {
  HARVEST_FLAGS,
  NOT_HARVESTABLE,
  affiliationSetName,
  aggregatesColumn,
  currentRorKey,
} from "@/lib/cv/cvColumns";
import { CvNotFoundError } from "@/lib/cv/cvErrors";
import { CvTooLargeError, MAX_TOTAL_CV_ITEMS, capCvItems, cvItemCount } from "@/lib/cv/cvSize";
import { buildCvFromOrcid, type SyncResult } from "@/lib/cv/buildFromOrcid";
import { lateDataciteAnswers } from "@/lib/cv/lateDatacite";

// The CV's other operations live in the modules below; this one stays the single
// import path for all of them.
export { CvNotFoundError } from "@/lib/cv/cvErrors";
export { CvTooLargeError, MAX_TOTAL_CV_ITEMS, capCvItems, cvItemCount } from "@/lib/cv/cvSize";
export { buildCvFromOrcid, type SourceProgress, type SyncResult } from "@/lib/cv/buildFromOrcid";
export { getPublishState, setPublishState } from "@/lib/cv/publishState";
export {
  getPublicCv,
  getPublicCvForPage,
  getPublicCvRecord,
  listAffiliationSets,
  listIndexablePublicSlugs,
  listPublicCvRecords,
} from "@/lib/cv/publicRecords";

/** Load + validate the user's canonical CV, or null if absent/corrupt. */
export async function getCvForUser(userId: string): Promise<CanonicalCv | null> {
  const row = await prisma.cv.findUnique({ where: { userId } });
  if (!row) return null;
  const parsed = safeParseCanonicalCv(row.document);
  if (!parsed.success) {
    logger.error("cv.stored_document_invalid", { issueCount: parsed.error.issues.length });
    return null;
  }
  return parsed.data;
}

/**
 * A CV opened in the editor auto-refreshes in the background when it hasn't
 * synced within this window. The scheduled cron already keeps PUBLISHED CVs
 * current every 24h; this keeps any CV reasonably fresh whenever its owner opens
 * it, without syncing on every page load (most opens have no new upstream data).
 */
export const EDITOR_SYNC_STALE_MS = 12 * 60 * 60 * 1000;

/**
 * Whether a CV last synced at `lastSyncedAt` is stale enough to auto-refresh on
 * opening the editor: never synced, or older than {@link EDITOR_SYNC_STALE_MS}.
 * Pure (time passed in) so the freshness policy is unit-testable.
 */
export function isStaleSince(lastSyncedAt: Date | null, now: number): boolean {
  return lastSyncedAt === null || now - lastSyncedAt.getTime() > EDITOR_SYNC_STALE_MS;
}

/** The timestamp of the user's last sync (null = never synced / no CV row). A
 *  cheap single-column read used to decide the editor's background auto-sync. */
export async function getLastSyncedAt(userId: string): Promise<Date | null> {
  const row = await prisma.cv.findUnique({
    where: { userId },
    select: { lastSyncedAt: true },
  });
  return row?.lastSyncedAt ?? null;
}

interface SyncOptions {
  userId: string;
  orcid: string;
  fallbackName?: string;
}

/** How often a sync tries its write again when the row changed under it. One try takes
 *  milliseconds, so only a row written without pause would use them up. */
const WRITE_ATTEMPTS = 5;

/**
 * Store what a sync built from `previous`, and return the document as stored. The
 * build took seconds, in which the owner may have saved an edit, published or
 * withdrawn: the row is read again here, what they changed is merged in, and the
 * write lands only if the row is still the one read.
 */
async function storeSyncedCv(opts: {
  userId: string;
  id: string;
  previous: CanonicalCv | null;
  /** When the document `previous` was last synced. */
  previousSyncedAt: Date | null;
  built: CanonicalCv;
  report: SyncReport;
  /** Called right after the write, before the harvest bookkeeping. Must not reject. */
  onStored: () => Promise<void>;
}): Promise<CanonicalCv> {
  const { userId, id, previous, previousSyncedAt, built, report, onStored } = opts;
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const row = await prisma.cv.findUnique({
      where: { userId },
      select: { ...HARVEST_FLAGS, id: true, document: true, updatedAt: true, lastSyncedAt: true },
    });
    const parsed = row ? safeParseCanonicalCv(row.document) : null;
    const stored = parsed?.success ? parsed.data : null;
    // Two syncs of one CV can overlap: a scheduled one, and the editor's.
    const syncedMeanwhile = row?.lastSyncedAt?.getTime() !== previousSyncedAt?.getTime();
    const cv = stored
      ? capCvItems(
          mergeOwnerEdits(previous, stored, built, { syncedMeanwhile }),
          MAX_TOTAL_CV_ITEMS,
        )
      : built;

    // The OAI affiliation-set key follows the document on every write (see
    // `currentRorKey`): a re-sync that changes or drops the current position
    // re-keys — or un-lists — the CV at once.
    const currentRorId = currentRorKey(cv);
    // What the OAI endpoint serves once this write lands, read against the publish
    // flags as they stand NOW. A new row is not published, so it serves nothing.
    const now = new Date();
    const nextFlags = { ...(row ?? NOT_HARVESTABLE), currentRorId };
    const floor = await readSetFloor(row?.id ?? null, row, nextFlags);
    const harvest = harvestWrite(
      nextFlags,
      cv,
      row ?? {},
      () => (row ? harvestRecord(row, stored, now, floor.openBefore) : null),
      now,
      floor.openAfter,
      floor.servedBeforeIn,
    );
    const data = {
      document: cv as unknown as Prisma.InputJsonValue,
      schemaVersion: cv.schemaVersion,
      lastSyncedAt: new Date(),
      lastSyncReport: report as unknown as Prisma.InputJsonValue,
      currentRorId,
      currentAffiliationName: affiliationSetName(cv),
      visibleCurrentRorIds: visibleCurrentRorIds(cv),
      institutionAggregates: aggregatesColumn(cv),
      ...harvest.columns,
    };
    if (row) {
      const { count } = await prisma.cv.updateMany({
        where: { userId, updatedAt: row.updatedAt },
        data,
      });
      if (count === 0) continue;
    } else {
      await prisma.cv.upsert({
        where: { userId },
        create: { id, userId, ...data },
        update: data,
      });
    }
    await onStored();
    // What the write stopped serving is now a deleted record (oaiDeletions.ts),
    // and a set it took across the floor moves its other members (oaiSetFloor.ts).
    await applyOaiDeletions(harvest, now);
    await applySetCrossings(floor, row?.id ?? id, now);
    return cv;
  }
  throw new Error("The CV kept changing while its sync was being saved");
}

/**
 * Resolve OpenAlex author id(s) from the ORCID iD, (re)build the canonical object
 * preserving prior curation + display choices, and persist, along with a
 * {@link SyncReport} of what changed (surfaced in the editor). The heavy lifting is
 * {@link buildCvFromOrcid}; this adds the DB read (for prior curation) and the write.
 */
export async function syncCvForUser(opts: SyncOptions): Promise<SyncResult> {
  const { userId, orcid, fallbackName } = opts;

  const existing = await prisma.cv.findUnique({ where: { userId } });
  const previousParsed = existing ? safeParseCanonicalCv(existing.document) : null;
  const previous = previousParsed?.success ? previousParsed.data : null;
  const id = existing?.id ?? randomUUID();

  const lateDatacite = lateDataciteAnswers(userId, orcid);
  const built = await buildCvFromOrcid({
    orcid,
    fallbackName,
    previous,
    id,
    lateDatacite,
  });
  const { report } = built;
  // The worklist's self-archiving rights line: OA.Works for this owner's closed
  // articles. HERE, never in `buildCvFromOrcid` — the anonymous preview shares
  // that function and must make no such call. Sequential, capped, budgeted and
  // fail-soft (`archiving/selfArchivingPass.ts`: Open Policy Finder by ISSN, else
  // OA.Works by DOI); it adds or removes no item, so
  // the report above stays true.
  const withRights = await enrichCvWithSelfArchiving(
    built.cv,
    getEnv().OPENALEX_MAILTO,
    undefined,
    { policyFinderKey: getEnv().OPEN_POLICY_FINDER_API_KEY },
  );
  // The places the owner's works already sit, for the worklist's deposit routes:
  // two small OpenAlex calls, weekly, fail-soft (`archiving/depositRepositoriesPass.ts`).
  // Owner sync only, like the pass above.
  const withPlaces = await enrichCvWithDepositRepositories(withRights);
  // Whether a closed article already sits in a repository OpenAlex does not know
  // (HAL for every work due, then Europe PMC and OpenAIRE): a few calls in
  // flight, one sync for a whole CV, budgeted, fail-soft
  // (`archiving/repositoryCopiesPass.ts`). Owner sync only, like the
  // two passes above; adds or removes no item.
  const withCopies = await enrichCvWithRepositoryCopies(withPlaces, getEnv().OPENALEX_MAILTO);
  // The clinical practice guidelines citing each PubMed-indexed work (iCite's
  // clinical citers typed through PubMed): one iCite call + spaced PubMed batches,
  // capped, budgeted, fail-soft (`pubmed/guidelineCitationsPass.ts`). Owner sync
  // only, like the three passes above; adds or removes no item.
  const complete = await enrichCvWithGuidelineCitations(withCopies, getEnv().OPENALEX_MAILTO);
  const cv = await storeSyncedCv({
    userId,
    id,
    previous,
    previousSyncedAt: existing?.lastSyncedAt ?? null,
    built: complete,
    report,
    onStored: lateDatacite.settle,
  });

  // AFTER the write: the OpenAlex funder crosswalk for the funders printed on
  // the owner's works (the owner worklist's funder join reads it). Reference
  // data about funders — at most 25 polite-pool calls per sync inside a 10 s
  // wall-clock budget, ~0 once warm, fail-soft — so the owner's document never
  // waits on it; the next page load reads whatever landed. Only on the
  // authenticated sync, never on the anonymous preview build.
  await recordWorkFunders(cv, new Date());

  return { cv, report };
}

/** The persisted report of the user's last sync, or null (never synced, or a
 *  legacy/corrupt value — `safeParseSyncReport` degrades rather than throws). */
export async function getLastSyncReport(userId: string): Promise<SyncReport | null> {
  const row = await prisma.cv.findUnique({
    where: { userId },
    select: { lastSyncReport: true },
  });
  if (!row?.lastSyncReport) return null;
  return safeParseSyncReport(row.lastSyncReport);
}

/** Persist a curated canonical document. Keyed by userId — never trusts a
 *  client-supplied user id (no IDOR). Requires an existing row. */
export async function saveCvForUser(userId: string, doc: CanonicalCv): Promise<CanonicalCv> {
  const validated = CanonicalCvSchema.parse(doc);
  // Bound total items on save so a crafted many-item document can't later pin the
  // event loop on every public-page render (the per-section cap alone still
  // allows 60 × 10k). Far above any real CV.
  if (cvItemCount(validated) > MAX_TOTAL_CV_ITEMS) throw new CvTooLargeError();
  const existing = await prisma.cv.findUnique({ where: { userId } });
  if (!existing) throw new CvNotFoundError();

  const prevParsed = safeParseCanonicalCv(existing.document);
  const previous = prevParsed.success ? prevParsed.data : null;

  // Identity reconciliation: owner.orcid + openAlexAuthorIds are SERVER-derived
  // (set from the authenticated ORCID when the CV is built/synced). A curation
  // save must never change them — otherwise a user could set another
  // researcher's ORCID iD as their own and publish it on an indexable page.
  const reconciled: CanonicalCv = previous
    ? {
        ...validated,
        owner: {
          ...validated.owner,
          orcid: previous.owner.orcid,
          openAlexAuthorIds: previous.owner.openAlexAuthorIds,
        },
      }
    : validated;

  const currentRorId = currentRorKey(reconciled);
  const now = new Date();
  const floor = await readSetFloor(existing.id, existing, { ...existing, currentRorId });
  const harvest = harvestWrite(
    { ...existing, currentRorId },
    reconciled,
    existing,
    () => harvestRecord(existing, previous, now, floor.openBefore),
    now,
    floor.openAfter,
    floor.servedBeforeIn,
  );
  await prisma.cv.update({
    where: { userId },
    data: {
      document: reconciled as unknown as Prisma.InputJsonValue,
      schemaVersion: reconciled.schemaVersion,
      currentRorId,
      currentAffiliationName: affiliationSetName(reconciled),
      visibleCurrentRorIds: visibleCurrentRorIds(reconciled),
      institutionAggregates: aggregatesColumn(reconciled),
      ...harvest.columns,
    },
  });
  await applyOaiDeletions(harvest, now);
  await applySetCrossings(floor, existing.id, now);

  // The anonymous /preview/[orcid] build applies this researcher's own
  // disambiguation corrections, so a cached preview is stale the moment they
  // save one. Without this they could mark a namesake's paper "not mine" and
  // still see it on their own public preview until the TTL expired.
  invalidateOrcidPreview(reconciled.owner.orcid);

  // Consent-gated research logging (no-op without consent; never throws here).
  await logCvSave(userId, previous, reconciled);

  return reconciled;
}
