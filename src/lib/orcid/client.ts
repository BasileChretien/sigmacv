import { getEnv } from "@/lib/env";
import { resilientFetch } from "@/lib/http";
import { logger } from "@/lib/log";
import { normalizeOrcid } from "@/lib/openalex/types";
import type { PatentRecord } from "@/lib/patents/types";

/**
 * ORCID public-API client for the user's self-asserted **employments** and
 * **fundings**. These are the reliable, person-attributable sources for the CV's
 * Positions and Grants sections — unlike OpenAlex `awards`, which list funding
 * acknowledged on a paper (often a co-author's).
 *
 * Uses a client_credentials `/read-public` token (the app's ORCID API client).
 * Reads only PUBLIC records. Every call fails soft (returns []), so a transient
 * ORCID outage never breaks a sync.
 */

export interface OrcidPosition {
  /** ORCID put-code — stable id for this record (used for re-sync dedupe). */
  putCode: string;
  organization: string;
  roleTitle?: string;
  department?: string;
  startYear?: number;
  endYear?: number;
  /**
   * The activity's OWN link, as the record holder recorded it on ORCID
   * (`url.value` on the affiliation summary) — the page that documents THIS
   * role: a team page, a society's member listing, an award announcement.
   * Distinct from {@link institutionUrl}, which is the ORGANISATION's homepage
   * resolved from ROR. Only a plain http(s) URL within the schema's bound (see
   * {@link activityUrl}); undefined when the record carries none.
   */
  url?: string;
  /** ROR id of the canonicalized organization, set during ROR enrichment. */
  rorId?: string;
  /** Localized org names by language subtag (from ROR), set during ROR enrichment. */
  institutionNames?: Record<string, string>;
  /** Organization homepage (ROR `links[].website`), set during ROR enrichment. */
  institutionUrl?: string;
  /**
   * True when this affiliation was asserted on the ORCID record by a TRUSTED
   * ORGANIZATION via the ORCID Member API (a member client, not relaying the
   * record holder's own entry), rather than entered by a person — the user, or a
   * trusted individual acting on their record. ORCID treats org-asserted data as
   * higher-trust; surfaced as a "verified" signal so a reader can tell an
   * institution-confirmed role from one the user typed in. Omitted (self-entered
   * / person-entered / unknown) otherwise. See `isOrgAsserted`.
   */
  verified?: boolean;
  /**
   * Display name of the ORGANISATION that asserted a {@link verified} affiliation
   * (ORCID `source.source-name`, or `assertion-origin-name` when a vendor client
   * wrote on the organisation's behalf; e.g. "Nagoya University") — lets a reader
   * see WHO confirmed the entry ("Verified by …"). Only set alongside `verified`
   * — so never a person's name; omitted when ORCID gives no name.
   */
  verifiedBy?: string;
}

export interface OrcidFunding {
  putCode: string;
  title: string;
  organization?: string;
  /** ORCID funding type: grant | contract | award | salary-award. */
  type?: string;
  startYear?: number;
  endYear?: number;
  /**
   * Disambiguated funding-organization identifier when ORCID has one, prefixed
   * with its source — e.g. "FUNDREF:http://dx.doi.org/10.13039/501100001665",
   * "ROR:https://ror.org/…", "GRID:grid.…". Undefined when the funder is a
   * free-text org with no disambiguation. Drives the interoperable `funderId`.
   */
  funderId?: string;
  /** Grant / award number from the funding's external identifiers, if present. */
  awardId?: string;
}

function bases(): { token: string; pub: string } {
  const sandbox = getEnv().ORCID_ENVIRONMENT === "sandbox";
  return sandbox
    ? { token: "https://sandbox.orcid.org/oauth/token", pub: "https://pub.sandbox.orcid.org/v3.0" }
    : { token: "https://orcid.org/oauth/token", pub: "https://pub.orcid.org/v3.0" };
}

// read-public tokens are extremely long-lived; cache per process (keyed by env).
let cachedToken: { key: string; token: string } | null = null;

async function getReadPublicToken(): Promise<string> {
  const env = getEnv();
  const key = `${env.ORCID_ENVIRONMENT}:${env.ORCID_CLIENT_ID}`;
  if (cachedToken?.key === key) return cachedToken.token;

  const res = await resilientFetch(bases().token, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams({
      client_id: env.ORCID_CLIENT_ID,
      client_secret: env.ORCID_CLIENT_SECRET,
      grant_type: "client_credentials",
      scope: "/read-public",
    }),
    timeoutMs: 12_000,
  });
  if (!res.ok) throw new Error(`ORCID token request failed (${res.status})`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("ORCID token response had no access_token");
  cachedToken = { key, token: data.access_token };
  return data.access_token;
}

async function orcidGet<T>(orcid: string, path: string): Promise<T> {
  const token = await getReadPublicToken();
  const url = `${bases().pub}/${normalizeOrcid(orcid)}/${path}`;
  const res = await resilientFetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    next: { revalidate: 3600 },
    timeoutMs: 12_000,
  });
  if (!res.ok) throw new Error(`ORCID ${path} request failed (${res.status})`);
  return (await res.json()) as T;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toArray<T>(v: T | T[] | null | undefined): T[] {
  return Array.isArray(v) ? v : v ? [v] : [];
}

function yearOf(date: any): number | undefined {
  const raw = date?.year?.value;
  if (raw == null) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function nonEmpty(s: unknown): string | undefined {
  return typeof s === "string" && s.trim() ? s.trim() : undefined;
}

/**
 * Upper bound of the free-text meta fields in the canonical schema
 * (`meta.institution` / `roleTitle` / `department` / `verifiedBy`, all
 * `z.string().max(500)`). ORCID does not bound these values, and the canonical
 * parse runs BEFORE persistence — so an oversized upstream string would abort the
 * whole sync. Clip here rather than fail there.
 */
const MAX_META_TEXT = 500;

/** {@link nonEmpty}, clipped to {@link MAX_META_TEXT} characters. */
function boundedText(s: unknown): string | undefined {
  const v = nonEmpty(s);
  return v && v.length > MAX_META_TEXT ? v.slice(0, MAX_META_TEXT) : v;
}

/**
 * Upper bound of the canonical schema's URL fields (`z.string().max(2048)`),
 * the URL counterpart of {@link MAX_META_TEXT}. An oversized value is DROPPED
 * rather than clipped: half a URL is not a link, it is a broken one.
 */
const MAX_URL = 2048;

/**
 * An ORCID activity's own `url.value`, kept only when it is a plain http(s) URL
 * within {@link MAX_URL} AND carries no userinfo. ORCID accepts any string the
 * record holder types there, so this is where a `javascript:` / `data:` value
 * is kept OUT of the stored document — the renderers re-validate through
 * `safeHref` as well (defence in depth, not instead of this).
 *
 * A `https://user:pass@host/…` URL is DROPPED rather than stripped: it is
 * almost always a mistake, and a credential should never be written into the
 * document at all — not into the owner's own export, and not into the public
 * `.json` — rather than be scrubbed again at each surface that prints it.
 */
function activityUrl(s: unknown): string | undefined {
  const v = nonEmpty(s);
  if (!v || v.length > MAX_URL || !/^https?:\/\/\S+$/i.test(v)) return undefined;
  return /^https?:\/\/[^/?#@]*@/i.test(v) ? undefined : v;
}

/**
 * Whether an ORCID activity's `source` block means a TRUSTED ORGANISATION asserted
 * it through the Member API — the only case that earns a "verified" mark.
 *
 * ORCID's `source` names the WRITER: `source-client-id` for a member client,
 * `source-orcid` for a PERSON — the record holder, or a trusted individual (a
 * delegate / assistant) editing the record from the ORCID UI. A person is never
 * an organisation, so only a client id counts: `source-orcid !== owner` on its own
 * is a third party's personal entry, and their `source-name` (a personal name)
 * must never surface as a verifier. And a client that merely relayed a person's
 * own entry — a member's search-and-link wizard — records that person in
 * `assertion-origin-orcid`: any person as the assertion origin → self-asserted,
 * not verified. (An `assertion-origin-client-id` is the opposite case: a vendor
 * system writing on behalf of a member organisation, which stays org-asserted.)
 * No source → false.
 */
function isOrgAsserted(source: any): boolean {
  if (nonEmpty(source?.["source-client-id"]?.path) === undefined) return false;
  return nonEmpty(source?.["assertion-origin-orcid"]?.path) === undefined;
}

/**
 * The `verified` (+ `verifiedBy`) fields for an affiliation summary: set only
 * when a member ORGANISATION asserted it (see {@link isOrgAsserted}). `verifiedBy`
 * names that organisation: the assertion origin when a vendor client wrote on its
 * behalf (`assertion-origin-name`), else the writing client (`source-name`) —
 * when ORCID supplies a name at all.
 */
function verifiedFields(source: any): { verified?: true; verifiedBy?: string } {
  if (!isOrgAsserted(source)) return {};
  const originOrg =
    nonEmpty(source?.["assertion-origin-client-id"]?.path) === undefined
      ? undefined
      : boundedText(source?.["assertion-origin-name"]?.value);
  const verifiedBy = originOrg ?? boundedText(source?.["source-name"]?.value);
  return verifiedBy ? { verified: true, verifiedBy } : { verified: true };
}

/**
 * Generic reader for ORCID's "affiliation" endpoints, which all share the same
 * shape: affiliation-group[].summaries[].<summaryKey> with organization +
 * role-title + department + dates + put-code. Covers employments, educations,
 * qualifications, distinctions, memberships, services, invited-positions.
 * Fails soft → []. Here and in the functions below, `onFailure` is called when ORCID
 * did not answer, which the empty list alone cannot tell from an empty record.
 */
async function fetchOrcidAffiliations(
  orcid: string,
  path: string,
  summaryKey: string,
  onFailure?: () => void,
): Promise<OrcidPosition[]> {
  try {
    const data = await orcidGet<any>(orcid, path);
    const out: OrcidPosition[] = [];
    for (const group of toArray(data?.["affiliation-group"])) {
      for (const s of toArray(group?.summaries)) {
        const e = s?.[summaryKey];
        const org = boundedText(e?.organization?.name);
        const putCode = e?.["put-code"];
        if (!org || putCode == null) continue;
        out.push({
          putCode: String(putCode),
          organization: org,
          roleTitle: boundedText(e?.["role-title"]),
          department: boundedText(e?.["department-name"]),
          url: activityUrl(e?.url?.value),
          startYear: yearOf(e?.["start-date"]),
          endYear: yearOf(e?.["end-date"]),
          ...verifiedFields(e?.source),
        });
      }
    }
    return out;
  } catch (err) {
    logger.warn("orcid.affiliations_fetch_failed", { path, err });
    onFailure?.();
    return [];
  }
}

/** PUBLIC employment history (fails soft → []). */
export function fetchOrcidPositions(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidPosition[]> {
  return fetchOrcidAffiliations(orcid, "employments", "employment-summary", onFailure);
}

/** PUBLIC education + qualification records. */
export async function fetchOrcidEducation(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidPosition[]> {
  const [edu, quals] = await Promise.all([
    fetchOrcidAffiliations(orcid, "educations", "education-summary", onFailure),
    fetchOrcidAffiliations(orcid, "qualifications", "qualification-summary", onFailure),
  ]);
  return [...edu, ...quals];
}

/** PUBLIC awards / distinctions. */
export function fetchOrcidDistinctions(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidPosition[]> {
  return fetchOrcidAffiliations(orcid, "distinctions", "distinction-summary", onFailure);
}

/** PUBLIC memberships + service roles. */
export async function fetchOrcidService(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidPosition[]> {
  const [memberships, services] = await Promise.all([
    fetchOrcidAffiliations(orcid, "memberships", "membership-summary", onFailure),
    fetchOrcidAffiliations(orcid, "services", "service-summary", onFailure),
  ]);
  return [...memberships, ...services];
}

/** PUBLIC invited positions (visiting roles etc.). */
export function fetchOrcidInvitedPositions(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidPosition[]> {
  return fetchOrcidAffiliations(orcid, "invited-positions", "invited-position-summary", onFailure);
}

/**
 * PUBLIC peer-review activity. ORCID already groups reviews per VENUE (each
 * `group`'s external-id is the journal's ISSN), so we count per group and keep
 * that ISSN. The convening-organization (often the publisher / Publons-Clarivate)
 * is only a FALLBACK label — the journal NAME isn't in ORCID and is resolved
 * downstream from the ISSN (see fetchJournalNamesByIssn).
 */
export interface OrcidPeerReviewGroup {
  /** Journal ISSN from the ORCID group external-id / review-group-id, if any. */
  issn?: string;
  /** Resolved journal name (filled downstream); falls back to `organization`. */
  journal?: string;
  /** Convening organization / publisher — the fallback display label. */
  organization: string;
  count: number;
}

function issnFromGroupId(value: unknown): string | undefined {
  const v = nonEmpty(value as string | undefined);
  return v && /^issn:/i.test(v) ? v.slice(5).trim() : undefined;
}

export async function fetchOrcidPeerReviews(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidPeerReviewGroup[]> {
  try {
    const data = await orcidGet<any>(orcid, "peer-reviews");
    const out: OrcidPeerReviewGroup[] = [];
    for (const g of toArray(data?.group)) {
      // The group-level external-id is normally the journal ISSN.
      let issn: string | undefined;
      for (const eid of toArray(g?.["external-ids"]?.["external-id"])) {
        issn = issnFromGroupId(eid?.["external-id-value"]);
        if (issn) break;
      }
      let count = 0;
      let organization: string | undefined;
      for (const prg of toArray(g?.["peer-review-group"])) {
        for (const s of toArray(prg?.["peer-review-summary"])) {
          count += 1;
          organization ??= nonEmpty(s?.["convening-organization"]?.name);
          issn ??= issnFromGroupId(s?.["review-group-id"]);
        }
      }
      if (count > 0) {
        out.push({
          issn,
          organization: organization ?? "Journals & conferences",
          count,
        });
      }
    }
    return out.sort((a, b) => b.count - a.count);
  } catch (err) {
    logger.warn("orcid.peer_reviews_fetch_failed", { err });
    onFailure?.();
    return [];
  }
}

/**
 * Disambiguated funder identifier from an ORCID organization block, prefixed
 * with its source (FUNDREF / ROR / GRID / RINGGOLD) so the identifier scheme is
 * unambiguous downstream. Undefined for a free-text organization with no
 * disambiguation — we never fabricate an id.
 */
function funderIdOf(org: any): string | undefined {
  const d = org?.["disambiguated-organization"];
  const id = nonEmpty(d?.["disambiguated-organization-identifier"]);
  if (!id) return undefined;
  const source = nonEmpty(d?.["disambiguation-source"]);
  return source ? `${source}:${id}` : id;
}

/** First grant/award number from a funding's external identifiers, if any. */
function awardIdOf(f: any): string | undefined {
  for (const e of toArray(f?.["external-ids"]?.["external-id"])) {
    const type = nonEmpty(e?.["external-id-type"])?.toLowerCase();
    // ORCID uses "grant_number" for the award number; accept it (or any value).
    if (type === "grant_number") {
      const v = nonEmpty(e?.["external-id-value"]);
      if (v) return v;
    }
  }
  // Fall back to the first external-id value of any type (still a real award ref).
  for (const e of toArray(f?.["external-ids"]?.["external-id"])) {
    const v = nonEmpty(e?.["external-id-value"]);
    if (v) return v;
  }
  return undefined;
}

/**
 * DOIs from one ORCID `external-ids` block, lower-cased. ORCID records both a
 * group-level (merged) id list and per-summary lists; we read whichever is given.
 * Only `external-id-type === "doi"` values are returned.
 */
function doisFromExternalIds(extIds: any): string[] {
  const out: string[] = [];
  for (const e of toArray(extIds?.["external-id"])) {
    const type = nonEmpty(e?.["external-id-type"])?.toLowerCase();
    if (type !== "doi") continue;
    const value = nonEmpty(e?.["external-id-value"]);
    if (value) out.push(value.toLowerCase());
  }
  return out;
}

/**
 * The raw, un-parsed ORCID `/works` JSON, or `null` on an upstream error (fails
 * soft). Three consumers each read `/works` but parse it differently — work TYPES
 * (DOI → type), self-asserted PATENTS, and work DOIs (for discovery). A single
 * sync fetches this ONCE and threads the parsed payload into all three, so ORCID's
 * polite pool isn't hit three times for the identical endpoint. (Route Handlers
 * don't get Next's fetch memoization, so concurrent duplicate requests would each
 * reach the network.) When a consumer is called WITHOUT a pre-fetched payload
 * (the standalone/unit-test path), it fetches `/works` itself via this helper.
 */
export type OrcidWorksPayload = unknown;

export async function fetchOrcidWorks(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidWorksPayload> {
  try {
    return await orcidGet<unknown>(orcid, "works");
  } catch (err) {
    logger.warn("orcid.works_fetch_failed", { err });
    onFailure?.();
    return null;
  }
}

/**
 * Resolve the `/works` payload a consumer parses: the caller's pre-fetched payload
 * when provided (shared across the sync's three consumers), otherwise a standalone
 * fetch. Centralizes the untyped cast in one place — ORCID's JSON is read
 * defensively via `toArray`/`nonEmpty` downstream.
 */
async function resolveWorksPayload(orcid: string, works?: OrcidWorksPayload): Promise<any> {
  return works !== undefined ? works : fetchOrcidWorks(orcid);
}

/**
 * The DOIs of the user's PUBLIC works as recorded in their ORCID profile. ORCID
 * groups works by identifier; the DOI sits on the group's merged `external-ids`
 * and/or each `work-summary`. Used to discover works OpenAlex didn't attribute to
 * the author (the diff lives in cv/orcidDiscovery). Returns a de-duplicated list
 * of lower-cased DOI strings. Pass `works` to reuse a `/works` payload already
 * fetched this sync; omit it to fetch standalone. Fails soft → [].
 */
export async function fetchOrcidWorkDois(
  orcid: string,
  works?: OrcidWorksPayload,
): Promise<string[]> {
  const data = await resolveWorksPayload(orcid, works);
  const seen = new Set<string>();
  for (const group of toArray(data?.group)) {
    for (const d of doisFromExternalIds(group?.["external-ids"])) seen.add(d);
    for (const ws of toArray(group?.["work-summary"])) {
      for (const d of doisFromExternalIds(ws?.["external-ids"])) seen.add(d);
    }
  }
  return [...seen];
}

/**
 * Map of the user's PUBLIC works keyed by **bare-lowercased DOI** → that work's
 * self-asserted ORCID work `type` (e.g. "journal-article", "conference-poster",
 * "data-set", "lecture-speech", "preprint"). ORCID's controlled work-type
 * vocabulary is richer than OpenAlex's venue heuristics, so the build uses it
 * (matched by DOI) to refine section placement — rescuing venue-less publications
 * from Preprints and pulling posters / talks / datasets out of it. ORCID groups
 * works by identifier; each `work-summary` carries its own `type` and DOIs. The
 * first non-empty type wins on a DOI conflict. Identifier-only — never a name
 * match. Pass `works` to reuse a `/works` payload already fetched this sync; omit
 * it to fetch standalone. Fails soft → {} (no override → existing OpenAlex routing
 * stands).
 */
export async function fetchOrcidWorkTypes(
  orcid: string,
  works?: OrcidWorksPayload,
): Promise<Record<string, string>> {
  const data = await resolveWorksPayload(orcid, works);
  const out: Record<string, string> = {};
  for (const group of toArray(data?.group)) {
    for (const ws of toArray(group?.["work-summary"])) {
      const type = nonEmpty(ws?.type)?.toLowerCase();
      if (!type) continue;
      // doisFromExternalIds already lower-cases; strip a scheme/doi.org prefix
      // so the key matches the build's bare-lowercased csl.DOI (toCsl `bareDoi`).
      for (const d of doisFromExternalIds(ws?.["external-ids"])) {
        const bare = d.replace(/^https?:\/\/(dx\.)?doi\.org\//, "").replace(/^doi:\s*/, "");
        if (bare && !out[bare]) out[bare] = type; // first non-empty wins
      }
    }
  }
  return out;
}

/**
 * Best-effort patent number from an ORCID work's external-ids. ORCID's dedicated
 * patent-identifier type is `pat`, so prefer that; otherwise fall back to the
 * first non-DOI value (a DOI shown as a "patent number" would be misleading).
 */
function patentNumberFromExternalIds(extIds: any): string | undefined {
  const ids = toArray(extIds?.["external-id"]);
  for (const e of ids) {
    if (nonEmpty(e?.["external-id-type"])?.toLowerCase() === "pat") {
      const v = nonEmpty(e?.["external-id-value"]);
      if (v) return v;
    }
  }
  for (const e of ids) {
    if (nonEmpty(e?.["external-id-type"])?.toLowerCase() === "doi") continue;
    const v = nonEmpty(e?.["external-id-value"]);
    if (v) return v;
  }
  return undefined;
}

/**
 * The owner's self-asserted PATENT works from their ORCID record (work
 * `type === "patent"`). Because these sit on the person's OWN ORCID iD, they are
 * an identifier match at the person level and are AUTO-INCLUDED downstream —
 * unlike EPO patents, which are name-matched review candidates. ORCID rarely
 * records a structured patent number, so `publicationNumber` is best-effort
 * (prefer the `pat` external-id, else the first non-DOI value) and the put-code
 * is kept as a stable `sourceId`. Applicants / inventors aren't in ORCID work
 * summaries → left empty. De-duped by put-code. Pass `works` to reuse a `/works`
 * payload already fetched this sync; omit it to fetch standalone. Fails soft → [].
 */
export async function fetchOrcidPatents(
  orcid: string,
  works?: OrcidWorksPayload,
): Promise<PatentRecord[]> {
  const data = await resolveWorksPayload(orcid, works);
  const out: PatentRecord[] = [];
  const seen = new Set<string>();
  for (const group of toArray(data?.group)) {
    for (const ws of toArray(group?.["work-summary"])) {
      if (nonEmpty(ws?.type)?.toLowerCase() !== "patent") continue;
      const title = nonEmpty(ws?.title?.title?.value);
      const putCode = ws?.["put-code"];
      if (!title || putCode == null) continue;
      const sourceId = String(putCode);
      if (seen.has(sourceId)) continue;
      seen.add(sourceId);
      const publicationNumber = patentNumberFromExternalIds(ws?.["external-ids"]);
      out.push({
        source: "orcid",
        title,
        applicants: [],
        inventors: [],
        year: yearOf(ws?.["publication-date"]),
        sourceId,
        ...(publicationNumber ? { publicationNumber } : {}),
      });
    }
  }
  return out;
}

/** Fetch the user's PUBLIC funding/grants from ORCID (fails soft → []). */
export async function fetchOrcidFundings(
  orcid: string,
  onFailure?: () => void,
): Promise<OrcidFunding[]> {
  try {
    const data = await orcidGet<any>(orcid, "fundings");
    const out: OrcidFunding[] = [];
    for (const group of toArray(data?.group)) {
      for (const f of toArray(group?.["funding-summary"])) {
        const title = nonEmpty(f?.title?.title?.value);
        const putCode = f?.["put-code"];
        if (!title || putCode == null) continue;
        out.push({
          putCode: String(putCode),
          title,
          organization: nonEmpty(f?.organization?.name),
          type: nonEmpty(f?.type),
          startYear: yearOf(f?.["start-date"]),
          endYear: yearOf(f?.["end-date"]),
          funderId: funderIdOf(f?.organization),
          awardId: awardIdOf(f),
        });
      }
    }
    return out;
  } catch (err) {
    logger.warn("orcid.fundings_fetch_failed", { err });
    onFailure?.();
    return [];
  }
}
