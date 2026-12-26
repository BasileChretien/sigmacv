import { resilientFetch } from "@/lib/http";
import { logger } from "@/lib/log";
import { normalizeOrcid } from "@/lib/openalex/types";
import { getOpenaireAccessToken } from "./auth";
import { OPENAIRE_PRODUCTS_API } from "./endpoint";

/**
 * OpenAIRE Graph API — the researcher's datasets & software, matched by ORCID.
 *
 * `research-products?authorId=…` returns a person's outputs. {@link isConfirmedAuthor}
 * keeps the identifier-matched ones, reliable to auto-include. The product objects carry
 * NO inline project / funding links, so OpenAIRE is used for DATASETS + SOFTWARE
 * (supplementing DataCite), NOT grants — grants come from ORCID funding + Crossref + the
 * national funder APIs. Fails soft → []. Uses a cached access token for higher rate
 * limits when configured, else anonymous.
 */

const USER_AGENT = "SigmaCV (+https://github.com/BasileChretien/sigmacv)";
const MAX_BYTES = 4_000_000;

/** A dataset / software output from OpenAIRE. */
export interface OpenaireOutput {
  /** Stable OpenAIRE id. */
  openaireId: string;
  title: string;
  type: "dataset" | "software";
  /** DOI when one of the product's PIDs is a DOI. */
  doi?: string;
  year?: number;
  publisher?: string;
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

/** First DOI from a product's `pids: [{ scheme, value }]`. */
function doiFromPids(pids: unknown): string | undefined {
  if (!Array.isArray(pids)) return undefined;
  for (const p of pids) {
    const rec = asRecord(p);
    if (rec?.scheme === "doi" && typeof rec.value === "string") return rec.value;
  }
  return undefined;
}

/** The iDs a product's authors carry, each with how sure OpenAIRE is of it. */
function authorIds(product: unknown): Record<string, unknown>[] {
  const authors = asRecord(product)?.authors;
  if (!Array.isArray(authors)) return [];
  return authors
    .map((a) => asRecord(asRecord(asRecord(a)?.pid)?.id))
    .filter((id) => id !== undefined);
}

/**
 * Whether OpenAIRE holds `orcid` as a confirmed iD of one of the product's authors.
 * The search also matches `orcid_pending`, an iD read in another source's metadata and
 * not confirmed by ORCID, which the versions before v3 left out. Those records come
 * mostly from DataCite, which SigmaCV asks itself, with its own exclusions.
 */
const isConfirmedAuthor = (product: unknown, orcid: string): boolean =>
  authorIds(product).some((id) => id.scheme === "orcid" && id.value === orcid);

function mapProduct(raw: unknown, type: "dataset" | "software"): OpenaireOutput | null {
  const p = asRecord(raw);
  const openaireId = typeof p?.id === "string" ? p.id : undefined;
  const title = typeof p?.mainTitle === "string" ? p.mainTitle : undefined;
  if (!p || !openaireId || !title) return null;
  const date = typeof p.publicationDate === "string" ? p.publicationDate : undefined;
  const year = date ? Number(date.slice(0, 4)) : undefined;
  return {
    openaireId,
    title,
    type,
    doi: doiFromPids(p.pids),
    year: Number.isFinite(year) ? year : undefined,
    publisher: typeof p.publisher === "string" ? p.publisher : undefined,
  };
}

async function fetchOutputsOfType(
  orcid: string,
  type: "dataset" | "software",
  token: string | null,
  onIncomplete: () => void,
): Promise<OpenaireOutput[]> {
  const url = new URL(OPENAIRE_PRODUCTS_API);
  url.searchParams.set("authorId", orcid);
  url.searchParams.set("type", type);
  url.searchParams.set("pageSize", "100");
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await resilientFetch(url, {
    headers,
    next: { revalidate: 86_400 },
    timeoutMs: 12_000,
  });
  if (!res.ok) throw new Error(`OpenAIRE request failed (${res.status})`);
  const body = await res.text();
  /* v8 ignore next -- defensive cap on a pathological response */
  if (body.length > MAX_BYTES) throw new Error("OpenAIRE answer too large");
  const data = JSON.parse(body) as { header?: unknown; results?: unknown };
  const results = Array.isArray(data.results) ? data.results : [];
  if (results.length > 0 && !results.some((item) => authorIds(item).length > 0)) {
    throw new Error("OpenAIRE answer without readable author iDs");
  }
  // Unconfirmed matches count towards the page, so a confirmed product may be past it.
  const found = Number(asRecord(data.header)?.numFound);
  if (found > results.length) {
    logger.warn("openaire.outputs_truncated", { type, found, read: results.length });
    onIncomplete();
  }
  const out: OpenaireOutput[] = [];
  for (const item of results) {
    if (!isConfirmedAuthor(item, orcid)) continue;
    const mapped = mapProduct(item, type);
    if (mapped) out.push(mapped);
  }
  return out;
}

/**
 * The researcher's datasets & software from OpenAIRE, matched by author ORCID.
 * De-duplicated by OpenAIRE id. Fails soft → []; `onFailure` tells a source that did
 * not answer in full (for either type) from one with nothing more to list.
 */
export async function fetchOpenaireOutputs(
  orcid: string,
  onFailure?: () => void,
): Promise<OpenaireOutput[]> {
  const bare = normalizeOrcid(orcid);
  if (!bare) return [];
  try {
    const token = await getOpenaireAccessToken();
    // Isolate the two fetches: a failure of one type (e.g. an HTML 5xx page that
    // fails JSON.parse) must not discard the other type's already-fetched results
    // via Promise.all's reject short-circuit.
    const failed = (err: unknown): OpenaireOutput[] => {
      logger.warn("openaire.outputs_fetch_failed", { err });
      onFailure?.();
      return [];
    };
    const incomplete = () => onFailure?.();
    const [datasets, software] = await Promise.all([
      fetchOutputsOfType(bare, "dataset", token, incomplete).catch(failed),
      fetchOutputsOfType(bare, "software", token, incomplete).catch(failed),
    ]);
    const seen = new Set<string>();
    const out: OpenaireOutput[] = [];
    for (const o of [...datasets, ...software]) {
      if (seen.has(o.openaireId)) continue;
      seen.add(o.openaireId);
      out.push(o);
    }
    return out;
  } catch (err) {
    logger.warn("openaire.outputs_fetch_failed", { err });
    onFailure?.();
    return [];
  }
}
