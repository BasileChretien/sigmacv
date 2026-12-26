import { XMLParser } from "fast-xml-parser";
import { resilientFetch } from "@/lib/http";
import { logger } from "@/lib/log";
import { validOrcidOrNull } from "@/lib/orcid/validate";

/**
 * DBLP — the researcher's CONFERENCE papers (computer science), matched by ORCID.
 *
 * Two steps: resolve ORCID → DBLP PID via the SPARQL endpoint (the ORCID anchor),
 * then read the person's bibliography XML and keep only `<inproceedings>`
 * (conference/workshop papers — the gap OpenAlex tends to miss for CS). Keyless,
 * fails soft → []. Returns [] when the ORCID isn't linked to a DBLP profile.
 */

const SPARQL = "https://sparql.dblp.org/sparql";
const USER_AGENT = "SigmaCV (+https://github.com/BasileChretien/sigmacv)";
const MAX_BYTES = 8_000_000;

export interface DblpConferencePaper {
  /** Stable DBLP record key (e.g. "conf/jcdl/MichelsFLSS17"). */
  key: string;
  title: string;
  /** Conference name (the `<booktitle>`). */
  venue?: string;
  year?: number;
  doi?: string;
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}
function toArray<T>(v: T | T[] | undefined): T[] {
  return Array.isArray(v) ? v : v === undefined ? [] : [v];
}

/** Resolve an ORCID to its DBLP PID via SPARQL, or null. */
async function resolvePid(orcid: string): Promise<string | null> {
  const query = `SELECT ?author WHERE { ?author <https://dblp.org/rdf/schema#orcid> <https://orcid.org/${orcid}> . }`;
  const url = new URL(SPARQL);
  url.searchParams.set("query", query);
  url.searchParams.set("format", "json");
  const res = await resilientFetch(url, {
    headers: { Accept: "application/sparql-results+json", "User-Agent": USER_AGENT },
    next: { revalidate: 86_400 },
    timeoutMs: 12_000,
  });
  if (!res.ok) throw new Error(`DBLP iD lookup failed (${res.status})`);
  const data = JSON.parse(await res.text()) as {
    results?: { bindings?: unknown[] };
  };
  const first = asRecord(data.results?.bindings?.[0]);
  const value = asRecord(first?.author)?.value;
  if (typeof value !== "string") return null;
  const m = /\/pid\/(.+)$/.exec(value);
  if (!m) return null;
  const pid = m[1] as string;
  // The PID is interpolated into `https://dblp.org/pid/${pid}.xml`. A DBLP PID is
  // a slash-delimited path of word chars (e.g. "92/1116", "h/JohnEHopcroft"), so
  // the slash is a legitimate separator (can't encodeURIComponent it). Allow-list
  // the shape and reject "." segments so a hostile/garbled SPARQL value can't add
  // a query/fragment/traversal that re-points the outbound request.
  if (!/^[A-Za-z0-9][A-Za-z0-9/_-]*$/.test(pid) || pid.includes("..")) return null;
  return pid;
}

/** DOI from a DBLP `<ee>` value (string or array of links). */
function doiFromEe(ee: unknown): string | undefined {
  for (const raw of toArray(ee)) {
    const url = typeof raw === "string" ? raw : asRecord(raw)?.["#text"];
    if (typeof url === "string") {
      const m = /doi\.org\/(10\.\S+)$/i.exec(url);
      if (m) return m[1];
    }
  }
  return undefined;
}

function parseConferencePapers(xml: string): DblpConferencePaper[] {
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_" });
  const doc = parser.parse(xml) as Record<string, unknown>;
  const person = asRecord(doc.dblpperson);
  const records = toArray(person?.r as unknown);
  const out: DblpConferencePaper[] = [];
  for (const raw of records) {
    const r = asRecord(raw);
    const inproc = asRecord(r?.inproceedings); // keep ONLY conference papers
    if (!inproc) continue;
    const title = typeof inproc.title === "string" ? inproc.title.replace(/\.$/, "") : undefined;
    const key = typeof inproc["@_key"] === "string" ? inproc["@_key"] : undefined;
    if (!title || !key) continue;
    const yearNum = Number(inproc.year);
    out.push({
      key,
      title,
      venue: typeof inproc.booktitle === "string" ? inproc.booktitle : undefined,
      year: Number.isFinite(yearNum) && yearNum > 0 ? yearNum : undefined,
      doi: doiFromEe(inproc.ee),
    });
  }
  return out;
}

/** Fails soft → []; `onFailure` tells a DBLP that did not answer from one with
 *  nothing to list. */
export async function fetchDblpConferencePapers(
  orcid: string,
  onFailure?: () => void,
): Promise<DblpConferencePaper[]> {
  // Strict: the iD is interpolated into SPARQL below, so anything that is not a
  // checksum-valid ORCID is "no such person", never a query fragment.
  const bare = validOrcidOrNull(orcid);
  if (!bare) return [];
  try {
    const pid = await resolvePid(bare);
    if (!pid) return [];
    const res = await resilientFetch(`https://dblp.org/pid/${pid}.xml`, {
      headers: { Accept: "application/xml", "User-Agent": USER_AGENT },
      next: { revalidate: 86_400 },
      timeoutMs: 12_000,
    });
    if (!res.ok) throw new Error(`DBLP record request failed (${res.status})`);
    const xml = await res.text();
    /* v8 ignore next -- defensive cap on a pathological response */
    if (xml.length > MAX_BYTES) throw new Error("DBLP record too large");
    return parseConferencePapers(xml);
  } catch (err) {
    logger.warn("dblp.fetch_failed", { err });
    onFailure?.();
    return [];
  }
}
