import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { DataciteOutput, LateAnswers } from "@/lib/datacite/client";
import { prisma } from "@/lib/db";
import { logger } from "@/lib/log";

/** Older than this, a kept answer says too little about today: the CV keeps what it has. */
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

/**
 * The owner's {@link LateAnswers}: one row per account, deleted with it. In the database
 * and not in Next's data cache, which every deploy empties. Fails soft.
 */
export function lateDataciteAnswers(userId: string, orcid: string): LateAnswers {
  return {
    async take() {
      try {
        const row = await prisma.lateDataciteAnswer.findUnique({ where: { userId } });
        if (!row) return null;
        // This row only: another sync's search may just have replaced it.
        await prisma.lateDataciteAnswer.deleteMany({
          where: { userId, answeredAt: row.answeredAt },
        });
        if (row.orcid !== orcid || Date.now() - row.answeredAt.getTime() > MAX_AGE_MS) return null;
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
        answeredAt: new Date(),
      };
      try {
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
  };
}
