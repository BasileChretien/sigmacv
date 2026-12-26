import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "@/lib/env";

/**
 * Signed tokens for the contact-email DOUBLE OPT-IN: the link mailed to a
 * newly-entered notification address proves the recipient controls it before
 * any digest is ever sent there. Same construction family as
 * `unsubscribeToken.ts` (AUTH_SECRET-keyed HMAC) but deliberately incompatible:
 * a different purpose string is part of the signed input. Unlike unsubscribe
 * links, these EXPIRE — a confirmation must be a fresh, deliberate act.
 *
 * The address is part of what is signed but is NOT in the token: a URL ends up
 * in server logs and browser histories. The verifier therefore needs the
 * account's pending address, which also means a link for a replaced address
 * cannot verify.
 */

const PURPOSE = "confirm-contact-email";
export const CONFIRM_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const TOKEN_MAX = 512;
const USER_ID_MAX = 128;

function sign(userId: string, expires: number, email: string): Buffer {
  return createHmac("sha256", getEnv().AUTH_SECRET)
    .update(JSON.stringify([PURPOSE, userId, expires, email]))
    .digest();
}

/** Token for the confirmation URL (`?token=…`): `id.expiry.signature`. */
export function buildConfirmToken(userId: string, email: string, now = Date.now()): string {
  const expires = now + CONFIRM_TOKEN_TTL_MS;
  const id = Buffer.from(userId, "utf8").toString("base64url");
  return `${id}.${expires}.${sign(userId, expires, email).toString("base64url")}`;
}

/** The account a token CLAIMS to be for. Unverified: only good for looking up
 *  the pending address that {@link verifyConfirmToken} needs. */
export function confirmTokenUserId(token: unknown): string | null {
  if (typeof token !== "string" || token.length === 0 || token.length > TOKEN_MAX) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const userId = Buffer.from(parts[0]!, "base64url").toString("utf8");
  return userId && userId.length <= USER_ID_MAX ? userId : null;
}

/** Whether the token confirms `email` for the account it names, and is unexpired. */
export function verifyConfirmToken(token: unknown, email: string, now = Date.now()): boolean {
  const userId = confirmTokenUserId(token);
  if (userId === null) return false;
  const [, expiry, signature] = (token as string).split(".") as [string, string, string];
  if (!/^\d{1,16}$/.test(expiry)) return false;
  const expires = Number(expiry);
  const sig = Buffer.from(signature, "base64url");
  const expected = sign(userId, expires, email);
  return sig.length === expected.length && timingSafeEqual(sig, expected) && now <= expires;
}
