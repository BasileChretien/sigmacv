/**
 * The owner's consent to let OTHER websites show one section of their public CV
 * in an iframe (`/p/<slug>/embed`), and the sites allowed to frame it.
 *
 * Pure. Turns what the owner typed into CSP `frame-ancestors` host sources,
 * decides what the publish-state setter stores, and builds the header value the
 * embed route sends. The consent is separate from publishing and from indexing:
 * off by default, cleared on unpublish, and an embed of a CV that is not indexed
 * stays out of search results.
 *
 * Fail closed. Nothing the owner types can reach the header except a valid
 * `https://host[:port]` or `https://*.host` source, and a stored list that was
 * not empty never widens to "any site" because some of its entries stopped
 * being valid.
 */

/** Most sites one CV may list. */
export const MAX_EMBED_ORIGINS = 10;
/** Longest entry accepted (a host name is at most 253 characters). */
export const MAX_EMBED_ORIGIN_INPUT = 300;

/** What the publish route forwards. An omitted field keeps the stored value. */
export interface EmbeddingRequest {
  allow?: boolean;
  origins?: readonly string[];
}

/** The two `Cv` columns this consent lives in. */
export interface EmbeddingColumns {
  allowEmbedding: boolean;
  embedOrigins: string[];
}

/** Thrown when the owner's list holds an entry that is not a site, or too many. */
export class EmbedOriginError extends Error {
  constructor(
    message: string,
    readonly invalidOrigins: string[],
  ) {
    super(message);
    this.name = "EmbedOriginError";
  }
}

/** One DNS label: letters, digits and hyphens, not starting or ending with one. */
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** A top-level label: letters, or an internationalised (`xn--`) label. Rules out IP literals. */
const TOP_LABEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
/** The only shape a stored source may have; checked again before it reaches a header. */
const STORED_SOURCE = /^https:\/\/(?:\*\.)?[a-z0-9.-]+(?::\d{1,5})?$/;
/** Characters that never belong in a site entry (path, query, credentials, separators). */
const FORBIDDEN = /[/?#@\\\s;,'"*]/;
const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;

function isHostName(host: string): boolean {
  if (host.length > 253) return false;
  const labels = host.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return false;
  return TOP_LABEL.test(labels[labels.length - 1]!);
}

/**
 * The CSP host source for one site the owner typed, or null when it is not one.
 * Accepts `example.org`, `https://www.example.org/`, `https://*.example.org` and
 * an explicit port; lower-cases the host and writes an internationalised name in
 * its ASCII form. Refuses any scheme but https, paths, queries, credentials, IP
 * addresses and a bare `*`.
 */
export function normalizeEmbedOrigin(input: string): string | null {
  const raw = input.trim();
  if (!raw || raw.length > MAX_EMBED_ORIGIN_INPUT) return null;
  const scheme = SCHEME.exec(raw);
  if (scheme && scheme[1]!.toLowerCase() !== "https") return null;
  let rest = scheme ? raw.slice(scheme[0].length) : raw;
  if (rest.endsWith("/")) rest = rest.slice(0, -1);
  const wildcard = rest.startsWith("*.");
  if (wildcard) rest = rest.slice(2);
  if (!rest || FORBIDDEN.test(rest)) return null;
  let url: URL;
  try {
    url = new URL(`https://${rest}`);
  } catch {
    return null;
  }
  if (!isHostName(url.hostname)) return null;
  const port = url.port ? `:${url.port}` : "";
  return `https://${wildcard ? "*." : ""}${url.hostname}${port}`;
}

/** Whether a stored value is still a source `normalizeEmbedOrigin` would write. */
export function isEmbedOrigin(value: string): boolean {
  return STORED_SOURCE.test(value) && normalizeEmbedOrigin(value) === value;
}

/**
 * Normalise the owner's list: every entry must be a site (the error names the
 * ones that are not), duplicates collapse, and at most `MAX_EMBED_ORIGINS` remain.
 */
export function normalizeEmbedOrigins(inputs: readonly string[]): string[] {
  const invalid: string[] = [];
  const sources: string[] = [];
  for (const input of inputs) {
    const source = normalizeEmbedOrigin(input);
    if (!source) invalid.push(input.slice(0, MAX_EMBED_ORIGIN_INPUT));
    else if (!sources.includes(source)) sources.push(source);
  }
  if (invalid.length > 0) {
    throw new EmbedOriginError("Each site must be an https:// address", invalid);
  }
  if (sources.length > MAX_EMBED_ORIGINS) {
    throw new EmbedOriginError(`At most ${MAX_EMBED_ORIGINS} sites`, []);
  }
  return sources;
}

/**
 * What the publish-state setter stores. Embedding stands only while the page is
 * published. The site list is replaced only when the request carries one, and it
 * is kept when the switch goes off: turning the switch back on must never widen
 * the owner's earlier "only these sites" to "any site". Throws `EmbedOriginError`
 * before anything is written.
 */
export function resolveEmbedding(
  published: boolean,
  stored: EmbeddingColumns,
  requested?: EmbeddingRequest,
): EmbeddingColumns {
  const embedOrigins =
    requested?.origins !== undefined
      ? normalizeEmbedOrigins(requested.origins)
      : [...stored.embedOrigins];
  const allowEmbedding = published && (requested?.allow ?? stored.allowEmbedding);
  return { allowEmbedding, embedOrigins };
}

/**
 * The `frame-ancestors` source list for the embed route. `'self'` always (the
 * editor previews the embed); then the owner's sites, or every https site when
 * the owner listed none. A stored entry that is no longer valid is dropped, and
 * the list stays narrow even if every entry was dropped.
 */
export function frameAncestors(embedOrigins: readonly string[]): string {
  if (embedOrigins.length === 0) return "'self' https:";
  return ["'self'", ...embedOrigins.filter(isEmbedOrigin)].join(" ");
}
