/** Editorial roles section (Open Editors Plus). */

import type { CvItem, CvSection } from "../schema";
import type { EditorialRole } from "@/lib/oep/client";
import { normInstitution, reindexItems, makeEntryItem } from "./entryItem";

/**
 * Build the editorial-roles section. Roles come from the Open Editors Plus
 * dataset (the OepEditorialRole table, populated by `npm run oep:import`); the
 * user's own manually-added editorial entries are always carried over too — so
 * the section works even with no OEP data. Returns null only when there are
 * neither.
 *
 * Each OEP role gets a STABLE content-based id (journal + role) and goes through
 * `makeEntryItem`, so the user's curation — Hide AND a "not mine" assertion (OEP
 * attributed this editorship to the wrong ORCID) with its reason — survives a
 * re-sync even if the dataset's row order changes. Editorial roles are a
 * third-party identifier match, so "not mine" is a real disambiguation signal,
 * exactly like publications.
 *
 * Roles arrive in two tiers (see src/lib/oep/client.ts). A `trust` of "scraped"
 * means the publisher printed that ORCID on the masthead — auto-included.
 * "propagated" and "openalex" mean OEP inferred the attribution, so those are
 * REVIEW CANDIDATES: hidden by default with `meta.reviewFlag = "name-matched"`,
 * never auto-included. Only ~38% of OEP rows carry a scraped ORCID, so without
 * the second tier most editorships — including three fifths of editor-in-chief
 * records — would never surface at all.
 *
 * Roles with no `trust` are the user's own manual entries, treated as scraped.
 * When both tiers describe the same editorship the scraped one wins.
 */
export function buildEditorialSection(
  roles: EditorialRole[],
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
): CvSection | null {
  const key = (s: string) => normInstitution(s).replace(/[^a-z0-9]+/g, "-");
  const items: CvItem[] = [];
  const seen = new Set<string>();
  let rank = 0;
  // Scraped roles first, so a weaker duplicate of the same editorship never
  // displaces the auto-included one.
  const ordered = [...roles].sort(
    (a, b) => Number(a.trust && a.trust !== "scraped") - Number(b.trust && b.trust !== "scraped"),
  );
  for (const r of ordered) {
    const years = r.startYear ? ` (${r.startYear}–${r.endYear ?? "present"})` : "";
    const id = `editorial:${key(r.journal)}:${key(r.role)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const prev = prevItems.get(id);
    const it = makeEntryItem(
      id,
      "oep",
      "oep",
      `${r.role}, ${r.journal}${years}`,
      prev,
      rank++,
      undefined,
      { lastVerifiedAt: now },
    );
    if (!r.trust || r.trust === "scraped") {
      // The publisher printed this ORCID → auto-included (respect a prior hide).
      items.push(it);
    } else {
      // Attribution inferred by OEP (propagated ORCID, or an OpenAlex author
      // matched from name+institution) → hidden review candidate until the user
      // confirms it. Still an identifier match, just a softer one.
      //
      // NOTE the flag is REUSED, not accurate here. "name-matched" is the right
      // word for grants / trials / patents, which really are matched on name +
      // organisation. OEP never matches a name as text (see oep/client.ts), so
      // the flag names the BEHAVIOUR these rows share — hidden, awaiting the
      // user's decision — not their provenance. Anything user-facing must branch
      // on `source === "oep"` and say "inferred identifier", never "matched by
      // name": see reviewHintOepInferred. Kept as one flag deliberately — the two
      // provenances need identical handling everywhere else (counts, targets,
      // dismissal, badges), and a second flag would duplicate all of it to change
      // one sentence.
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
    id: "editorial",
    type: "editorial",
    title: "Editorial Roles",
    visible: true,
    order: 6,
    items: reindexItems(items),
  };
}
