import { unsubscribeByToken } from "@/lib/email/digest";
import { emailLinkPage, linkLocale } from "@/lib/email/linkPage";
import { verifyUnsubscribeToken } from "@/lib/email/unsubscribeToken";
import { digestEmail } from "@/lib/i18n/digestEmail";
import { enforceRateLimit } from "@/lib/rateLimitStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Per-token throttle: the only action is turning OFF an opt-in, so this just
// bounds abuse of the endpoint as a request amplifier.
const UNSUB_MAX = 10;
const UNSUB_WINDOW_MS = 60 * 60 * 1000;

/**
 * What the link in the email opens: a question and a button. Opening it changes
 * nothing, because mail scanners open every link of a message and would turn the
 * updates off for someone who never clicked. Not throttled for the same reason:
 * a scanner must not use up the attempts of the person who presses the button.
 */
export function GET(req: Request) {
  const url = new URL(req.url);
  const locale = linkLocale(url);
  const s = digestEmail(locale);
  return verifyUnsubscribeToken(url.searchParams.get("token"))
    ? emailLinkPage(s.unAsk, 200, locale, s.unButton)
    : emailLinkPage(s.unInvalid, 400, locale);
}

/**
 * The button of that page, and the mail client's own unsubscribe, which POSTs to
 * the same URL without asking (RFC 8058). Deliberately session-LESS: the signed
 * token is the authorization (HMAC over the userId, see `unsubscribeToken.ts`),
 * because the click can come from any device. The only effect is turning the
 * opt-in off — idempotent and harmless to repeat.
 */
export async function POST(req: Request) {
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
