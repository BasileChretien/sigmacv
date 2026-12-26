/** Patents section (review candidates). */

import { DEFAULT_SECTION_ORDER, type CvItem, type CvSection } from "../schema";
import type { PatentRecord } from "@/lib/patents/types";
import { reindexItems, makeEntryItem } from "./entryItem";

/** "<title>, <applicant> (<year>) [<publicationNumber>]" for a patent. */
function formatPatentText(p: PatentRecord): string {
  const label = p.applicants[0] ? `${p.title}, ${p.applicants[0]}` : p.title;
  const yr = p.year ? ` (${p.year})` : "";
  const num = p.publicationNumber ? ` [${p.publicationNumber}]` : "";
  return `${label}${yr}${num}`;
}

/** Normalized publication number for cross-source dedupe (strip punctuation/case). */
function normPatentNo(n: string): string {
  return n.replace(/[^a-z0-9]/gi, "").toUpperCase();
}

/**
 * Patents for the CV's Patents section, from two lanes:
 *  - `orcid` — patents the owner self-asserted on their OWN ORCID record
 *    (identifier match at the person level) → AUTO-INCLUDED (visible).
 *  - `epo` — EPO OPS inventor-name + applicant-org matches → REVIEW CANDIDATES
 *    (hidden by default with `meta.reviewFlag = "name-matched"`).
 * An EPO hit that duplicates an ORCID-asserted patent (same normalized
 * publication number) is dropped, so the invention isn't listed twice. Manual
 * entries are carried over.
 */
export function buildPatentsSection(
  patents: PatentRecord[],
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
): CvSection | null {
  const items: CvItem[] = [];
  let rank = 0;
  // Prefer the auto-included ORCID self-assertion over a duplicate EPO candidate.
  const orcidNumbers = new Set(
    patents
      .filter((p) => p.source === "orcid" && p.publicationNumber)
      .map((p) => normPatentNo(p.publicationNumber!)),
  );
  const deduped = patents.filter(
    (p) =>
      !(
        p.source === "epo" &&
        p.publicationNumber &&
        orcidNumbers.has(normPatentNo(p.publicationNumber))
      ),
  );
  const sorted = [...deduped].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  for (const p of sorted) {
    const key = (p.publicationNumber ?? p.sourceId ?? p.title).replace(/[^a-z0-9]+/gi, "-");
    const id = `patent:${p.source}:${key}`;
    const prev = prevItems.get(id);
    const it = makeEntryItem(
      id,
      p.source,
      p.publicationNumber ?? p.sourceId ?? "",
      formatPatentText(p),
      prev,
      rank++,
      p.year,
      { lastVerifiedAt: now },
    );
    if (p.source === "orcid") {
      // Self-asserted on the owner's ORCID iD → auto-included (respect a prior hide).
      items.push({ ...it, included: prev?.included ?? true });
    } else {
      // EPO name+org match → hidden review candidate until the user confirms it.
      items.push({
        ...it,
        included: prev?.included ?? false,
        meta: { ...it.meta, reviewFlag: "name-matched" },
      });
    }
  }
  for (const m of manual) {
    items.push({ ...m, order: prevItems.get(m.id)?.order ?? rank++ });
  }
  if (items.length === 0) return null;
  return {
    id: "patents",
    type: "patents",
    title: "Patents",
    visible: true,
    order: DEFAULT_SECTION_ORDER.patents,
    items: reindexItems(items),
  };
}
