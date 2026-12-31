import { safeParseCanonicalCv, type CanonicalCv } from "@/lib/canonical/schema";
import { prisma } from "@/lib/db";
import { projectCvForPublic } from "./publicProjection";

/**
 * Load a CV for its embed route (`/p/<slug>/embed`). READ-ONLY, like the page's
 * lookup: freshness belongs to the scheduled re-sync, not to public GETs.
 *
 * Three answers, so the route can tell them apart: `missing` (no such slug, not
 * published, or an unreadable document: the same cases the page answers 404 and
 * negative-caches), `off` (published, but the owner has not allowed embedding:
 * the page itself must stay reachable, so this is never negative-cached), and
 * `ok` with the public projection. The document is parsed only when embedding is
 * allowed.
 */
export type PublicEmbedLookup =
  | { status: "missing" }
  | { status: "off" }
  | {
      status: "ok";
      cv: CanonicalCv;
      indexable: boolean;
      embedOrigins: string[];
    };

export async function getPublicCvForEmbed(slug: string): Promise<PublicEmbedLookup> {
  const row = await prisma.cv.findUnique({
    where: { publicSlug: slug },
    select: {
      published: true,
      publicIndexable: true,
      allowEmbedding: true,
      embedOrigins: true,
      document: true,
    },
  });
  if (!row || !row.published) return { status: "missing" };
  if (!row.allowEmbedding) return { status: "off" };
  const parsed = safeParseCanonicalCv(row.document);
  if (!parsed.success) return { status: "missing" };
  return {
    status: "ok",
    cv: projectCvForPublic(parsed.data),
    indexable: row.publicIndexable,
    embedOrigins: row.embedOrigins,
  };
}
