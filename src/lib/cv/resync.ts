import { safeParseCanonicalCv, type CanonicalCv } from "@/lib/canonical/schema";
import { prisma } from "@/lib/db";
import { isMailerConfigured } from "@/lib/email/mailer";
import { newItemIds, recordPendingFindings } from "@/lib/email/pendingDigest";
import { logger } from "@/lib/log";
import { syncCvForUser } from "./sync";

/**
 * Scheduled re-sync of published "living" CVs, and of the CVs whose owner asked
 * for the email updates: without it an unpublished CV would only ever sync when
 * its owner came back, and the email could never have anything to say. Those are
 * checked weekly, and only when an email could reach the owner. What a run finds
 * for an opted-in owner is kept for their next email. Replaces the old on-view
 * best-effort re-sync: public-page GETs are now read-only, and a cron-triggered
 * batch (via /api/internal/resync) keeps published CVs fresh — sequentially,
 * with a DB lock and pacing to respect OpenAlex politeness.
 */

const RESYNC_MIN_AGE_MS = 24 * 60 * 60 * 1000; // re-sync at most daily
const DIGEST_RESYNC_MIN_AGE_MS = 7 * 24 * 60 * 60 * 1000; // unpublished, email updates on
const LOCK_STALE_MS = 10 * 60 * 1000; // auto-recover a lock left by a crash

export interface DueCv {
  id: string;
  userId: string;
  lastSyncedAt: Date | null;
  orcid: string | null;
  name: string | null;
  digestOptIn: boolean;
}

/** CVs due a scheduled sync, oldest first: published ones past minAgeMs, and
 *  those of owners an email update can reach past a week. */
async function enumerateCvsDue(opts: {
  minAgeMs: number;
  limit: number;
  now?: number;
}): Promise<DueCv[]> {
  const now = opts.now ?? Date.now();
  const olderThan = (ms: number) => [
    { lastSyncedAt: null },
    { lastSyncedAt: { lt: new Date(now - ms) } },
  ];
  const rows = await prisma.cv.findMany({
    where: {
      OR: [
        { published: true, OR: olderThan(opts.minAgeMs) },
        ...(isMailerConfigured()
          ? [
              {
                user: {
                  digestOptIn: true,
                  orcid: { not: null },
                  OR: [
                    { email: { not: null } },
                    { contactEmail: { not: null }, contactEmailVerifiedAt: { not: null } },
                  ],
                },
                OR: olderThan(DIGEST_RESYNC_MIN_AGE_MS),
              },
            ]
          : []),
      ],
    },
    orderBy: { lastSyncedAt: "asc" },
    take: opts.limit,
    select: {
      id: true,
      userId: true,
      lastSyncedAt: true,
      user: { select: { orcid: true, name: true, digestOptIn: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    lastSyncedAt: r.lastSyncedAt,
    orcid: r.user.orcid,
    name: r.user.name,
    digestOptIn: r.user.digestOptIn,
  }));
}

/** Atomic compare-and-set lock; true if acquired. Re-acquires stale locks. */
export async function acquireResyncLock(
  cvId: string,
  now: number,
  staleMs: number = LOCK_STALE_MS,
): Promise<boolean> {
  const res = await prisma.cv.updateMany({
    where: {
      id: cvId,
      OR: [{ resyncLockedAt: null }, { resyncLockedAt: { lt: new Date(now - staleMs) } }],
    },
    data: { resyncLockedAt: new Date(now) },
  });
  return res.count === 1;
}

async function releaseResyncLock(cvId: string): Promise<void> {
  try {
    await prisma.cv.update({
      where: { id: cvId },
      data: { resyncLockedAt: null },
    });
  } catch {
    // best-effort; a stale lock self-recovers via LOCK_STALE_MS
  }
}

/** The stored document, or null when there is none to compare with. Fail-soft:
 *  the email's bookkeeping must never cost a CV its sync. */
async function readDocument(cvId: string): Promise<CanonicalCv | null> {
  try {
    const row = await prisma.cv.findUnique({ where: { id: cvId }, select: { document: true } });
    const parsed = row ? safeParseCanonicalCv(row.document) : null;
    return parsed?.success ? parsed.data : null;
  } catch (err) {
    logger.error("resync.digest_read_failed", { err });
    return null;
  }
}

/** Keep what the sync found for the owner's next email. Fail-soft. */
async function rememberFindings(
  userId: string,
  before: CanonicalCv,
  after: CanonicalCv,
): Promise<void> {
  try {
    await recordPendingFindings(userId, newItemIds(before, after));
  } catch (err) {
    logger.error("resync.digest_record_failed", { err });
  }
}

export interface ResyncSummary {
  scanned: number;
  synced: number;
  skipped: number;
  locked: number;
  failed: number;
  errors: string[];
}

const delay = (ms: number) =>
  ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve();

/**
 * Re-sync all due CVs sequentially. Each is locked, synced via the
 * normal syncCvForUser path (which preserves curation and writes NO research
 * events — re-pulled works aren't curation flips), and paced between rows.
 */
export async function resyncDueCvs(
  opts: {
    minAgeMs?: number;
    batchLimit?: number;
    paceMs?: number;
    now?: number;
  } = {},
): Promise<ResyncSummary> {
  const minAgeMs = opts.minAgeMs ?? RESYNC_MIN_AGE_MS;
  const batchLimit = opts.batchLimit ?? 25;
  const paceMs = opts.paceMs ?? 1000;
  const now = opts.now ?? Date.now();

  const due = await enumerateCvsDue({ minAgeMs, limit: batchLimit, now });
  const summary: ResyncSummary = {
    scanned: due.length,
    synced: 0,
    skipped: 0,
    locked: 0,
    failed: 0,
    errors: [],
  };

  for (const cv of due) {
    if (!cv.orcid) {
      summary.skipped += 1;
      continue;
    }
    const acquired = await acquireResyncLock(cv.id, now);
    if (!acquired) {
      summary.locked += 1;
      continue;
    }
    try {
      const before = cv.digestOptIn ? await readDocument(cv.id) : null;
      const { cv: after } = await syncCvForUser({
        userId: cv.userId,
        orcid: cv.orcid,
        fallbackName: cv.name ?? "",
      });
      summary.synced += 1;
      if (before) await rememberFindings(cv.userId, before, after);
    } catch (err) {
      summary.failed += 1;
      summary.errors.push(`${cv.id}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      await releaseResyncLock(cv.id);
    }
    await delay(paceMs);
  }

  return summary;
}
