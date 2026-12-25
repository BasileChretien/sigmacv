import { NextResponse } from "next/server";
import { CITATIONS_RETRY_AFTER_SEC, CitationsBusyError } from "@/lib/citeproc/warm";
import { z } from "zod";
import { auth } from "@/auth";
import { withoutLicensedPolicies } from "@/lib/cv/licensedPolicies";
import { getCvForUser, getPublishState } from "@/lib/cv/sync";
import { logger } from "@/lib/log";
import { enforceRateLimit } from "@/lib/rateLimitStore";
import { getRenderer } from "@/lib/render";
import { cvSlug } from "@/lib/render/slug";
import type { RenderFormat, RenderOpts } from "@/lib/render/types";
import { absoluteUrl } from "@/lib/siteUrl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXPORTABLE = [
  "pdf",
  "html",
  "docx",
  "latex",
  "markdown",
  "bibtex",
  "csljson",
  "jsonresume",
  "ro-crate",
  "biosketch",
  "erc",
  "msca",
  "nsf",
  "jsps",
] as const satisfies readonly RenderFormat[];
// "json" exports the canonical CV object verbatim (machine-readable, open).
// Zod-validate the path param (per the API convention) against the exact set.
const EXPORT_FORMAT_SCHEMA = z.enum([...EXPORTABLE, "json"] as const);
const EXPORT_MAX = 60;
const EXPORT_WINDOW_MS = 60 * 60 * 1000; // 1 hour

/** Export the saved canonical CV in the requested format. */
export async function GET(_req: Request, { params }: { params: Promise<{ format: string }> }) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { format: rawFormat } = await params;
  const parsedFormat = EXPORT_FORMAT_SCHEMA.safeParse(rawFormat);
  if (!parsedFormat.success) {
    return NextResponse.json({ error: `Unsupported export format: ${rawFormat}` }, { status: 400 });
  }
  const format = parsedFormat.data;

  const rl = await enforceRateLimit(`export:${session.user.id}`, EXPORT_MAX, EXPORT_WINDOW_MS);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Too many exports. Please wait a bit." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const stored = await getCvForUser(session.user.id);
  // Open Policy Finder data is licensed for the owner's editor only — never a download.
  const cv = stored ? withoutLicensedPolicies(stored) : stored;
  if (!cv) {
    return NextResponse.json({ error: "No CV to export yet." }, { status: 404 });
  }

  // Machine-readable export: the canonical CV object itself (open schema).
  if (format === "json") {
    return new NextResponse(JSON.stringify(cv, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${cvSlug(cv.owner.displayName)}-cv.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  // The document QR (opt-in, `display.showDocQr`) points to the public living page —
  // so resolve its URL ONLY when the page is actually published. Unpublished ⇒ no
  // URL ⇒ the renderer omits the QR (fails closed). Encodes only the public URL.
  const ps = await getPublishState(session.user.id);
  const opts: RenderOpts | undefined =
    ps.published && ps.publicSlug
      ? { publicPageUrl: absoluteUrl(`p/${ps.publicSlug}`) }
      : undefined;

  try {
    const renderer = await getRenderer(format as RenderFormat);
    const result = await renderer.render({ cv, opts });
    const body: BodyInit = result.buffer
      ? new Uint8Array(result.buffer)
      : (result.text ?? result.html ?? "");
    return new NextResponse(body, {
      status: 200,
      headers: {
        "Content-Type": result.mimeType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    // All PDF render slots are busy — tell the client to retry rather than 500.
    // Matched by name to avoid statically importing the (Playwright-heavy) pdf
    // module into this route, which lazily loads renderers per format.
    if (err instanceof Error && err.name === "PdfBusyError") {
      return NextResponse.json(
        { error: "The PDF renderer is busy. Please try again in a moment." },
        { status: 503, headers: { "Retry-After": "30" } },
      );
    }
    if (err instanceof CitationsBusyError) {
      return NextResponse.json(
        { error: "The server is busy. Please try again in a moment." },
        { status: 503, headers: { "Retry-After": CITATIONS_RETRY_AFTER_SEC } },
      );
    }
    logger.error("api.cv_export_failed", { format, err });
    return NextResponse.json({ error: "Failed to generate export." }, { status: 500 });
  }
}
