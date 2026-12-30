import { extractCreditRoles, type CreditRole } from "@/lib/canonical/credit";
import { isDataRepositoryDoi, isRepositoryUrl, type RawDataLink } from "@/lib/canonical/dataLinks";
import { normDoi, type DoiRelation } from "@/lib/canonical/duplicates";
import { normalizeOrcid } from "@/lib/openalex/types";
import { stripInlineMarkup, stripUnsupportedMarkup } from "@/lib/text/markup";
import type { CslItem } from "@/types/csl";

/**
 * Pure readers over one Crossref work record (the REST API's own JSON, as
 * `crossref/works.ts` fetches it). One record answers every per-work question a
 * sync asks — bibliographic gaps, abstract, relations, retraction, CRediT roles
 * — so none of these makes a request. Every field is read defensively: a missing
 * or oddly-shaped one is "nothing found", never a throw.
 */

/** One work as Crossref returns it (`message`, or an entry of `message.items`). */
export type CrossrefWork = Record<string, unknown>;

export function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

export function firstString(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    const first = value.find((v) => typeof v === "string" && v.trim());
    return typeof first === "string" ? first.trim() : undefined;
  }
  return undefined;
}

function issnList(value: unknown): string | string[] | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    const list = value.filter((v): v is string => typeof v === "string" && !!v.trim());
    return list.length ? list : undefined;
  }
  return undefined;
}

/** The subset of CSL fields we trust Crossref to supply as gap-fill. */
export type CrossrefGapFields = Pick<
  CslItem,
  "container-title" | "volume" | "issue" | "page" | "ISSN" | "publisher"
>;

/**
 * The bibliographic gap-fill fields of a record, or null when it carries none.
 * Crossref leaves HTML entities and inline tags in names ("Astronomy &amp;
 * Astrophysics"), so those are cleaned as the OpenAlex ones are.
 */
export function gapFieldsOf(work: CrossrefWork): CrossrefGapFields | null {
  const out: CrossrefGapFields = {};
  const container = stripUnsupportedMarkup(firstString(work["container-title"]) ?? "");
  if (container) out["container-title"] = container;
  const volume = firstString(work.volume);
  if (volume) out.volume = volume;
  const issue = firstString(work.issue);
  if (issue) out.issue = issue;
  const page = firstString(work.page);
  if (page) out.page = page;
  const issn = issnList(work.ISSN);
  if (issn) out.ISSN = issn;
  const publisher = stripInlineMarkup(firstString(work.publisher) ?? "");
  if (publisher) out.publisher = publisher;
  return Object.keys(out).length > 0 ? out : null;
}

// ── Abstract gap-fill (Crossref JATS abstract → bounded plain text) ───────────

/** Cap on the extracted abstract (chars) — matches the OpenAlex reconstruction cap. */
const ABSTRACT_MAX = 5000;

/** A single code point from a numeric entity, or a space for an invalid value. */
function safeCodePoint(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 0x10ffff) return " ";
  try {
    return String.fromCodePoint(n);
  } catch {
    /* v8 ignore next -- the range guard above already excludes the throwing cases */
    return " ";
  }
}

/**
 * Crossref's `message.abstract` is JATS XML (e.g. `<jats:p>Background…</jats:p>`).
 * Reduce it to bounded plain text: drop a redundant leading "Abstract" heading, strip
 * all tags, decode the basic + numeric entities, collapse whitespace, cap. Pure;
 * exported for testing.
 */
export function crossrefAbstractText(jats: string): string {
  const decoded = jats
    .replace(/<jats:title>\s*abstract\s*<\/jats:title>/gi, " ")
    .replace(/<[^>]+>/g, " ") // strip JATS / HTML tags
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => safeCodePoint(Number(d)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&") // decode &amp; LAST so "&amp;lt;" → "&lt;", never "<"
    .replace(/\s+/g, " ")
    .trim();
  if (!decoded) return "";
  return decoded.length > ABSTRACT_MAX ? `${decoded.slice(0, ABSTRACT_MAX).trimEnd()}…` : decoded;
}

/** The record's abstract as bounded plain text, or null when it has none. */
export function abstractOf(work: CrossrefWork): string | null {
  return typeof work.abstract === "string" ? crossrefAbstractText(work.abstract) || null : null;
}

/**
 * Whether Crossref records the work as RETRACTED. Checks both pathways:
 * `updated-by[]` with `type === "retraction"` (publisher- or Retraction-Watch-
 * sourced) and `relation["is-retracted-by"]`.
 */
export function isRetracted(work: CrossrefWork): boolean {
  const updatedBy = work["updated-by"];
  if (Array.isArray(updatedBy) && updatedBy.some((u) => asRecord(u)?.type === "retraction")) {
    return true;
  }
  const retractedBy = asRecord(work.relation)?.["is-retracted-by"];
  return Array.isArray(retractedBy) ? retractedBy.length > 0 : Boolean(retractedBy);
}

// ── Relation lookup: preprint ↔ published-version links (duplicate detection) ─

/** Crossref `relation` keys that mean "the same work, a different version". */
const RELATION_KINDS: Record<string, DoiRelation["kind"]> = {
  "is-preprint-of": "preprint-pair",
  "has-preprint": "preprint-pair",
  "is-version-of": "version",
  "has-version": "version",
};

export function relationDois(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    const rec = asRecord(entry);
    if (rec?.["id-type"] === "doi" && typeof rec.id === "string") {
      const norm = normDoi(rec.id);
      if (norm) out.push(norm);
    }
  }
  return out;
}

/**
 * The publisher-asserted preprint/version relationships of a work. This is the
 * gold-standard signal for the preprint↔published-version duplicate (different
 * DOIs, so identifier matching can't catch it). Normalized DOIs out.
 */
export function versionRelationsOf(work: CrossrefWork): DoiRelation[] {
  const relation = asRecord(work.relation);
  const out: DoiRelation[] = [];
  const seen = new Set<string>();
  for (const [key, kind] of Object.entries(RELATION_KINDS)) {
    for (const target of relationDois(relation?.[key])) {
      if (seen.has(target)) continue;
      seen.add(target);
      out.push({ target, kind });
    }
  }
  return out;
}

// ── Relation lookup: open data / code the work is supplemented by ────────────

/**
 * Crossref `relation` keys that point from a work to its data / code. Every
 * `is-supplemented-by` target is a publisher-asserted supplement, so any
 * non-figshare DOI/URL target qualifies; `has-part` and `references` are broad
 * (parts, ordinary references), so only a target that LOOKS like a dataset /
 * code deposit (a known data-repository DOI prefix, or a Zenodo/OSF/Dryad/
 * Software-Heritage/GitHub URL) is kept.
 */
const DATA_RELATION_KEYS = ["is-supplemented-by", "has-part", "references"] as const;

/** One Crossref relation entry → a raw data link (DOI or repository URL), or null. */
function dataRelationLink(entry: unknown, strict: boolean): RawDataLink | null {
  const rec = asRecord(entry);
  const idType = typeof rec?.["id-type"] === "string" ? rec["id-type"].toLowerCase() : "";
  const id = typeof rec?.id === "string" ? rec.id.trim() : "";
  if (!id) return null;
  if (idType === "doi") {
    const norm = normDoi(id);
    // figshare is excluded project-wide (publisher supplements), whatever the key.
    if (!norm || /figshare/i.test(norm)) return null;
    if (strict && !isDataRepositoryDoi(norm)) return null;
    return { id: norm, scheme: "doi" };
  }
  if (idType === "uri" || idType === "url") {
    if (!isRepositoryUrl(id)) return null;
    return { id, scheme: "url", url: id };
  }
  return null;
}

/**
 * The data / code deposits Crossref relates a work to (`is-supplemented-by`,
 * `has-part`, `references` → a DOI or repository URL), as raw links for
 * `canonical/dataLinks.ts` to classify.
 */
export function dataLinksOf(work: CrossrefWork): RawDataLink[] {
  const relation = asRecord(work.relation);
  const out: RawDataLink[] = [];
  for (const key of DATA_RELATION_KEYS) {
    const entries = relation?.[key];
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const link = dataRelationLink(entry, key !== "is-supplemented-by");
      if (link) out.push(link);
    }
  }
  return out;
}

/** The contributor entry whose ORCID is the account holder's (identifier match only). */
export function findContributorByOrcid(
  authors: unknown,
  bareOrcid: string,
): Record<string, unknown> | undefined {
  if (!Array.isArray(authors)) return undefined;
  for (const a of authors) {
    const rec = asRecord(a);
    const id = typeof rec?.ORCID === "string" ? normalizeOrcid(rec.ORCID) : "";
    if (rec && id && id === bareOrcid) return rec;
  }
  return undefined;
}

/**
 * The account holder's CRediT roles on a deposited work, or null when the owner
 * is not on its author list (matched by `ORCID`, never by name) or carries none
 * — so the caller never overwrites anything on a miss.
 *
 * TODO(verify-live): Crossref's metadata schema 5.4 accepts CRediT roles per
 * contributor, but the JSON API's rendering of them is not yet documented;
 * {@link extractCreditRoles} accepts every plausible shape.
 */
export function creditRolesOf(work: CrossrefWork, orcid: string): CreditRole[] | null {
  const bareOrcid = normalizeOrcid(orcid);
  const self = bareOrcid ? findContributorByOrcid(work.author, bareOrcid) : undefined;
  const roles = self ? extractCreditRoles(self) : [];
  return roles.length > 0 ? roles : null;
}
