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

function doiKey(item: CvItem): string | null {
  const doi = item.csl?.DOI;
  if (typeof doi !== "string" || doi === "") return null;
  return doi.toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
}

function allItems(cv: CanonicalCv): CvItem[] {
  return cv.sections.flatMap((s) => s.items);
}

/**
 * Ids of the items in `next` the previous document did not have. An item whose
 * DOI was already listed is the same work under a new id (OpenAlex merges its
 * records), not a finding.
 */
export function newItemIds(prev: CanonicalCv, next: CanonicalCv): string[] {
  const before = allItems(prev);
  const ids = new Set(before.map((it) => it.id));
  const dois = new Set(before.map(doiKey).filter((d) => d !== null));
  return allItems(next)
    .filter((it) => {
      const doi = doiKey(it);
      return !ids.has(it.id) && !(doi !== null && dois.has(doi));
    })
    .map((it) => it.id);
}

/** The pending findings, split by what they ask of the owner. */
export interface DigestFindings {
  /** Titles now shown on the CV: nothing to do. */
  added: string[];
  /** How many carry a review flag: the owner decides. A count, no titles. */
  toReview: number;
}

/** Sort the pending ids by the state their items are in NOW. Pure. */
export function digestFindings(cv: CanonicalCv, pendingIds: readonly string[]): DigestFindings {
  const pending = new Set(pendingIds);
  const findings: DigestFindings = { added: [], toReview: 0 };
  for (const section of cv.sections) {
    for (const item of section.items) {
      if (!pending.has(item.id) || item.notMine) continue;
      if (item.meta.reviewFlag) findings.toReview++;
      else if (item.included && section.visible) {
        const title = item.csl?.title ?? itemDisplayText(item) ?? "";
        findings.added.push(stripInlineMarkup(title).trim());
      }
    }
  }
  return findings;
}

/** Remember findings for the next digest. The opt-in is part of the write's own
 *  condition, so one withdrawn while the sync ran records nothing. */
export async function recordPendingFindings(userId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await prisma.user.updateMany({
    where: { id: userId, digestOptIn: true },
    data: { digestPendingIds: { push: ids.slice(0, PENDING_IDS_MAX) } },
  });
}

/** The owner opened the editor, where the entries are: nothing left to announce. */
export async function clearPendingFindings(userId: string): Promise<void> {
  await prisma.user.updateMany({
    where: { id: userId, digestPendingIds: { isEmpty: false } },
    data: { digestPendingIds: [] },
  });
}
