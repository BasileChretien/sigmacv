import { NextResponse } from "next/server";
import { CanonicalCvSchema } from "@/lib/canonical/schema";
import { MAX_TOTAL_CV_ITEMS, cvItemCount } from "@/lib/cv/sync";
import { getCallerRateLimit, getRateLimit } from "@/lib/env";
import { projectCvForPreview } from "@/lib/cv/publicProjection";
import { logger } from "@/lib/log";
import { readJsonBodyWithLimit } from "@/lib/readBody";
import { enforceRateLimit } from "@/lib/rateLimitStore";
import { renderCvHtml } from "@/lib/render/html";
import { renderPublicCvHtml } from "@/lib/render/publicStyles";
import { CITATIONS_RETRY_AFTER_SEC, CitationsBusyError } from "@/lib/citeproc/warm";
import { warmCitations } from "@/lib/render/warmCitations";
import { previewCaller } from "@/app/api/cv/previewGate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The ANONYMOUS twin of /api/cv/preview: it re-renders the working document for
// the no-login interactive preview editor as the visitor curates/restyles. No
// session and no DB — it only renders a client-supplied document, so there's
// nothing to leak; it's same-origin-only and rate-limited per IP (a citeproc
// render is CPU-heavy), with a second global ceiling and the same item cap.
// 240 per IP and 6,000 site-wide by default; an event whose audience shares one
// IP raises them for the day (PREVIEW_RENDER_MAX_*, `getRateLimit`). A signed-in
// caller's own bucket keeps 240 (`getCallerRateLimit`); the global one is shared.
const RENDER_WINDOW_MS = 60 * 60 * 1000; // 1 hour
const RENDER_GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const MAX_BODY_BYTES = 8_000_000;

/** Render a (possibly-edited) canonical document to HTML for the anonymous
 *  interactive preview. Mirrors /api/cv/preview but keyed by IP, not a session. */
export async function POST(req: Request) {
  // Reuse the same same-origin + IP gate as the sibling gallery/styles preview
  // routes (anon-only here, but shared so the three stay consistent).
  const gate = await previewCaller(req);
  if (!gate.ok) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }

  const perCaller = getCallerRateLimit("PREVIEW_RENDER_MAX_PER_IP", gate.signedIn);
  const global = getRateLimit("PREVIEW_RENDER_MAX_GLOBAL");
  const rl = await enforceRateLimit(`preview-render:${gate.key}`, perCaller, RENDER_WINDOW_MS);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Too many preview updates. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }
  const grl = await enforceRateLimit("preview-render:global", global, RENDER_GLOBAL_WINDOW_MS);
  if (!grl.ok) {
    return NextResponse.json(
      { error: "The preview is busy. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(grl.retryAfterSec) } },
    );
  }

  const read = await readJsonBodyWithLimit(req, MAX_BODY_BYTES);
  if (!read.ok) {
    return read.tooLarge
      ? NextResponse.json({ error: "CV document too large" }, { status: 413 })
      : NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = CanonicalCvSchema.safeParse(
    (read.value as { document?: unknown } | null)?.document,
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid CV document" }, { status: 422 });
  }
  // Cap total items before the (heavy, synchronous) citeproc render so an edited
  // bomb document can't pin the event loop — the same ceiling the save path uses.
  if (cvItemCount(parsed.data) > MAX_TOTAL_CV_ITEMS) {
    return NextResponse.json({ error: "CV has too many items" }, { status: 413 });
  }

  try {
    const surface = (read.value as { surface?: unknown } | null)?.surface;
    // The document is CLIENT-SUPPLIED: the anonymous editor only ever sends a
    // figure-free projection, but a visitor with devtools could POST invented
    // metrics under a real researcher's name and get them rendered on this
    // origin. Re-apply the preview projection here so no figure about the
    // person can be rendered anonymously, whatever the body says (the same
    // stripping the build path applies before anything reaches the browser).
    const doc = projectCvForPreview(parsed.data);
    await warmCitations(doc, "html");
    const html =
      surface === "public" ? renderPublicCvHtml(doc) : renderCvHtml(doc, { editorPreview: true });
    return NextResponse.json({ html });
  } catch (err) {
    if (err instanceof CitationsBusyError) {
      return NextResponse.json(
        { error: "The server is busy. Please try again in a moment." },
        { status: 503, headers: { "Retry-After": CITATIONS_RETRY_AFTER_SEC } },
      );
    }
    logger.error("api.preview_render_failed", { err });
    return NextResponse.json({ error: "Failed to render preview" }, { status: 500 });
  }
}
