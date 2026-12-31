import { enforceRateLimit } from "@/lib/rateLimitStore";
import { clientIp } from "@/lib/security/clientIp";
import { publicNoticeResponse } from "./noticePage";

/**
 * Shared rate-limit + client-IP helpers for the public living-page routes
 * (`/p/[slug]` and `/p/[slug]/og`). Both anonymous and render-heavy, so they
 * share ONE per-IP + global ceiling under the same `pubpage:` buckets — a flood
 * hitting either surface counts against the same limit. The embed route
 * (`/p/[slug]/embed`) has the same ceilings under `embed:` buckets of its own.
 */

// Anonymous + render-heavy: bound per-IP request rate so a flood (especially of
// random/invalid slugs, which bypass the render cache) can't pin the process.
const PUBPAGE_MAX = 120;
const PUBPAGE_WINDOW_MS = 60_000; // 1 minute
// A second, GLOBAL ceiling across all IPs — bounds a distributed flood that
// rotates source IPs (each IP staying under the per-IP cap).
const PUBPAGE_GLOBAL_MAX = 3_000;
const PUBPAGE_GLOBAL_WINDOW_MS = 60_000;

/** The outcome of the shared public-page rate-limit check. */
export type PubRateLimitOutcome = { ok: true } | { ok: false; retryAfterSec: number };

/**
 * Apply the per-IP then global public-page limit for `req`. Returns `{ ok: true }`
 * to proceed, or the `Retry-After` seconds when either ceiling is exceeded.
 */
export async function enforcePubPageRateLimit(req: Request): Promise<PubRateLimitOutcome> {
  return enforcePubPageRateLimitForIp(clientIp(req));
}

/** The same limit for a client IP. The institution surfaces have buckets of
 *  their own (`app/i/institutionRateLimit.ts`), so a scan of ROR ids can
 *  never spend this ceiling. */
async function enforcePubPageRateLimitForIp(ip: string): Promise<PubRateLimitOutcome> {
  return enforceBuckets("pubpage", ip);
}

/**
 * The embed route's limit (`/p/[slug]/embed`): the same ceilings under buckets
 * of its own. Embeds are shown on pages SigmaCV does not control, so a busy one
 * must never spend the ceiling every public page shares.
 */
export async function enforceEmbedRateLimit(req: Request): Promise<PubRateLimitOutcome> {
  return enforceBuckets("embed", clientIp(req));
}

/** Per-IP, then global, under one bucket prefix. */
async function enforceBuckets(prefix: string, ip: string): Promise<PubRateLimitOutcome> {
  const rl = await enforceRateLimit(`${prefix}:${ip}`, PUBPAGE_MAX, PUBPAGE_WINDOW_MS);
  if (!rl.ok) return { ok: false, retryAfterSec: rl.retryAfterSec };
  const grl = await enforceRateLimit(
    `${prefix}:global`,
    PUBPAGE_GLOBAL_MAX,
    PUBPAGE_GLOBAL_WINDOW_MS,
  );
  if (!grl.ok) return { ok: false, retryAfterSec: grl.retryAfterSec };
  return { ok: true };
}

/** A 429 response with a `Retry-After` header (styled, noindex HTML body). */
export function tooManyRequests(retryAfterSec: number): Response {
  return publicNoticeResponse(
    429,
    "Too many requests",
    "There have been a lot of requests to this page in a short time. Please wait a moment and try again.",
    { "Retry-After": String(retryAfterSec) },
  );
}

/**
 * Server-generated public slugs are always `^[a-z0-9][a-z0-9-]*$`. Reject
 * anything else BEFORE it reaches the DB lookup or a response header — a crafted
 * slug (quotes/CRLF/path chars) must never reach the Content-Disposition
 * filename (header-injection / quote-breakout) and is treated as not-found.
 */
const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
export function isValidPublicSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}
