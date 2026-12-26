import { confirmContactEmailByToken } from "@/lib/email/digest";
import { emailLinkPage, linkLocale } from "@/lib/email/linkPage";
import { digestEmail } from "@/lib/i18n/digestEmail";
import { enforceRateLimit } from "@/lib/rateLimitStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CONFIRM_MAX = 10;
const CONFIRM_WINDOW_MS = 60 * 60 * 1000;

/**
 * Contact-email confirmation landing (double opt-in). Session-LESS by design —
 * the click comes from the mailbox being verified, possibly on another device;
 * the signed, expiring token (HMAC over userId+email, see `confirmToken.ts`)
 * is the authorization. Only succeeds while the address is still the user's
 * pending contact email, so a stale link can't verify a replaced address.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  const locale = linkLocale(url);
  const s = digestEmail(locale);
  const rl = await enforceRateLimit(
    `confirm:${token.slice(0, 32)}`,
    CONFIRM_MAX,
    CONFIRM_WINDOW_MS,
  );
  if (!rl.ok) {
    return emailLinkPage(s.linkBusy, 429, locale);
  }
  const ok = await confirmContactEmailByToken(token);
  return ok ? emailLinkPage(s.ceDone, 200, locale) : emailLinkPage(s.ceInvalid, 400, locale);
}
