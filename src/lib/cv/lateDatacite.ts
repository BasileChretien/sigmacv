import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { DataciteOutput, LateAnswers } from "@/lib/datacite/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/log";

/** Older than this, a kept answer says too little about today: the CV keeps what it has,
 *  and the answer is deleted. */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Read back from the database, possibly written by an earlier version of the code. */
const OutputsSchema: z.ZodType<DataciteOutput[]> = z.array(
  z.object({
    doi: z.string(),
    title: z.string(),
    type: z.string(),
    year: z.number().optional(),
    publisher: z.string().optional(),
    relatedDois: z.array(z.string()).optional(),
    linkedDois: z.array(z.string()).optional(),
    creators: z.array(z.object({ name: z.string(), orcid: z.string().optional() })).optional(),
    repositoryUrl: z.string().optional(),
    version: z.string().optional(),
    license: z.string().optional(),
    fileDois: z.array(z.string()).optional(),
  }),
);

/** One sync's {@link LateAnswers}, with what to do once that sync is stored. */
export interface SyncLateAnswers extends LateAnswers {
  /** To call as soon as the CV is stored. Deletes the kept answer this sync read, or, when
   *  DataCite answered in time, any older one. A sync that fails leaves it for the next. */
  settle(): Promise<void>;
}

/**
 * The owner's {@link LateAnswers}: one row per account, deleted with it. In the database
 * and not in Next's data cache, which every deploy empties. Made when a sync begins: its
 * answer counts as from then, however late it comes. Fails soft.
 */
export function lateDataciteAnswers(userId: string, orcid: string): SyncLateAnswers {
  const askedAt = new Date();
  let settledAt: Date | undefined;
  /** Date of the row `read` found, null when it found none, undefined when not called. */
  let readRow: Date | null | undefined;

  /** Whether a later search kept its answer, or another sync was stored since this one was
   *  (since it began, if it is still running). Of two that overlap, the stored date can name
   *  the wrong one: they asked seconds apart, and the next sync asks again anyway. */
  const isOvertaken = async (): Promise<boolean> => {
    const [kept, cv] = await Promise.all([
      prisma.lateDataciteAnswer.findUnique({ where: { userId }, select: { answeredAt: true } }),
      prisma.cv.findUnique({ where: { userId }, select: { lastSyncedAt: true } }),
    ]);
    const storedByThis = settledAt ?? askedAt;
    return (
      (!!kept && kept.answeredAt > askedAt) ||
      (!!cv?.lastSyncedAt && cv.lastSyncedAt > storedByThis)
    );
  };

  return {
    async read() {
      readRow = null;
      try {
        const row = await prisma.lateDataciteAnswer.findUnique({ where: { userId } });
        readRow = row?.answeredAt ?? null;
        if (!row || row.orcid !== orcid) return null;
        if (askedAt.getTime() - row.answeredAt.getTime() > MAX_AGE_MS) return null;
        const parsed = OutputsSchema.safeParse(row.outputs);
        return parsed.success ? parsed.data : null;
      } catch (err) {
        logger.warn("datacite.late_answer_not_read", { err });
        return null;
      }
    },
    async keep(outputs) {
      const answer = {
        orcid,
        outputs: outputs as unknown as Prisma.InputJsonValue,
        answeredAt: askedAt,
      };
      try {
        if (await isOvertaken()) return;
        await prisma.lateDataciteAnswer.upsert({
          where: { userId },
          create: { userId, ...answer },
          update: answer,
        });
      } catch (err) {
        // The account can have been deleted meanwhile: the row then has no owner.
        logger.warn("datacite.late_answer_not_kept", { err });
      }
    },
    async settle() {
      settledAt = new Date();
      if (readRow === null) return;
      try {
        await prisma.lateDataciteAnswer.deleteMany({
          where: { userId, answeredAt: readRow ?? { lt: askedAt } },
        });
      } catch (err) {
        logger.warn("datacite.late_answer_not_deleted", { err });
      }
    },
  };
}

/** Delete the answers past their week, for owners who did not sync again (the resync cron
 *  tick). Fail-soft; returns how many went, or 0. */
export async function purgeExpiredLateAnswers(now: Date): Promise<number> {
  try {
    const { count } = await prisma.lateDataciteAnswer.deleteMany({
      where: { answeredAt: { lt: new Date(now.getTime() - MAX_AGE_MS) } },
    });
    return count;
  } catch (err) {
    logger.warn("datacite.late_answers_purge_failed", { err });
    return 0;
  }
}
