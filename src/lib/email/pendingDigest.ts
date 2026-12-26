import { itemDisplayText, type CanonicalCv, type CvItem } from "@/lib/canonical/schema";
import { prisma } from "@/lib/db";
import { stripInlineMarkup } from "@/lib/text/markup";

/**
 * What the scheduled re-syncs found for an account that asked for the email
 * updates, kept until it is told. `Cv.lastSyncReport` cannot serve: every sync
 * replaces it, so in a month of daily syncs all but the last day's findings
 * would be gone when the email is due.
 *
 * Only item ids are kept. Titles, and whether an entry is on the CV or waits
 * for a decision, are read from the document when the email is composed, so an
 * entry decided or withdrawn in between is never announced.
 */

/** Cap on the ids one sync may add (a first ORCID link can bring thousands). */
export const PENDING_IDS_MAX = 500;

/** A dataset or a talk has no CSL record: its DOI is in `meta`. */
function doiKey(item: CvItem): string | null {
  const doi = item.csl?.DOI ?? item.meta.doi;
  if (typeof doi !== "string" || doi === "") return null;
  return doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
}

function allItems(cv: CanonicalCv): CvItem[] {
  return cv.sections.flatMap((s) => s.items);
}

/** What an account's earlier scheduled syncs left behind. */
export interface DigestMemory {
  /** Ids those syncs saw, whether or not the CV still holds them. */
  known: readonly string[];
  /** Ids waiting to be announced. */
  pending: readonly string[];
}

/**
 * Ids to announce after a sync took the CV from `prev` to `next`: items never
 * seen before. Absent from `prev` is not enough. A source that failed once
 * drops its entries until the next sync, hence `known`; and OpenAlex merges its
 * records, so a DOI already listed is the same work under a new id. That new id
 * takes over only from one still waiting to be announced.
 */
export function newItemIds(prev: CanonicalCv, next: CanonicalCv, memory: DigestMemory): string[] {
  const before = allItems(prev);
  const seen = new Set([...before.map((it) => it.id), ...memory.known]);
  const pending = new Set(memory.pending);
  const idByDoi = new Map<string, string>();
  for (const it of before) {
    const doi = doiKey(it);
    if (doi !== null) idByDoi.set(doi, it.id);
  }
  return allItems(next)
    .filter((it) => {
      if (seen.has(it.id)) return false;
      const doi = doiKey(it);
      const earlierId = doi === null ? undefined : idByDoi.get(doi);
      return earlierId === undefined || pending.has(earlierId);
    })
    .map((it) => it.id);
}

/** The pending findings, split by what they ask of the owner. */
export interface DigestFindings {
  /** Titles now shown on the CV: nothing to do. */
  added: string[];
  /** How many carry a review flag nobody has settled yet. A count, no titles. */
  toReview: number;
}

/** Sort the pending ids by the state their items are in NOW. Pure. */
export function digestFindings(cv: CanonicalCv, pendingIds: readonly string[]): DigestFindings {
  const pending = new Set(pendingIds);
  const findings: DigestFindings = { added: [], toReview: 0 };
  for (const section of cv.sections) {
    for (const item of section.items) {
      if (!pending.has(item.id) || item.notMine || item.reviewedAt) continue;
      if (item.meta.reviewFlag) findings.toReview++;
      else if (item.included && section.visible) {
        const title = item.csl?.title ?? itemDisplayText(item) ?? "";
        findings.added.push(stripInlineMarkup(title).trim());
      }
    }
  }
  return findings;
}

/**
 * Keep what a scheduled sync found for the next digest. The opt-in is part of
 * the write's own condition, so one withdrawn meanwhile records nothing.
 *
 * The first scheduled sync after an opt-in announces nothing and only records
 * what the CV holds. The stored CV may be a year old, so most of what that sync
 * brings is not new, and news read off it would be false. The price: an entry
 * that really is new in it is never announced, only shown in the editor.
 */
export async function recordScheduledSync(
  userId: string,
  before: CanonicalCv,
  after: CanonicalCv,
): Promise<void> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { digestKnownIds: true, digestPendingIds: true },
  });
  if (!row) return;
  const isFirstCheck = row.digestKnownIds.length === 0;
  const found = isFirstCheck
    ? []
    : newItemIds(before, after, { known: row.digestKnownIds, pending: row.digestPendingIds });
  const known = new Set(row.digestKnownIds);
  for (const it of [...allItems(before), ...allItems(after)]) known.add(it.id);
  if (known.size === row.digestKnownIds.length) return; // nothing new, a fortiori nothing found
  await prisma.user.updateMany({
    where: { id: userId, digestOptIn: true },
    data: {
      digestKnownIds: [...known],
      ...(found.length > 0 ? { digestPendingIds: { push: found.slice(0, PENDING_IDS_MAX) } } : {}),
    },
  });
}

/** The owner opened the editor, where the entries are: nothing left to announce. */
export async function clearPendingFindings(userId: string): Promise<void> {
  await prisma.user.updateMany({
    where: { id: userId, digestPendingIds: { isEmpty: false } },
    data: { digestPendingIds: [] },
  });
}
