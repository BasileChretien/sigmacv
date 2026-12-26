import type { NextResponse } from "next/server";
import { unsubscribeByToken } from "@/lib/email/digest";
import { emailLinkPage, linkLocale } from "@/lib/email/linkPage";
import { digestEmail } from "@/lib/i18n/digestEmail";
import { enforceRateLimit } from "@/lib/rateLimitStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Per-token throttle: the only action is turning OFF an opt-in, so this just
// bounds abuse of the endpoint as a request amplifier.
const UNSUB_MAX = 10;
const UNSUB_WINDOW_MS = 60 * 60 * 1000;

/**
 * One-click digest unsubscribe. Deliberately session-LESS: the signed token in
 * the mailed link is the authorization (HMAC over the userId, see
 * `unsubscribeToken.ts`), because the click can come from any device or from a
 * mail client's automated one-click POST (RFC 8058). The only effect is
 * `digestOptIn = false` — idempotent and harmless to repeat.
 */
async function handle(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const locale = linkLocale(url);
  const s = digestEmail(locale);
  const rl = await enforceRateLimit(`unsub:${token.slice(0, 32)}`, UNSUB_MAX, UNSUB_WINDOW_MS);
  if (!rl.ok) {
    return emailLinkPage(s.linkBusy, 429, locale);
  }
  const ok = await unsubscribeByToken(token);
  return ok ? emailLinkPage(s.unDone, 200, locale) : emailLinkPage(s.unInvalid, 400, locale);
}

export async function GET(req: Request) {
  return handle(req);
}

/** RFC 8058 one-click unsubscribe — mail clients POST to the same URL. */
export async function POST(req: Request) {
  return handle(req);
}
