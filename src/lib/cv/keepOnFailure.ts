import type { CanonicalCv, CvItem, CvSection } from "@/lib/canonical/schema";

/**
 * A source that did not answer says nothing about the researcher's record, yet
 * every client fails soft to an empty list, which the build reads as "no longer
 * there". The clients therefore report a failure, and this step puts back what the
 * previous document held from that source, curation included.
 */

/**
 * The sources matched by the owner's own ORCID iD, by the key they are timed under,
 * with the prefix of the item ids each one builds. The registries matched by name
 * (UKRI, NIH, NSF, trials, EPO) are not covered.
 */
const ITEM_ID_PREFIX = {
  datacite: "dataset:datacite:",
  openaire: "dataset:openaire:",
  dblp: "conference:dblp:",
  "crossref.grants": "grant:crossref:",
  "crossref.reviews": "peer-review:crossref:",
  "orcid.positions": "position:orcid:",
  "orcid.education": "education:orcid:",
  "orcid.distinctions": "award:orcid:",
  "orcid.invited": "talk:orcid:",
  "orcid.service": "service:orcid:",
  "orcid.peerReviews": "peer-review:orcid:",
  "orcid.fundings": "grant:orcid:",
  "orcid.patents": "patent:orcid:",
} as const;

export type KeptSource = keyof typeof ITEM_ID_PREFIX;

/** A shorter title is too common to say that two records are the same output. */
const MIN_TITLE_LENGTH = 15;

const plain = (s: string | undefined): string =>
  (s ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const doiOf = (it: CvItem): string => (it.csl?.DOI ?? it.meta.doi ?? "").toLowerCase();

/** What identifies the kept items, to recognise another source's copy of one. */
interface KeptKeys {
  dois: ReadonlySet<string>;
  awards: ReadonlySet<string>;
  institutions: ReadonlySet<string>;
  texts: readonly string[];
}

function keysOf(kept: readonly CvItem[]): KeptKeys {
  const set = (values: string[]) => new Set(values.filter(Boolean));
  return {
    dois: set(kept.map(doiOf)),
    awards: set(kept.map((it) => plain(it.meta.awardId))),
    institutions: set(
      kept.filter((it) => it.id.startsWith("position:")).map((it) => plain(it.meta.institution)),
    ),
    texts: kept.map((it) => plain(it.displayText)),
  };
}

/**
 * Whether a NEW item is another source's copy of a kept one. While a source answers,
 * the build drops these copies itself; with it silent they come through. A deposit's
 * OpenAlex copy may carry a sibling DOI, so its title counts too, except among the
 * publications: a data paper is often titled like its dataset.
 */
function isCopyOfKept(it: CvItem, section: CvSection, keys: KeptKeys): boolean {
  if (keys.dois.has(doiOf(it))) return true;
  if (it.meta.awardId && keys.awards.has(plain(it.meta.awardId))) return true;
  if (it.id.startsWith("position:openalex:")) {
    return keys.institutions.has(plain(it.meta.institution));
  }
  const title = section.type === "publications" ? "" : plain(it.csl?.title);
  return title.length >= MIN_TITLE_LENGTH && keys.texts.some((text) => text.includes(title));
}

/**
 * `cv` with the items the previous document held from the `failed` sources put back
 * where they were, and without the new copies of them other sources brought in.
 * Returns `cv` itself when nothing failed or there is nothing to keep. A source that
 * answered, even with nothing, is not concerned.
 */
export function keepItemsOfFailedSources(
  cv: CanonicalCv,
  previous: CanonicalCv | null | undefined,
  failed: ReadonlySet<KeptSource>,
): CanonicalCv {
  if (!previous || failed.size === 0) return cv;
  const prefixes = [...failed].map((source) => ITEM_ID_PREFIX[source]);
  const isKept = (it: CvItem) =>
    it.source !== "manual" && prefixes.some((prefix) => it.id.startsWith(prefix));
  const kept = previous.sections.flatMap((s) => s.items).filter(isKept);
  if (kept.length === 0) return cv;

  const previousIds = new Set(previous.sections.flatMap((s) => s.items.map((it) => it.id)));
  const builtIds = new Set(cv.sections.flatMap((s) => s.items.map((it) => it.id)));
  const keys = keysOf(kept);

  const missingFrom = (sectionId: string): CvItem[] =>
    (previous.sections.find((s) => s.id === sectionId)?.items ?? []).filter(
      (it) => isKept(it) && !builtIds.has(it.id),
    );
  const sections = cv.sections.map((section) => {
    const own = section.items.filter(
      (it) =>
        it.source === "manual" ||
        previousIds.has(it.id) ||
        isKept(it) ||
        !isCopyOfKept(it, section, keys),
    );
    const missing = missingFrom(section.id);
    if (missing.length === 0 && own.length === section.items.length) return section;
    const items = [...missing, ...own]
      .sort((a, b) => a.order - b.order)
      .map((it, order) => ({ ...it, order }));
    return { ...section, items };
  });
  // A section the build left out whole is carried over by the build itself.
  return {
    ...cv,
    sections,
    provenance: {
      ...cv.provenance,
      sources: [...new Set([...cv.provenance.sources, ...kept.map((it) => it.source)])],
    },
  };
}
