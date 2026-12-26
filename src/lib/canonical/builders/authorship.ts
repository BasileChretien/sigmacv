/** The account holder's authorship on a work, matched by identifier (never by name). */

import type { ReviewFlag } from "../schema";
import { toCslName } from "@/lib/openalex/toCsl";
import {
  normalizeOrcid,
  shortId,
  type OpenAlexAuthorship,
  type OpenAlexWork,
} from "@/lib/openalex/types";
import type { ResolvedAuthor } from "@/lib/openalex/resolveAuthor";

/**
 * A soft disambiguation hint for proactive review. The work matched as the
 * account holder's (typically by OpenAlex author id), but THIS paper lists a
 * DIFFERENT ORCID for that authorship — a classic same-name collision. Purely
 * identifier-based (never name strings); advisory only and never auto-hides.
 */
export function reviewFlagFor(
  selfAuth: OpenAlexAuthorship | undefined,
  ownerOrcid: string,
): ReviewFlag | undefined {
  if (!selfAuth || !ownerOrcid) return undefined;
  const authOrcid = normalizeOrcid(selfAuth.author?.orcid);
  return authOrcid && authOrcid !== ownerOrcid ? "orcid-conflict" : undefined;
}

/**
 * ROR ids of the institutions on the account holder's OWN authorship of a work
 * (their affiliation as printed on this paper). Identifier-only — institutions
 * without a ROR contribute nothing; deduped + bounded. Drives the misattribution
 * affiliation check; never name-derived. Undefined when none carry a ROR.
 */
export function selfWorkInstitutions(
  selfAuth: OpenAlexAuthorship | undefined,
): string[] | undefined {
  const rors = (selfAuth?.institutions ?? [])
    .map((i) => i.ror?.trim())
    .filter((r): r is string => !!r);
  return rors.length ? [...new Set(rors)].slice(0, 50) : undefined;
}

const MAX_WORK_COUNTRIES = 10;

/**
 * ISO-3166 alpha-2 codes of the account holder's OWN authorship of a work
 * (OpenAlex `authorships[].countries` on the self-matched authorship): the
 * affiliation country printed on this paper. Upper-case, deduped, bounded;
 * undefined when none. Drives the owner worklist's statutory line.
 */
export function selfWorkCountries(selfAuth: OpenAlexAuthorship | undefined): string[] | undefined {
  const raw = selfAuth?.countries;
  const codes = new Set<string>();
  for (const c of Array.isArray(raw) ? raw : []) {
    const code = typeof c === "string" ? c.trim().toUpperCase() : "";
    if (/^[A-Z]{2}$/.test(code)) codes.add(code);
    if (codes.size >= MAX_WORK_COUNTRIES) break;
  }
  return codes.size ? [...codes] : undefined;
}

/** A human label for the account holder's authorship role on a work, or undefined. */
export function authorRoleLabel(a: OpenAlexAuthorship | undefined): string | undefined {
  if (!a) return undefined;
  const parts: string[] = [];
  const pos = (a.author_position ?? "").toLowerCase();
  if (pos === "first") parts.push("first");
  else if (pos === "last") parts.push("last");
  if (a.is_corresponding) parts.push("corresponding");
  return parts.length ? parts.join(", ") : undefined;
}

/** How an authorship matched the account holder — the crux signal for the
 *  author-disambiguation-error study (an ORCID match is far stronger than an
 *  OpenAlex-author-id match). null = no match. */
export type MatchBasis = "orcid" | "openalex-id" | "both";

/** Build the identifier matcher for the account holder. */
export function makeSelfMatcher(resolved: ResolvedAuthor) {
  const selfOrcid = normalizeOrcid(resolved.orcid);
  const selfAuthorIds = new Set(resolved.authorIds.map(shortId).filter(Boolean));

  function basisFor(a: OpenAlexAuthorship): MatchBasis | null {
    const aid = shortId(a.author?.id);
    const byId = !!(aid && selfAuthorIds.has(aid));
    const ao = normalizeOrcid(a.author?.orcid);
    const byOrcid = !!ao && ao === selfOrcid;
    if (byId && byOrcid) return "both";
    if (byOrcid) return "orcid";
    if (byId) return "openalex-id";
    return null;
  }

  function matches(a: OpenAlexAuthorship): boolean {
    return basisFor(a) !== null;
  }

  return { matches, basisFor };
}

/** Self name(s) exactly as printed on this work (from matched authorships). */
export function selfNameVariants(
  work: OpenAlexWork,
  matches: (a: OpenAlexAuthorship) => boolean,
): string[] {
  const out = new Set<string>();
  for (const a of work.authorships ?? []) {
    if (!matches(a)) continue;
    const display = a.author?.display_name ?? a.raw_author_name;
    if (display) {
      out.add(display);
      const csl = toCslName(display);
      if (csl.family) out.add(csl.family);
    }
    if (a.raw_author_name) out.add(a.raw_author_name);
  }
  return [...out];
}

/**
 * Upper bound on co-author ORCIDs stored per work. Bounds the document size on
 * hyper-authorship papers (consortia with hundreds/thousands of authors); the
 * chance a co-author past this cap is a SigmaCV user when none before it are is
 * negligible. Kept ≤ the schema's `.max(300)` so a build never fails validation.
 */
const MAX_COAUTHOR_ORCIDS = 256;

/**
 * Bare ORCID iDs of a work's co-authors — the account holder's own ORCID
 * excluded — deduped, in author order, capped. Identifier-only (an authorship
 * with no ORCID contributes nothing); never name-derived. Drives the public
 * JSON-LD `knows` graph; see {@link CvItem.meta.coauthorOrcids}.
 */
export function collectCoauthorOrcids(work: OpenAlexWork, ownerOrcid: string): string[] {
  const out = new Set<string>();
  for (const a of work.authorships ?? []) {
    const orcid = normalizeOrcid(a.author?.orcid);
    if (!orcid || orcid === ownerOrcid) continue;
    out.add(orcid);
    if (out.size >= MAX_COAUTHOR_ORCIDS) break;
  }
  return [...out];
}
