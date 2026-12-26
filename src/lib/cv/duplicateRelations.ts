import type { CanonicalCv } from "@/lib/canonical/schema";
import {
  annotateDuplicates,
  relationCandidateDois,
  type DoiRelation,
} from "@/lib/canonical/duplicates";
import { versionRelationsOf } from "@/lib/crossref/record";
import { workFor, type CrossrefLookup } from "@/lib/crossref/works";

/**
 * Layer the Crossref `relation` (Tier-2) signal onto the duplicate annotations.
 *
 * The pure build already detected identifier (`exact`) + heuristic (`strong`/
 * `weak`) duplicates. This adds the authoritative preprint↔published-version
 * link, which identifier matching CAN'T catch (those have different DOIs). It is
 * TARGETED + bounded: only the DOIs of already-ambiguous fuzzy pairs are looked
 * up (so it's O(ambiguous pairs), not O(works)), and it fails soft — a Crossref
 * hiccup just leaves the heuristic verdict in place. Re-annotation is idempotent
 * (the detector always recomputes), so this upgrades the relevant pairs to the
 * `related` tier with a typed `preprint-of`/`version-of` relationship.
 */
export async function annotateDuplicatesWithRelations(
  cv: CanonicalCv,
  crossref: CrossrefLookup,
): Promise<CanonicalCv> {
  const dois = relationCandidateDois(cv);
  if (dois.length === 0) return cv;

  // Fail-soft: an unanswered DOI just keeps its build-time (identifier +
  // heuristic) annotation.
  const works = await crossref.load(dois);
  const relations = new Map<string, readonly DoiRelation[]>();
  for (const doi of dois) {
    const work = workFor(works, doi);
    const rels = work ? versionRelationsOf(work) : [];
    if (rels.length > 0) relations.set(doi, rels);
  }
  if (relations.size === 0) return cv;

  return annotateDuplicates(cv, { relations });
}
