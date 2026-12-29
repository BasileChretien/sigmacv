import type { CanonicalCv, CvItem } from "@/lib/canonical/schema";
import {
  annotateDuplicates,
  normDoi,
  relationCandidateDois,
  type DoiRelation,
} from "@/lib/canonical/duplicates";
import { versionRelationsOf } from "@/lib/crossref/record";
import { workFor, type CrossrefLookup } from "@/lib/crossref/works";

const doiOf = (it: CvItem | undefined): string | undefined => normDoi(it?.csl?.DOI ?? it?.meta.doi);

/**
 * The links `previous` recorded as asserted by Crossref that involve a DOI of `silent`. The
 * document does not say which of the two works asserted it, so one without an answer is
 * enough to keep it.
 */
function linksKept(
  previous: CanonicalCv | null | undefined,
  silent: ReadonlySet<string>,
): Array<[string, DoiRelation]> {
  const items = (previous?.sections ?? []).flatMap((s) => s.items);
  const byId = new Map(items.map((it) => [it.id, it]));
  return items.flatMap((it): Array<[string, DoiRelation]> => {
    const hint = it.meta.duplicateOf;
    if (hint?.tier !== "related") return [];
    const doi = doiOf(it);
    const target = doiOf(byId.get(hint.itemId));
    if (!doi || !target || !(silent.has(doi) || silent.has(target))) return [];
    const kind = hint.relationship === "version-of" ? "version" : "preprint-pair";
    return [[doi, { target, kind }]];
  });
}

/**
 * Layer the Crossref `relation` (Tier-2) signal onto the duplicate annotations.
 *
 * The pure build already detected identifier (`exact`) + heuristic (`strong`/
 * `weak`) duplicates. This adds the authoritative preprint↔published-version
 * link, which identifier matching CAN'T catch (those have different DOIs). It is
 * TARGETED + bounded: only the DOIs of already-ambiguous fuzzy pairs are looked
 * up (so it's O(ambiguous pairs), not O(works)), and it fails soft — a Crossref
 * hiccup leaves the link the `previous` CV had, or the heuristic verdict.
 * Re-annotation is idempotent (the detector always recomputes), so this upgrades
 * the relevant pairs to the `related` tier with a typed `preprint-of`/`version-of` relationship.
 */
export async function annotateDuplicatesWithRelations(
  cv: CanonicalCv,
  crossref: CrossrefLookup,
  previous?: CanonicalCv | null,
): Promise<CanonicalCv> {
  const dois = relationCandidateDois(cv);
  if (dois.length === 0) return cv;

  const works = await crossref.load(dois);
  const relations = new Map<string, readonly DoiRelation[]>();
  for (const doi of dois) {
    const work = workFor(works, doi);
    const rels = work ? versionRelationsOf(work) : [];
    if (rels.length > 0) relations.set(doi, rels);
  }
  const silent = new Set(dois.filter((doi) => workFor(works, doi) === undefined));
  for (const [doi, link] of linksKept(previous, silent)) {
    relations.set(doi, [...(relations.get(doi) ?? []), link]);
  }
  if (relations.size === 0) return cv;

  return annotateDuplicates(cv, { relations });
}
