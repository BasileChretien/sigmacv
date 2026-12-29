import {
  doubleOf,
  entryReplacedHere,
  extendsDepositDoi,
  isDepositOnShow,
} from "@/lib/canonical/build";
import type { CanonicalCv, CvItem, CvSection } from "@/lib/canonical/schema";
import type { DataciteOutput } from "@/lib/datacite/client";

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

/** Whether `it` was built from `source`. An entry the owner added by hand never is. */
const isFrom = (it: CvItem, source: KeptSource): boolean =>
  it.source !== "manual" && it.id.startsWith(ITEM_ID_PREFIX[source]);

/** Whether `cv` holds an entry from `source`, which it would keep if it did not answer. */
export function holdsItemsFrom(cv: CanonicalCv | null | undefined, source: KeptSource): boolean {
  return !!cv?.sections.some((s) => s.items.some((it) => isFrom(it, source)));
}

/** How long a deposit waits for OpenAIRE. It counts as silent at every sync for an author
 *  with more records than one answer holds. */
const MAX_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

/** A shorter title is too common to say that two records are the same output. */
const MIN_TITLE_LENGTH = 15;

const plain = (s: string | undefined): string =>
  (s ?? "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A release number, with what follows it: "owner/repo: v2.0", "Tool v2 - name". The
 *  small "v" is required: a bare number may be a date, and "V1" an area of the brain. */
const VERSION = String.raw`[\s:,(-]{1,3}v\d+(?:\.\d+)*\b.*`;
/** Longer titles are only looked for as they are, release number included. */
const MAX_SHORT_TITLE = 200;

/**
 * Whether the deposit entry `text`, "<authors>. <title>. <publisher> (<year>) [<type>]…",
 * carries `title`, release number aside: two versions are the same deposit. This is what
 * recognises a title too short to be looked for anywhere in the text.
 */
function isTitleOf(title: string, text: string): boolean {
  if (title.length > MAX_SHORT_TITLE) return false;
  const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
  const name = oneLine(title).replace(new RegExp(`${VERSION}$`), "");
  if (!name) return false;
  const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const whole = new RegExp(`(?:^|\\. )${literal}(?:${VERSION})?(?:\\. | \\(| \\[)`);
  return whole.test(oneLine(text));
}

const doiOf = (it: CvItem): string => (it.csl?.DOI ?? it.meta.doi ?? "").toLowerCase();

/**
 * The titles an item may carry. An OpenAIRE entry holds its title only in its text,
 * "<title>. <publisher> (<year>) [<type>]. <doi>": with and without the publisher,
 * which the two sources may spell differently.
 */
function titlesOf(it: CvItem): string[] {
  if (!it.id.startsWith(ITEM_ID_PREFIX.openaire)) return [it.csl?.title ?? ""];
  const head = (it.displayText ?? "").replace(/(?: \(\d{4}\))? \[[^\]]*\](?:\. https?:\S+)?$/, "");
  const lastStop = head.lastIndexOf(". ");
  return [head, lastStop > 0 ? head.slice(0, lastStop) : ""];
}

/** What identifies the kept items, to recognise another source's copy of one. */
interface KeptKeys {
  dois: ReadonlySet<string>;
  awards: ReadonlySet<string>;
  institutions: ReadonlySet<string>;
  texts: readonly string[];
  /** The DataCite entries, as printed. Not OpenAIRE's: it can answer in part at every
   *  sync, and a new deposit with a like short title would then never be listed. */
  deposits: readonly string[];
}

/** `waiting` are known by their DOI only: a new entry with the title of one that may be
 *  withdrawn, and is not on show, has to be listed. */
function keysOf(kept: readonly CvItem[], waiting: readonly CvItem[]): KeptKeys {
  const set = (values: string[]) => new Set(values.filter(Boolean));
  return {
    dois: set([...kept, ...waiting].map(doiOf)),
    awards: set(kept.map((it) => plain(it.meta.awardId))),
    institutions: set(
      kept.filter((it) => it.id.startsWith("position:")).map((it) => plain(it.meta.institution)),
    ),
    texts: kept.map((it) => plain(it.displayText)),
    deposits: kept.filter((it) => isFrom(it, "datacite")).map((it) => it.displayText ?? ""),
  };
}

/**
 * Whether a NEW item is another source's copy of a kept one, which comes through once
 * the source that owns it is silent. The copy of a deposit may carry a sibling DOI or
 * the DOI of one of its files, so those and its title count too. The title does not
 * among the publications: a data paper is often titled like its dataset.
 */
function isCopyOfKept(it: CvItem, section: CvSection, keys: KeptKeys): boolean {
  const doi = doiOf(it);
  if (keys.dois.has(doi) || extendsDepositDoi(doi, keys.dois)) return true;
  if (it.meta.awardId && keys.awards.has(plain(it.meta.awardId))) return true;
  if (it.id.startsWith("position:openalex:")) {
    return keys.institutions.has(plain(it.meta.institution));
  }
  if (section.type === "publications") return false;
  return titlesOf(it).some((title) => {
    const words = plain(title);
    return (
      (words.length >= MIN_TITLE_LENGTH && keys.texts.some((text) => text.includes(words))) ||
      keys.deposits.some((text) => isTitleOf(title, text))
    );
  });
}

/**
 * `own` with the missing items of `before` (the section's previous items) put back,
 * each right after the item it followed there, or the one that replaced that. The built
 * items keep the order the build gave them: their `order` was renumbered without the
 * missing ones, so the two cannot be sorted together.
 */
function putBack(
  own: readonly CvItem[],
  before: readonly CvItem[],
  isMissing: (it: CvItem) => boolean,
  replacedBy: (it: CvItem) => CvItem | undefined,
): CvItem[] {
  let items = [...own];
  let previousIndex = -1;
  for (const it of [...before].sort((a, b) => a.order - b.order)) {
    const index = items.findIndex((x) => x.id === it.id || replacedBy(x)?.id === it.id);
    if (index >= 0) {
      previousIndex = index;
    } else if (isMissing(it)) {
      previousIndex += 1;
      items = [...items.slice(0, previousIndex), it, ...items.slice(previousIndex)];
    }
  }
  return items.map((it, order) => ({ ...it, order }));
}

/**
 * `cv` with the items the previous document held from the `failed` sources put back
 * where they were, and without the new copies of them other sources brought in.
 * Returns `cv` itself when nothing failed or there is nothing to keep. A source that
 * answered, even with nothing, is not concerned. `datacite` is what DataCite answered.
 */
export function keepItemsOfFailedSources(
  cv: CanonicalCv,
  previous: CanonicalCv | null | undefined,
  failed: ReadonlySet<KeptSource>,
  datacite: readonly DataciteOutput[] = [],
): CanonicalCv {
  if (!previous || failed.size === 0) return cv;
  const isOnShow = isDepositOnShow(previous);
  // A deposit DataCite lists no more may still be in OpenAIRE, whose entry then takes over
  // what the owner decided. While OpenAIRE is silent one that is not on show in the current
  // view waits for it, a month at most. One on show does not, as it may have been withdrawn
  // (but the build carries over the last entry of a section). Nor does one that DataCite
  // lists as a version or a file of another: OpenAIRE's copy would not come in.
  const listedDois = new Set(
    datacite
      .flatMap((o) => [o.doi, ...(o.relatedDois ?? []), ...(o.fileDois ?? [])])
      .map((doi) => doi.toLowerCase()),
  );
  const lastSeen = (it: CvItem) => Date.parse(it.meta.lastVerifiedAt ?? "") || 0;
  const now = Date.parse(cv.provenance.lastSyncedAt ?? "") || 0;
  const isWaiting = (it: CvItem) =>
    failed.has("openaire") &&
    !failed.has("datacite") &&
    isFrom(it, "datacite") &&
    !listedDois.has(doiOf(it)) &&
    now - lastSeen(it) <= MAX_WAIT_MS &&
    !isOnShow(it);
  const isKept = (it: CvItem) => [...failed].some((source) => isFrom(it, source)) || isWaiting(it);
  const kept = previous.sections.flatMap((s) => s.items).filter(isKept);
  if (kept.length === 0) return cv;

  const previousItems = previous.sections.flatMap((s) => s.items);
  const previousIds = new Set(previousItems.map((it) => it.id));
  // OpenAlex sometimes gives a work a new id: the build knows it again by its DOI.
  const previousWorkDois = new Set(previousItems.filter((it) => it.csl).map(doiOf));
  previousWorkDois.delete("");
  const wasThere = (it: CvItem) =>
    previousIds.has(it.id) || (!!it.csl && previousWorkDois.has(doiOf(it)));
  const builtItems = cv.sections.flatMap((s) => s.items);
  const builtIds = new Set(builtItems.map((it) => it.id));
  // Not missing either: a deposit another source now lists, with what the owner decided.
  // An entry that was there names what it replaced at an EARLIER sync: that no longer counts.
  const replacesNow = (it: CvItem) => !!it.meta.replaces?.length && !previousIds.has(it.id);
  const replacedIds = new Set(
    builtItems.filter(replacesNow).flatMap((it) => it.meta.replaces ?? []),
  );
  const isUnlisted = (it: CvItem) => isKept(it) && !builtIds.has(it.id) && !replacedIds.has(it.id);
  // Nor is the second entry of a deposit whose other one is on show.
  const isDouble = doubleOf(
    [...builtItems, ...kept.filter(isUnlisted)].filter((it) => isFrom(it, "datacite")),
    datacite,
    isOnShow,
  );
  const isMissing = (it: CvItem) => isUnlisted(it) && !isDouble(it);
  // The last DataCite entry of its section, which the build carried over with it.
  const isCarried = (it: CvItem) =>
    isKept(it) && isFrom(it, "datacite") && it.meta.lastVerifiedAt !== cv.provenance.lastSyncedAt;
  // An entry the source did bring was compared with its copies by the build.
  const compared = [...kept.filter(isMissing), ...builtItems.filter(isCarried)];
  const keys = keysOf(
    compared.filter((it) => !isWaiting(it)),
    compared.filter(isWaiting),
  );

  const sections = cv.sections.map((section) => {
    const own = section.items.filter(
      (it) =>
        it.source === "manual" ||
        (!isDouble(it) && (wasThere(it) || isKept(it) || !isCopyOfKept(it, section, keys))),
    );
    const before = previous.sections.find((s) => s.id === section.id)?.items ?? [];
    const replacedBy = (it: CvItem) =>
      replacesNow(it) ? entryReplacedHere(it, before) : undefined;
    const hasPlace = (it: CvItem) => wasThere(it) || !!replacedBy(it);
    if (!before.some(isMissing) && own.length === section.items.length) return section;
    // Fewer entries reached the build than usual, so it ranked the new ones too high.
    const arranged = [...own.filter(hasPlace), ...own.filter((it) => !hasPlace(it))];
    return { ...section, items: putBack(arranged, before, isMissing, replacedBy) };
  });
  // One of the deposits' sections whose last entry was left out goes, as in the build.
  const isWanted = (s: CvSection, i: number) =>
    (s.type !== "datasets" && s.type !== "software") ||
    s.items.length > 0 ||
    cv.sections[i]!.items.length === 0;
  // A section the build left out whole is carried over by the build itself.
  return {
    ...cv,
    sections: sections.filter(isWanted),
    provenance: {
      ...cv.provenance,
      sources: [...new Set([...cv.provenance.sources, ...kept.map((it) => it.source)])],
    },
  };
}
