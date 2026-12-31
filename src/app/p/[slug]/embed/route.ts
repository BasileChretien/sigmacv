import { embedCv, embedVariantKey, parseEmbedRequest, type EmbedRequest } from "@/lib/cv/embed";
import {
  dedupeEmbedRender,
  getCachedEmbed,
  setCachedEmbed,
  type EmbedEntry,
} from "@/lib/cv/embedCache";
import { frameAncestors } from "@/lib/cv/embedConsent";
import { getPublicCvForEmbed } from "@/lib/cv/publicEmbed";
import { isKnownMiss, rememberMiss } from "@/lib/cv/publicPageCache";
import { BibliographyTimeoutError } from "@/lib/citeproc/bibliographyWorker";
import { CITATIONS_RETRY_AFTER_SEC, CitationsBusyError } from "@/lib/citeproc/warm";
import { renderEmbedHtml } from "@/lib/render/embed";
import { warmCitations } from "@/lib/render/warmCitations";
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

  try {
    const entry = await dedupeEmbedRender(slug, variant, (isCurrent) =>
      renderFresh(slug, request, variant, isCurrent),
    );
    return entry ? embedResponse(entry) : embedNoticeResponse(404);
  } catch (err) {
    // A timeout is already logged by the worker; the framing page gets a notice.
    const unavailable =
      err instanceof CitationsBusyError || err instanceof BibliographyTimeoutError;
    if (!unavailable) throw err;
    return embedNoticeResponse(503, { "Retry-After": CITATIONS_RETRY_AFTER_SEC });
  }
}

/** Read the CV and render the section asked for, or null when there is none to show. */
async function renderFresh(
  slug: string,
  request: EmbedRequest,
  variant: string,
  isCurrent: () => boolean,
): Promise<EmbedEntry | null> {
  const readAt = Date.now();
  const lookup = await getPublicCvForEmbed(slug);
  if (lookup.status === "missing") {
    if (isCurrent()) rememberMiss(slug);
    return null;
  }
  // Published but not shared for embedding: never negative-cached, because
  // the miss cache is shared with the page, which must stay reachable.
  if (lookup.status === "off") return null;

  const view = embedCv(lookup.cv, request);
  if (!view) return null;
  await warmCitations(view, "html");
  const rendered = {
    html: renderEmbedHtml(view, { pageUrl: absoluteUrl(`/p/${slug}`) }),
    indexable: lookup.indexable,
    frameAncestors: frameAncestors(lookup.embedOrigins),
  };
  // Turned off, or its sites changed, while its citations were being formatted:
  // answer this request, but do not keep the embed.
  if (isCurrent()) setCachedEmbed(slug, variant, rendered, readAt);
  return rendered;
}
