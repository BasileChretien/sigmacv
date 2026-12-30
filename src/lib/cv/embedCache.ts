/**
 * In-process cache of rendered embeds (`/p/<slug>/embed`), one entry per CV and
 * request variant (section, filters, limit). An embed runs the same citeproc
 * render as the public page, and the page that frames it may be busy, so repeat
 * hits within the TTL are O(1) and concurrent misses on one variant render once.
 *
 * Only an allowed embed is ever cached, and `invalidatePublicPage` drops every
 * variant of a slug (`clearEmbedsFor`) on any publish-state change, so turning
 * embedding off or unpublishing takes effect at once; owner edits and the
 * scheduled re-sync show within the TTL, as on the page.
 */

export interface EmbedEntry {
  html: string;
  indexable: boolean;
  /** The `frame-ancestors` source list the response carries. */
  frameAncestors: string;
}

interface EmbedRecord extends EmbedEntry {
  expires: number; // epoch ms
}

const TTL_MS = 60_000;
const MAX_ENTRIES = 2000;
// An embed is one section, so far smaller than a page; still bound the heap.
const MAX_TOTAL_BYTES = 64_000_000;

const cache = new Map<string, EmbedRecord>();
const inFlight = new Map<string, Promise<EmbedEntry>>();

/** Slugs never contain a newline (`isValidPublicSlug`), so the prefix is unambiguous. */
function keyOf(slug: string, variant: string): string {
  return `${slug}\n${variant}`;
}

/** The cached embed for this CV and variant, or null on a miss or expiry. */
export function getCachedEmbed(
  slug: string,
  variant: string,
  now: number = Date.now(),
): EmbedEntry | null {
  const key = keyOf(slug, variant);
  const rec = cache.get(key);
  if (!rec) return null;
  if (now >= rec.expires) {
    cache.delete(key);
    return null;
  }
  return { html: rec.html, indexable: rec.indexable, frameAncestors: rec.frameAncestors };
}

/** Cache a rendered embed, evicting the oldest entries past the count and byte budgets. */
export function setCachedEmbed(
  slug: string,
  variant: string,
  entry: EmbedEntry,
  now: number = Date.now(),
): void {
  const key = keyOf(slug, variant);
  cache.set(key, { ...entry, expires: now + TTL_MS });
  let total = 0;
  for (const rec of cache.values()) total += rec.html.length;
  while (cache.size > MAX_ENTRIES || total > MAX_TOTAL_BYTES) {
    const oldest = cache.keys().next().value;
    /* v8 ignore next -- defensive: never evict the just-set entry / empty map */
    if (oldest === undefined || oldest === key) break;
    total -= cache.get(oldest)!.html.length;
    cache.delete(oldest);
  }
}

/** Run `render` for this variant unless one is already in flight; share its result. */
export function dedupeEmbedRender(
  slug: string,
  variant: string,
  render: () => Promise<EmbedEntry>,
): Promise<EmbedEntry> {
  const key = keyOf(slug, variant);
  const existing = inFlight.get(key);
  if (existing) return existing;
  const p = (async () => {
    try {
      return await render();
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, p);
  return p;
}

/** Drop every cached variant of one CV's embeds. */
export function clearEmbedsFor(slug: string): void {
  const prefix = `${slug}\n`;
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
}

/** Test-only: clear the cache. */
export function __resetEmbedCache(): void {
  cache.clear();
  inFlight.clear();
}
