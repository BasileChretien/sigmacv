import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { CvNotFoundError, getPublishState, setPublishState } from "@/lib/cv/sync";
import {
  EmbedOriginError,
  MAX_EMBED_ORIGINS,
  MAX_EMBED_ORIGIN_INPUT,
  type EmbeddingRequest,
} from "@/lib/cv/embedConsent";
import {
  InstitutionConsentError,
  MAX_CONSENTED_ROR_IDS,
  type InstitutionPageRequest,
} from "@/lib/cv/institutionConsent";
import { ROR_ID_PATTERN } from "@/lib/ror/id";
import { logger } from "@/lib/log";
import { enforceRateLimit } from "@/lib/rateLimitStore";
import { readJsonBodyWithLimit } from "@/lib/readBody";
import { isSameOrigin } from "@/lib/security/origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  published: z.boolean(),
  indexable: z.boolean().optional(),
  /** Opt in to the OAI-PMH `ror:<id>` affiliation set — a consent separate from
   *  indexing; the state setter refuses it without indexing or a ROR key. */
  listUnderAffiliation: z.boolean().optional(),
  /** "Show me on my institution's page" — a consent PINNED to the ROR ids
   *  ticked among the visible current positions. The shape is checked here;
   *  membership is checked by the state setter against the STORED document
   *  (an unknown id is a 422). Omit both fields to leave the stored choice as is. */
  showOnInstitutionPage: z.boolean().optional(),
  consentedRorIds: z.array(z.string().regex(ROR_ID_PATTERN)).max(MAX_CONSENTED_ROR_IDS).optional(),
  /** The SECOND institution opt-in: share per-work reconciliation rows from a
   *  designated frozen version. Stands only while `showOnInstitutionPage`
   *  stands (the state setter clears it with that consent); omitted = kept. */
  shareReconciliationRows: z.boolean().optional(),
  /** Let other websites show one section in an iframe — a consent separate from
   *  indexing; the state setter clears it on unpublish. Omitted = kept. */
  allowEmbedding: z.boolean().optional(),
  /** The sites allowed to frame it ([] = none, ["*"] = any https site). Each is normalised
   *  by the state setter; one that is not a site is a 422. Omitted = kept ("any website" is cleared when embedding ends). */
  embedOrigins: z.array(z.string().max(MAX_EMBED_ORIGIN_INPUT)).max(MAX_EMBED_ORIGINS).optional(),
});
// Six booleans, at most five 9-char ids and ten sites of at most 300 characters;
// reject anything larger early (streamed, not by header).
const MAX_BODY_BYTES = 6_000;

/** The institution-page part of the body, or undefined when it is not mentioned. */
function institutionPageRequest(
  body: z.infer<typeof BodySchema>,
): InstitutionPageRequest | undefined {
  const { showOnInstitutionPage, consentedRorIds } = body;
  if (showOnInstitutionPage === undefined && consentedRorIds === undefined) return undefined;
  return { show: showOnInstitutionPage ?? true, rorIds: consentedRorIds ?? [] };
}

/** The embedding part of the body, or undefined when it is not mentioned. */
function embeddingRequest(body: z.infer<typeof BodySchema>): EmbeddingRequest | undefined {
  const { allowEmbedding, embedOrigins } = body;
  if (allowEmbedding === undefined && embedOrigins === undefined) return undefined;
  return {
    ...(allowEmbedding !== undefined ? { allow: allowEmbedding } : {}),
    ...(embedOrigins !== undefined ? { origins: embedOrigins } : {}),
  };
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return NextResponse.json(await getPublishState(session.user.id));
}

/** Publish or unpublish the living public CV page. */
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSameOrigin(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected" }, { status: 403 });
  }

  const rl = await enforceRateLimit(`publish:${session.user.id}`, 30, 60 * 60 * 1000);
  if (!rl.ok) {
    return NextResponse.json(
      { error: "Too many publish changes. Please wait a bit." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const read = await readJsonBodyWithLimit(req, MAX_BODY_BYTES);
  if (!read.ok) {
    return read.tooLarge
      ? NextResponse.json({ error: "Request too large" }, { status: 413 })
      : NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(read.value);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          'Expected { published: boolean, indexable?: boolean, listUnderAffiliation?: boolean, showOnInstitutionPage?: boolean, consentedRorIds?: string[] (ROR ids, max 5), shareReconciliationRows?: boolean, allowEmbedding?: boolean, embedOrigins?: string[] (sites, max 10, or ["*"] for any) }',
      },
      { status: 422 },
    );
  }

  try {
    const state = await setPublishState(
      session.user.id,
      parsed.data.published,
      parsed.data.indexable ?? false,
      parsed.data.listUnderAffiliation ?? false,
      institutionPageRequest(parsed.data),
      parsed.data.shareReconciliationRows,
      embeddingRequest(parsed.data),
    );
    return NextResponse.json(state);
  } catch (err) {
    if (err instanceof CvNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 409 });
    }
    if (err instanceof EmbedOriginError) {
      return NextResponse.json(
        { error: err.message, invalidOrigins: err.invalidOrigins },
        { status: 422 },
      );
    }
    if (err instanceof InstitutionConsentError) {
      return NextResponse.json(
        { error: err.message, unknownRorIds: err.unknownRorIds },
        { status: 422 },
      );
    }
    logger.error("api.cv_publish_failed", { err });
    return NextResponse.json({ error: "Failed to update publish state" }, { status: 500 });
  }
}
