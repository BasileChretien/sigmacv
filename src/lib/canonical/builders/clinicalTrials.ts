/** Clinical Trials section (review candidates). */

import { DEFAULT_SECTION_ORDER, type CvItem, type CvSection } from "../schema";
import type { ExternalTrial } from "@/lib/trials/types";
import { reindexItems, makeEntryItem, grantYears } from "./entryItem";

/** "<title>, <sponsor> [<registryId>] <phase> (<years>)" for a clinical trial. */
function formatTrialText(t: ExternalTrial): string {
  const label = t.sponsor ? `${t.title}, ${t.sponsor}` : t.title;
  const tail = [t.phase, grantYears(t.startYear, t.endYear)].filter(Boolean).join(" ");
  return `${label} [${t.registryId}]${tail ? ` ${tail}` : ""}`;
}

/**
 * Clinical Trials where the account holder is an investigator. Registry-sourced
 * (ClinicalTrials.gov) and matched by NAME + organization — so every entry is a
 * REVIEW CANDIDATE: hidden by default with `meta.reviewFlag = "name-matched"`,
 * never auto-included. Manual entries are carried over.
 */
export function buildClinicalTrialsSection(
  trials: ExternalTrial[],
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
): CvSection | null {
  const items: CvItem[] = [];
  let rank = 0;
  const sorted = [...trials].sort((a, b) => (b.startYear ?? 0) - (a.startYear ?? 0));
  for (const t of sorted) {
    const id = `trial:${t.source}:${t.registryId.replace(/[^a-z0-9]+/gi, "-")}`;
    const prev = prevItems.get(id);
    // ExternalTrial.source ("clinicaltrials" | "ctis") IS the canonical item source.
    const it = makeEntryItem(
      id,
      t.source,
      t.registryId,
      formatTrialText(t),
      prev,
      rank++,
      t.startYear,
      { lastVerifiedAt: now },
    );
    items.push({
      ...it,
      included: prev?.included ?? false,
      meta: { ...it.meta, reviewFlag: "name-matched", type: t.phase },
    });
  }
  for (const m of manual) {
    items.push({ ...m, order: prevItems.get(m.id)?.order ?? rank++ });
  }
  if (items.length === 0) return null;
  return {
    id: "clinical-trials",
    type: "clinical-trials",
    title: "Clinical Trials",
    visible: true,
    order: DEFAULT_SECTION_ORDER["clinical-trials"],
    items: reindexItems(items),
  };
}
