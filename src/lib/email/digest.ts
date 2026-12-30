import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { logger } from "@/lib/log";
import { asLocale } from "@/lib/i18n";
import { digestEmail } from "@/lib/i18n/digestEmail";
import { safeParseCanonicalCv } from "@/lib/canonical/schema";
import { isMailerConfigured, sendMail } from "./mailer";
import { buildConfirmToken, confirmTokenUserId, verifyConfirmToken } from "./confirmToken";
import { digestFindings, type DigestFindings } from "./pendingDigest";
import { buildUnsubscribeToken, verifyUnsubscribeToken } from "./unsubscribeToken";

/**
 * The opt-in "new entries found for your CV" email: what the scheduled
 * re-syncs found while the owner was away. Strictly opt-in (default OFF), at
 * most monthly per user, only when something new was found, one-click
 * unsubscribe in every mail (RFC 8058), plain text (no tracking possible).
 *
 * The findings are collected by the re-sync (`cv/resync.ts`) into
 * `User.digestPendingIds`; see `pendingDigest.ts`. The cron calls
 * `sendDueDigests` daily; the per-user cadence below decides who is due, so the
 * schedule is robust to container restarts.
 */

/** Per-user floor between two digests (~monthly, with slack for cron jitter). */
export const DIGEST_MIN_INTERVAL_MS = 25 * 24 * 60 * 60 * 1000;
/** How many new-item titles a digest lists before "…and {n} more". */
export const DIGEST_TITLES_MAX = 5;
const DEFAULT_BATCH = 200;

export interface DigestContent {
  subject: string;
  text: string;
}

/**
 * Compose the (plain-text) digest mail, in the CV's language. Entries added
 * automatically are listed as information; only the flagged ones ask for a
 * decision. Those are counted, not named: they may be someone else's work.
 */
export function buildDigestContent(opts: {
  findings: DigestFindings;
  locale: string;
  editorUrl: string;
  unsubscribeUrl: string;
  /** The public `/p/` URL when the CV is published. */
  publicUrl?: string;
}): DigestContent {
  const { findings, editorUrl, unsubscribeUrl, publicUrl } = opts;
  const { added, toReview } = findings;
  const dg = digestEmail(opts.locale);
  const n = (s: string, count: number) => s.replace("{n}", String(count));

  const lines: string[] = [dg.dgGreeting, "", dg.dgIntro, ""];
  if (added.length > 0) {
    lines.push(n(dg.dgAdded, added.length));
    const listed = added.filter((title) => title !== "").slice(0, DIGEST_TITLES_MAX);
    for (const title of listed) lines.push(`  – ${title}`);
    if (listed.length > 0 && added.length > listed.length) {
      lines.push(`  ${n(dg.dgMore, added.length - listed.length)}`);
    }
    if (publicUrl) lines.push("", dg.dgViewPage, publicUrl);
    lines.push("");
  }
  if (toReview > 0) lines.push(n(dg.dgReview, toReview), "");
  lines.push(toReview > 0 ? dg.dgCtaReview : dg.dgCta, editorUrl);
  lines.push("", "—", dg.dgWhy, dg.dgUnsub, unsubscribeUrl, "");

  return { subject: n(dg.dgSubject, added.length + toReview), text: lines.join("\n") };
}

/**
 * Where a user's digests go: the CONFIRMED contact address first (the
 * double-opt-in notification email), else the Auth.js login email. An
 * UNCONFIRMED contact address is never used — null means undeliverable
 * (common for ORCID-only sign-ins, which rarely carry an email).
 */
export function digestAddress(user: {
  email: string | null;
  contactEmail: string | null;
  contactEmailVerifiedAt: Date | null;
}): string | null {
  if (user.contactEmail && user.contactEmailVerifiedAt) return user.contactEmail;
  return user.email ?? null;
}

export interface DigestRunSummary {
  /** False when EMAIL_SERVER/EMAIL_FROM are unset (feature dormant). */
  configured: boolean;
  considered: number;
  sent: number;
  /** Users whose findings were all decided, hidden or withdrawn since. */
  notDue: number;
  /** Opted-in users with no deliverable address (no login email, no CONFIRMED
   *  contact email) — the gap the contact-email field exists to close. */
  noAddress: number;
  failed: number;
}

/**
 * Send every due digest (bounded batch, sequential). Called by the internal
 * digest cron. `digestSentAt` is stamped ONLY on a successful send, so a
 * transient SMTP failure retries on the next run.
 */
export async function sendDueDigests(
  opts: { limit?: number; now?: Date } = {},
): Promise<DigestRunSummary> {
  const summary: DigestRunSummary = {
    configured: isMailerConfigured(),
    considered: 0,
    sent: 0,
    notDue: 0,
    noAddress: 0,
    failed: 0,
  };
  if (!summary.configured) return summary;

  const now = opts.now ?? new Date();
  const baseUrl = getEnv().AUTH_URL ?? "http://localhost:3000";
  const users = await prisma.user.findMany({
    where: {
      digestOptIn: true,
      digestPendingIds: { isEmpty: false },
      OR: [
        { digestSentAt: null },
        { digestSentAt: { lte: new Date(now.getTime() - DIGEST_MIN_INTERVAL_MS) } },
      ],
    },
    select: {
      id: true,
      email: true,
      contactEmail: true,
      contactEmailVerifiedAt: true,
      digestPendingIds: true,
      cv: { select: { document: true, published: true, publicSlug: true } },
    },
    take: opts.limit ?? DEFAULT_BATCH,
  });

  for (const user of users) {
    summary.considered++;
    const to = digestAddress(user);
    if (!to) {
      summary.noAddress++;
      continue;
    }
    const parsed = user.cv ? safeParseCanonicalCv(user.cv.document) : null;
    const findings = parsed?.success ? digestFindings(parsed.data, user.digestPendingIds) : null;
    if (!parsed?.success || !findings || findings.added.length + findings.toReview === 0) {
      summary.notDue++;
      continue;
    }
    // The digest speaks the CV's own language.
    const locale = asLocale(parsed.data.display.locale);
    const unsubscribeUrl = `${baseUrl}/api/email/unsubscribe?token=${buildUnsubscribeToken(user.id)}&lang=${locale}`;
    const publicUrl =
      user.cv?.published && user.cv.publicSlug ? `${baseUrl}/p/${user.cv.publicSlug}` : undefined;
    const content = buildDigestContent({
      findings,
      locale,
      editorUrl: `${baseUrl}/cv`,
      unsubscribeUrl,
      publicUrl,
    });
    const ok = await sendMail({
      to,
      subject: content.subject,
      text: content.text,
      unsubscribeUrl,
    });
    if (ok) {
      summary.sent++;
      await markDigestSent(user.id, user.digestPendingIds, now);
    } else {
      summary.failed++;
    }
  }

  logger.info("email.digest_run", { ...summary });
  return summary;
}

/** Stamp the send and drop what it announced, keeping any finding a re-sync
 *  recorded while the mail was going out. Someone who turned the updates off in
 *  that time had the list erased: only the stamp is written, never the list. */
async function markDigestSent(userId: string, sentIds: string[], now: Date): Promise<void> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { digestPendingIds: true },
  });
  const sent = new Set(sentIds);
  const left = (row?.digestPendingIds ?? []).filter((id) => !sent.has(id));
  const { count } = await prisma.user.updateMany({
    where: { id: userId, digestOptIn: true },
    data: { digestSentAt: now, digestPendingIds: left },
  });
  if (count > 0) return;
  await prisma.user.updateMany({ where: { id: userId }, data: { digestSentAt: now } });
}

/** Everything the account-controls digest UI needs (zeroed for unknown users). */
export interface DigestPrefs {
  optIn: boolean;
  /** The user-set notification address (pending or confirmed), if any. */
  contactEmail: string | null;
  /** Whether that address has been confirmed via the emailed link. */
  contactEmailVerified: boolean;
  /** The Auth.js login email — the fallback delivery address. */
  accountEmail: string | null;
}

/** The user's digest preferences (account page / editor toggle). */
export async function getDigestPrefs(userId: string): Promise<DigestPrefs> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { digestOptIn: true, contactEmail: true, contactEmailVerifiedAt: true, email: true },
  });
  return {
    optIn: row?.digestOptIn ?? false,
    contactEmail: row?.contactEmail ?? null,
    contactEmailVerified: Boolean(row?.contactEmail && row?.contactEmailVerifiedAt),
    accountEmail: row?.email ?? null,
  };
}

/** Set the digest opt-in (authenticated route). Either way the collection starts
 *  afresh: off keeps nothing, on announces only what is found from then on. */
export async function setDigestOptIn(userId: string, optIn: boolean): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: { digestOptIn: optIn, digestPendingIds: [], digestKnownIds: [] },
  });
}

/**
 * Set (or clear, with "") the user's contact email. A new address is stored
 * PENDING — `contactEmailVerifiedAt` is reset and a confirmation link is
 * mailed to the address itself (double opt-in: digests only ever go to an
 * address whose owner clicked that link). Returns whether the confirmation
 * mail was handed to SMTP (false also when the mailer is unconfigured).
 */
export async function requestContactEmail(
  userId: string,
  email: string,
  locale: string,
): Promise<{ confirmationSent: boolean; verified: boolean }> {
  if (email === "") {
    await prisma.user.update({
      where: { id: userId },
      data: { contactEmail: null, contactEmailVerifiedAt: null },
    });
    return { confirmationSent: false, verified: false };
  }

  // Already confirmed, perhaps from the mailbox while the editor stayed open:
  // asking again must not undo it.
  const current = await prisma.user.findUnique({
    where: { id: userId },
    select: { contactEmail: true, contactEmailVerifiedAt: true },
  });
  if (current?.contactEmail === email && current.contactEmailVerifiedAt) {
    return { confirmationSent: false, verified: true };
  }

  await prisma.user.update({
    where: { id: userId },
    data: { contactEmail: email, contactEmailVerifiedAt: null },
  });

  const dg = digestEmail(asLocale(locale));
  const baseUrl = getEnv().AUTH_URL ?? "http://localhost:3000";
  const confirmUrl = `${baseUrl}/api/email/confirm?token=${buildConfirmToken(userId, email)}&lang=${asLocale(locale)}`;
  const confirmationSent = await sendMail({
    to: email,
    subject: dg.ceSubject,
    text: [dg.dgGreeting, "", dg.ceIntro, confirmUrl, "", dg.ceIgnore, ""].join("\n"),
  });
  return { confirmationSent, verified: false };
}

/**
 * Confirm a contact email from the mailed link (no session — the signed token
 * is the authorization). The token signs the address without carrying it, so it
 * is checked against the user's CURRENT pending address: a stale link can never
 * verify an address the user has since replaced. Idempotent for repeat clicks.
 */
export async function confirmContactEmailByToken(
  token: unknown,
  now = Date.now(),
): Promise<boolean> {
  const userId = confirmTokenUserId(token);
  if (userId === null) return false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { contactEmail: true },
  });
  if (!user?.contactEmail || !verifyConfirmToken(token, user.contactEmail, now)) return false;
  const { count } = await prisma.user.updateMany({
    where: { id: userId, contactEmail: user.contactEmail },
    data: { contactEmailVerifiedAt: new Date(now) },
  });
  return count > 0;
}

/**
 * One-click unsubscribe by signed token (no session). Idempotent; true when
 * the token verified (even if the user row is already gone — the outcome the
 * clicker wanted holds either way).
 */
export async function unsubscribeByToken(token: unknown): Promise<boolean> {
  const userId = verifyUnsubscribeToken(token);
  if (!userId) return false;
  await prisma.user.updateMany({
    where: { id: userId },
    data: { digestOptIn: false, digestPendingIds: [], digestKnownIds: [] },
  });
  return true;
}
