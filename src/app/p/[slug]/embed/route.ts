import { embedCv, embedVariantKey, parseEmbedRequest } from "@/lib/cv/embed";
import { dedupeEmbedRender, getCachedEmbed, setCachedEmbed } from "@/lib/cv/embedCache";
import { frameAncestors } from "@/lib/cv/embedConsent";
import { getPublicCvForEmbed } from "@/lib/cv/publicEmbed";
import { isKnownMiss, rememberMiss } from "@/lib/cv/publicPageCache";
import { renderEmbedHtml } from "@/lib/render/embed";
import { absoluteUrl } from "@/lib/siteUrl";
import { enforceEmbedRateLimit, isValidPublicSlug } from "../pubRateLimit";
import { embedNoticeResponse, embedResponse } from "./responses";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One section of a published CV, for another website to show in an iframe:
 * `/p/<slug>/embed?section=<id>` plus the public page's own filters (`since`,
 * `type`, `oa`) and an optional `limit` on Publications.
 *
 * Served only while the owner allows embedding (a consent of its own, off by
 * default, cleared on unpublish); otherwise, and for anything malformed, a
 * neutral notice the framing page can show. Same order as the page route: rate
 * limit (buckets of its own), slug shape, cache, negative cache, lookup. The
 * request's Referer, i.e. which site shows the embed, is never read or kept.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await params;

  const rl = await enforceEmbedRateLimit(req);
  if (!rl.ok) return embedNoticeResponse(429, { "Retry-After": String(rl.retryAfterSec) });

  const request = parseEmbedRequest(new URL(req.url).searchParams);
  if (!isValidPublicSlug(slug) || !request) return embedNoticeResponse(404);

  const variant = embedVariantKey(request);
  const cached = getCachedEmbed(slug, variant);
  if (cached) return embedResponse(cached);
  if (isKnownMiss(slug)) return embedNoticeResponse(404);

  const lookup = await getPublicCvForEmbed(slug);
  if (lookup.status === "missing") {
    rememberMiss(slug);
    return embedNoticeResponse(404);
  }
  // Published but not shared for embedding: never negative-cached, because
  // the miss cache is shared with the page, which must stay reachable.
  if (lookup.status === "off") return embedNoticeResponse(404);

  const { cv, indexable, embedOrigins } = lookup;
  const view = embedCv(cv, request);
  if (!view) return embedNoticeResponse(404);

  const entry = await dedupeEmbedRender(slug, variant, async () => {
    const fresh = getCachedEmbed(slug, variant);
    if (fresh) return fresh;
    const rendered = {
      html: renderEmbedHtml(view, { pageUrl: absoluteUrl(`/p/${slug}`) }),
      indexable,
      frameAncestors: frameAncestors(embedOrigins),
    };
    setCachedEmbed(slug, variant, rendered);
    return rendered;
  });
  return embedResponse(entry);
}
