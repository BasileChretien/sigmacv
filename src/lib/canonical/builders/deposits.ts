/** Dataset and software deposits (DataCite, OpenAIRE). */

import { isHidden, type CvItem } from "../schema";
import { nameVariants } from "../nameVariants";
import { toCslName } from "@/lib/openalex/toCsl";
import type { DataciteOutput } from "@/lib/datacite/client";
import type { OpenaireOutput } from "@/lib/openaire/client";
import { itemDois, reindexItems, makeEntryItem } from "./entryItem";

/** "https://doi.org/<bare>" for a DOI in any form. */
function doiUrl(doi: string): string {
  return `https://doi.org/${doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}`;
}

/** "Family, G." for a creator name ("Family, Given" or "Given Family"); the raw
 *  name when it can't be split. */
function abbrevCreator(name: string): string {
  const n = toCslName(name);
  if (n.family && n.given) {
    const initials = n.given
      .split(/[\s.-]+/)
      .filter(Boolean)
      .map((p) => `${p[0]!.toUpperCase()}.`)
      .join(" ");
    return `${n.family}, ${initials}`;
  }
  return n.family || name;
}

/** Author list for a DataCite/OpenAIRE entry: up to 6 abbreviated names, then
 *  "et al."; "" when there are none. */
function formatCreators(creators: { name: string }[] | undefined): string {
  if (!creators?.length) return "";
  const names = creators.slice(0, 6).map((c) => abbrevCreator(c.name));
  if (creators.length > 6) return `${names.join(", ")}, et al.`;
  if (names.length === 1) return names[0]!;
  return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
}

/** "<authors>. <title>. <publisher> (<year>) [<type>]. <doi-url>" for a DataCite
 *  output. The DOI is shown verbatim and linkified in HTML (see render/html.ts
 *  `withDoiLink`). */
function formatDatasetText(o: DataciteOutput): string {
  const authors = formatCreators(o.creators);
  const head = o.publisher ? `${o.title}. ${o.publisher}` : o.title;
  const yr = o.year ? ` (${o.year})` : "";
  const body = `${head}${yr} [${o.type}]. ${doiUrl(o.doi)}`;
  // Abbreviated names already end with "." (initials) — avoid a doubled period.
  return authors ? `${authors}${/[.!?]$/.test(authors) ? "" : "."} ${body}` : body;
}

/** "<title>. <publisher> (<year>) [<type>]. <doi-url>" for an OpenAIRE output
 *  (the DOI is omitted when the product has none). */
function formatOpenaireText(o: OpenaireOutput): string {
  const head = o.publisher ? `${o.title}. ${o.publisher}` : o.title;
  const yr = o.year ? ` (${o.year})` : "";
  const doi = o.doi ? `. ${doiUrl(o.doi)}` : "";
  return `${head}${yr} [${o.type}]${doi}`;
}

/**
 * Collapse Zenodo concept↔version sibling DataCite records to one entry per
 * deposit. Zenodo mints a concept DOI plus a per-version DOI; each version
 * references the concept (IsVersionOf) and the concept self-references, so records
 * whose DOI sets connect are the same deposit — listing every version would clutter
 * the CV. We keep the concept DOI (stable, resolves to the latest version), else the
 * newest. Single-pass grouping suffices because every version carries the concept
 * DOI, so all siblings share it. `dois` are those of the whole group.
 */
function collapseDataciteVersions(
  outputs: readonly DataciteOutput[],
): { record: DataciteOutput; dois: ReadonlySet<string> }[] {
  const groups: { dois: Set<string>; members: DataciteOutput[] }[] = [];
  for (const o of outputs) {
    const ids = [o.doi.toLowerCase(), ...(o.relatedDois ?? []).map((d) => d.toLowerCase())];
    const g = groups.find((grp) => ids.some((d) => grp.dois.has(d)));
    if (g) {
      ids.forEach((d) => g.dois.add(d));
      g.members.push(o);
    } else {
      groups.push({ dois: new Set(ids), members: [o] });
    }
  }
  return groups.map(({ members, dois }) => {
    if (members.length === 1) return { record: members[0]!, dois };
    // The concept DOI is the one the siblings point to — its own DOI is referenced
    // most across the group; tie-break on the newest year.
    const refs = new Map<string, number>();
    for (const m of members)
      for (const r of m.relatedDois ?? [])
        refs.set(r.toLowerCase(), (refs.get(r.toLowerCase()) ?? 0) + 1);
    const record = members.reduce((best, m) => {
      const s = refs.get(m.doi.toLowerCase()) ?? 0;
      const bs = refs.get(best.doi.toLowerCase()) ?? 0;
      if (s > bs) return m;
      if (s === bs && (m.year ?? 0) > (best.year ?? 0)) return m;
      return best;
    });
    return { record, dois };
  });
}

const isDataciteEntry = (it: CvItem): boolean => it.id.startsWith("dataset:datacite:");
const isDepositEntry = (it: CvItem): boolean =>
  it.id.startsWith("dataset:openaire:") || isDataciteEntry(it);

const dataciteId = (doi: string): string => `dataset:datacite:${doi.replace(/[^a-z0-9]+/gi, "-")}`;

/** Every DOI of a listed deposit: its own and, if DataCite gave them, its versions'. */
export function depositDoisOf(
  datacite: readonly DataciteOutput[],
): (it: CvItem) => ReadonlySet<string> {
  const groups = new Map(
    collapseDataciteVersions(datacite).map(({ record, dois }) => [record.doi.toLowerCase(), dois]),
  );
  return (it) => {
    const own = itemDois([it]);
    return [...own].map((doi) => groups.get(doi)).find((dois) => !!dois) ?? own;
  };
}

/**
 * The previous entries a new one replaces, among those `isReplaceable`: listed under one
 * of the deposit's `dois`, by the other source or by DataCite under another version. First
 * the one whose decision it takes over. The owner may have hidden one as a double of
 * another: the deposit stays shown if any was, and "not mine" goes before a plain hide.
 */
function replacedEntries(
  prevItems: ReadonlyMap<string, CvItem>,
  dois: ReadonlySet<string>,
  isReplaceable: (it: CvItem) => boolean,
): CvItem[] {
  const replaced = [...prevItems.values()].filter(
    (it) => isReplaceable(it) && dois.has((it.meta.doi ?? "").toLowerCase()),
  );
  const rank = (it: CvItem) => (it.notMine ? 1 : it.included ? 0 : 2);
  return replaced.sort((a, b) => rank(a) - rank(b));
}

/**
 * Whether this sync lists the deposit of a previous entry elsewhere: under the same id
 * (its type changed), as the entry that replaces it, or, for an entry on show, as another
 * one that `isOnShow`. One that is not does not count: this may be the one they kept.
 */
export function supersededBy(
  entries: readonly CvItem[],
  datacite: readonly DataciteOutput[],
  isOnShow: (it: CvItem) => boolean,
  dataciteAnswered = false,
): (it: CvItem) => boolean {
  const gone = new Set(entries.flatMap((e) => [e.id, ...(e.meta.replaces ?? [])]));
  const isDouble = doubleOf(entries, datacite, isOnShow, dataciteAnswered);
  return (it) => gone.has(it.id) || isDouble(it);
}

/**
 * Whether an entry on show is a second one of a deposit that `entries` list, on show too.
 * Unless DataCite answered, its entry gives way to another of DataCite's only: OpenAIRE's
 * may be there because of that silence.
 */
export function doubleOf(
  entries: readonly CvItem[],
  datacite: readonly DataciteOutput[],
  isOnShow: (it: CvItem) => boolean,
  dataciteAnswered = false,
): (it: CvItem) => boolean {
  const ids = new Set(entries.map((e) => e.id));
  const doisOf = depositDoisOf(datacite);
  const shown = entries.filter(isOnShow);
  const doisIn = (of: readonly CvItem[]) => new Set(of.flatMap((e) => [...doisOf(e)]));
  const all = doisIn(shown);
  const fromDatacite = doisIn(shown.filter(isDataciteEntry));
  return (it) =>
    isDepositEntry(it) &&
    !ids.has(it.id) &&
    !isHidden(it) &&
    (isDataciteEntry(it) && !dataciteAnswered ? fromDatacite : all).has(
      (it.meta.doi ?? "").toLowerCase(),
    );
}

/** The DOIs (bare-lowercased) of the deposits themselves, DataCite's and
 *  OpenAIRE's: what a file-level DOI can extend (see {@link extendsDepositDoi}). */
export function depositParentDois(
  datacite: readonly DataciteOutput[],
  openaire: readonly OpenaireOutput[],
): Set<string> {
  const out = new Set<string>();
  for (const o of datacite) out.add(o.doi.toLowerCase());
  for (const o of openaire) if (o.doi) out.add(o.doi.toLowerCase());
  return out;
}

/**
 * Whether `doi` is a deposit's DOI extended by a "/suffix" — the DOI Dataverse
 * mints for one FILE of a dataset (`10.7910/dvn/hw9jqy/nkwscd` in
 * `10.7910/dvn/hw9jqy`). A deposit's `fileDois` cannot be relied on alone: that
 * Harvard dataset lists none of its 128 files, and another lists 5 of its 9
 * (checked live, 2026-10-02). Both bare and lower-cased. Identifier only: the "/"
 * boundary means `10.5281/zenodo.123` never extends `10.5281/zenodo.12`.
 */
export function extendsDepositDoi(doi: string, parents: ReadonlySet<string>): boolean {
  for (let i = doi.lastIndexOf("/"); i > 0; i = doi.lastIndexOf("/", i - 1)) {
    if (parents.has(doi.slice(0, i))) return true;
  }
  return false;
}

/**
 * The DataCite/OpenAIRE deposit ENTRIES that feed the Datasets and Software
 * sections (split by recorded type afterwards — see `isSoftwareItem` in ../softwareItem.ts).
 * DataCite is the primary source; OpenAIRE SUPPLEMENTS it (both ORCID-matched,
 * so auto-included), with anything DataCite already lists deduplicated by DOI.
 * Returned as one recency-ranked list so the two sections' dedupe against the
 * OpenAlex works (`collectDatasetDepositDois`, `sectionDois`) sees every deposit
 * whichever section it lands in.
 */
export function buildDepositEntries(
  outputs: DataciteOutput[],
  openaireOutputs: OpenaireOutput[],
  prevItems: Map<string, CvItem>,
  now: string,
  ownerOrcid: string,
  dataciteAnswered = false,
): CvItem[] {
  const items: CvItem[] = [];
  let rank = 0;
  // DOIs DataCite covers — own + Zenodo concept↔version siblings + the deposit's
  // per-file DOIs — so an OpenAIRE record for ANY of them is suppressed below (no
  // cross-source duplicate, and no line per file of a Dataverse dataset).
  const seenDois = new Set<string>();
  for (const o of outputs) {
    seenDois.add(o.doi.toLowerCase());
    for (const r of o.relatedDois ?? []) seenDois.add(r.toLowerCase());
    for (const f of o.fileDois ?? []) seenDois.add(f.toLowerCase());
  }
  // One entry per deposit (concept DOI), not every version.
  const sorted = collapseDataciteVersions(outputs).sort(
    (a, b) => (b.record.year ?? 0) - (a.record.year ?? 0),
  );
  // Another version may be an entry of its own, when nothing DataCite gave first links them.
  const listedIds = new Set(sorted.map(({ record }) => dataciteId(record.doi)));
  const isReplaceable = (it: CvItem) => isDepositEntry(it) && !listedIds.has(it.id);
  for (const { record: o, dois } of sorted) {
    const id = dataciteId(o.doi);
    const known = prevItems.get(id);
    // A deposit DataCite did not list yet came in as OpenAIRE's entry, or under the DOI
    // of the version that was then the newest.
    const replaced = known ? [] : replacedEntries(prevItems, dois, isReplaceable);
    const it = makeEntryItem(
      id,
      "datacite",
      o.doi,
      formatDatasetText(o),
      known ?? replaced[0],
      rank++,
      o.year,
      { lastVerifiedAt: now },
    );
    // Highlight the account holder's name when their ORCID is among the creators
    // (identifier-driven). Use the CREATOR's printed name — not the owner profile
    // name — so the variants match this deposit's rendered spelling exactly (e.g.
    // "Chretien" without the accent the owner profile carries).
    const selfCreator = o.creators?.find((c) => c.orcid && c.orcid === ownerOrcid);
    const selfNameVariants = selfCreator ? nameVariants(selfCreator.name) : [];
    items.push({
      ...it,
      selfNameVariants,
      meta: {
        ...it.meta,
        doi: o.doi,
        ...(replaced.length > 0 ? { replaces: replaced.map((r) => r.id) } : {}),
        // DataCite's resourceTypeGeneral ("Dataset"/"Software"/…) — the section
        // split (Datasets vs Software), the public JSON-LD (SoftwareSourceCode vs
        // Dataset) and the Software Heritage enrichment all key off it.
        type: o.type,
        ...(o.repositoryUrl ? { repositoryUrl: o.repositoryUrl } : {}),
        // Released version + reuse licence of a software deposit (Software entry
        // details line); DataCite carries them for datasets too, harmlessly.
        ...(o.version ? { version: o.version } : {}),
        ...(o.license ? { license: o.license } : {}),
      },
    });
  }
  const parentDois = depositParentDois(outputs, openaireOutputs);
  const oaSorted = [...openaireOutputs].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
  for (const o of oaSorted) {
    const doi = o.doi?.toLowerCase();
    if (doi && seenDois.has(doi)) continue; // DataCite already has it
    if (doi && extendsDepositDoi(doi, parentDois)) continue; // one file of a deposit
    const id = `dataset:openaire:${o.openaireId.replace(/[^a-z0-9]+/gi, "-")}`;
    const known = prevItems.get(id);
    // A deposit DataCite lists no more: its entry gives way to this one, and hands over what
    // the owner decided. Not while DataCite is silent, which says nothing of the kind.
    const replaced =
      known || !doi || !dataciteAnswered
        ? []
        : replacedEntries(prevItems, new Set([doi]), isDataciteEntry);
    const it = makeEntryItem(
      id,
      "openaire",
      o.openaireId,
      formatOpenaireText(o),
      known ?? replaced[0],
      rank++,
      o.year,
      { lastVerifiedAt: now },
    );
    // OpenAIRE's own type is already "dataset" | "software" — same use as above.
    const meta = {
      ...it.meta,
      type: o.type,
      ...(o.doi ? { doi: o.doi } : {}),
      ...(replaced.length > 0 ? { replaces: replaced.map((r) => r.id) } : {}),
    };
    items.push({ ...it, meta });
  }
  return reindexItems(items);
}

/** Every DOI (bare-lowercased) that identifies a dataset/software deposit already
 *  surfaced as a Datasets or Software entry — each DataCite output's own DOI
 *  PLUS its Zenodo concept↔version siblings and the DOIs of its individual files
 *  (Dataverse mints one per file), and each OpenAIRE output's DOI. The
 *  OpenAlex-indexed copy of such a deposit (which often carries the sibling DOI,
 *  Zenodo minting both a concept and per-version DOI) is then dropped from the
 *  works rather than mis-filed in Preprints or double-listed — and so is the work
 *  OpenAlex makes of each file, titled with the file name, which would otherwise
 *  list the dataset once per file. */
export function collectDatasetDepositDois(
  datacite: DataciteOutput[],
  openaire: OpenaireOutput[],
): Set<string> {
  const out = new Set<string>();
  for (const o of datacite) {
    if (o.doi) out.add(o.doi.toLowerCase());
    for (const r of o.relatedDois ?? []) out.add(r.toLowerCase());
    for (const f of o.fileDois ?? []) out.add(f.toLowerCase());
  }
  for (const o of openaire) {
    if (o.doi) out.add(o.doi.toLowerCase());
  }
  return out;
}
