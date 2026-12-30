/**
 * In-process cache of rendered embeds (`/p/<slug>/embed`), one entry per CV and
 * request variant (section, filters, limit). An embed runs the same citeproc
 * render as the public page, and the page that frames it may be busy, so repeat
 * hits within the TTL are O(1) and concurrent misses on one variant render once.
 *
 * Only an allowed embed is ever cached, and `invalidatePublicPage` drops every
 * variant of a slug (`clearEmbedsFor`) on any publish-state change, so turning
 * embedding off or unpublishing takes effect at once, also for a render still
 * waiting for its citations (`dedupeEmbedRender`); owner edits and the scheduled
 * re-sync show within the TTL, counted from when the CV was read, as on the page.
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
const inFlight = new Map<string, Promise<EmbedEntry | null>>();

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

/** Cache a rendered embed, evicting the oldest entries past the count and byte budgets.
 *  `now` is when its CV was read. */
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

/**
 * Run `render` for this variant unless one is already in flight; share its result
 * (null = nothing to show). `render` reads the CV itself, consent included, so that
 * `isCurrent()` covers everything since that read: it turns false once the owner
 * changes a publish setting (`clearEmbedsFor`), and the result must then not be
 * cached. Later requests do not join such a render, as on the page.
 */
export function dedupeEmbedRender(
  slug: string,
  variant: string,
  render: (isCurrent: () => boolean) => Promise<EmbedEntry | null>,
): Promise<EmbedEntry | null> {
  const key = keyOf(slug, variant);
  const existing = inFlight.get(key);
  if (existing) return existing;
  const isCurrent = (): boolean => inFlight.get(key) === p;
  const p: Promise<EmbedEntry | null> = (async () => {
    // Start after `p` is registered, so `isCurrent` holds from the first line.
    await Promise.resolve();
    try {
      return await render(isCurrent);
    } finally {
      if (isCurrent()) inFlight.delete(key);
    }
  })();
  inFlight.set(key, p);
  return p;
}

/** Drop every cached variant of one CV's embeds, and forget those being rendered. */
export function clearEmbedsFor(slug: string): void {
  const prefix = `${slug}\n`;
  for (const map of [cache, inFlight]) {
    for (const key of map.keys()) if (key.startsWith(prefix)) map.delete(key);
  }
}

/** Test-only: clear the cache. */
export function __resetEmbedCache(): void {
  cache.clear();
  inFlight.clear();
}
