/** Conference Presentations section (DBLP). */

import { DEFAULT_SECTION_ORDER, type CvItem, type CvSection } from "../schema";
import type { DblpConferencePaper } from "@/lib/dblp/client";
import { reindexItems, makeEntryItem } from "./entryItem";

/** "<title>. <venue> (<year>)" for a DBLP conference paper. */
function formatConferenceText(p: DblpConferencePaper): string {
  const head = p.venue ? `${p.title}. ${p.venue}` : p.title;
  const yr = p.year ? ` (${p.year})` : "";
  return `${head}${yr}`;
}

/**
 * Conference Presentations from DBLP (resolved ORCID→PID, so ORCID-matched and
 * auto-included). Manual entries are carried over.
 */
export function buildConferenceSection(
  papers: DblpConferencePaper[],
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
): CvSection | null {
  const items: CvItem[] = [];
  let rank = 0;
  const sorted = [...papers].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  for (const p of sorted) {
    const id = `conference:dblp:${p.key.replace(/[^a-z0-9]+/gi, "-")}`;
    const it = makeEntryItem(
      id,
      "dblp",
      p.key,
      formatConferenceText(p),
      prevItems.get(id),
      rank++,
      p.year,
      { lastVerifiedAt: now },
    );
    items.push(p.doi ? { ...it, meta: { ...it.meta, doi: p.doi } } : it);
  }
  for (const m of manual) {
    items.push({ ...m, order: prevItems.get(m.id)?.order ?? rank++ });
  }
  if (items.length === 0) return null;
  return {
    id: "conference",
    type: "conference",
    title: "Conference Presentations",
    visible: true,
    order: DEFAULT_SECTION_ORDER.conference,
    items: reindexItems(items),
  };
}
