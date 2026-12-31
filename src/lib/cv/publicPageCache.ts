/**
 * Tiny in-process cache for fully-rendered PUBLIC CV pages.
 *
 * The /p/[slug] route runs a CPU-heavy citeproc render; without caching, anyone
 * holding a published URL can flood anonymous GETs and pin the single app
 * process (denial of service). We cache the rendered response per slug for a
 * short TTL so repeat anonymous hits are O(1) (no DB read, no Zod parse, no
 * render).
 *
 * Freshness: publish / unpublish / indexing changes call `invalidatePublicPage`
 * for immediate effect; owner edits and the scheduled re-sync reflect within the
 * TTL, which the route counts from when it READ the CV, not from the end of the
 * render (a visitor who joins a render still running gets the CV that render read). The public page is a scheduled "living" page (not real-time), so brief
 * staleness is acceptable and unpublish is never delayed.
 *
 * Single-process only (matches the MVP's single container). A flood spread
 * across many distinct IPs is additionally bounded by the route's per-IP rate
 * limit; this cache neutralises a flood of a single (or few) published slug(s).
 */
import { __resetEmbedCache, clearEmbedsFor } from "./embedCache";

export interface PublicPageEntry {
  html: string;
  indexable: boolean;
  /**
   * Precomputed FAIR Signposting `Link` header value for this page. Cached
   * alongside the HTML because the cache-HIT path has no `CanonicalCv` to rebuild
   * it from. Optional only so cache-mechanics tests need not synthesize one — the
   * public route always populates it on the render path.
   */
  signposting?: string;
}

interface CacheRecord extends PublicPageEntry {
  expires: number; // epoch ms
}

const cache = new Map<string, CacheRecord>();
const MAX_ENTRIES = 2000;
const TTL_MS = 60_000; // 1 minute
// Total in-memory budget for cached rendered HTML. Bounds the heap the cache can
// hold regardless of individual entry sizes — so a few multi-MB CV renders can't
// pin gigabytes — WHILE still caching large/expensive renders so repeat anonymous
// hits stay O(1) (the main DoS defence for the public page: an expensive render
// is paid at most once per TTL, not on every hit).
const MAX_TOTAL_BYTES = 256_000_000;

/** Sum of cached HTML lengths (chars). */
function cachedHtmlBytes(): number {
  let total = 0;
  for (const rec of cache.values()) total += rec.html.length;
  return total;
}

// Short negative cache for slugs that resolved to "not found" — so a flood of
// random/invalid slugs (which bypass the render cache) doesn't hit the DB on
// every request. Kept brief so a freshly-published slug appears quickly.
const missCache = new Map<string, number>(); // slug -> expiry epoch ms
const MISS_TTL_MS = 30_000;
const MISS_MAX = 5000;

/** True if this slug recently resolved to "not found" (skip the DB read). */
export function isKnownMiss(slug: string, now: number = Date.now()): boolean {
  const exp = missCache.get(slug);
  if (exp === undefined) return false;
  if (now >= exp) {
    missCache.delete(slug);
    return false;
  }
  return true;
}

/** Record that a slug resolved to "not found" (negative cache). */
export function rememberMiss(slug: string, now: number = Date.now()): void {
  if (missCache.size >= MISS_MAX) {
    for (const [k, exp] of missCache) if (now >= exp) missCache.delete(k);
    if (missCache.size >= MISS_MAX) {
      const oldest = missCache.keys().next().value;
      if (oldest !== undefined) missCache.delete(oldest);
    }
  }
  missCache.set(slug, now + MISS_TTL_MS);
}

/** Return the cached rendered page for a slug, or null on miss/expiry. */
export function getCachedPublicPage(
  slug: string,
  now: number = Date.now(),
): PublicPageEntry | null {
  const rec = cache.get(slug);
  if (!rec) return null;
  if (now >= rec.expires) {
    cache.delete(slug);
    return null;
  }
  return { html: rec.html, indexable: rec.indexable, signposting: rec.signposting };
}

/** Cache a rendered page for a slug (only ever called for a published 200). `now` is
 *  when its CV was read. */
export function setCachedPublicPage(
  slug: string,
  entry: PublicPageEntry,
  now: number = Date.now(),
): void {
  cache.set(slug, {
    html: entry.html,
    indexable: entry.indexable,
    signposting: entry.signposting,
    expires: now + TTL_MS,
  });
  // Evict oldest insertions until within BOTH the entry-count and total-byte
  // budgets, so large/expensive renders stay cached without letting a few
  // multi-MB CVs pin unbounded heap.
  let total = cachedHtmlBytes();
  while (cache.size > MAX_ENTRIES || total > MAX_TOTAL_BYTES) {
    const oldest = cache.keys().next().value;
    /* v8 ignore next -- defensive: never evict the just-set entry / empty map */
    if (oldest === undefined || oldest === slug) break;
    total -= cache.get(oldest)!.html.length;
    cache.delete(oldest);
  }
}

/**
 * In-flight renders, keyed by slug. Coalesces concurrent anonymous hits on the
 * SAME uncached slug so an expensive citeproc render runs once, not once per
 * request — without this, N concurrent requests that all miss the cache before
 * the first finishes would each run the full (event-loop-blocking) render.
 */
const inFlightRenders = new Map<string, Promise<PublicPageEntry>>();

/**
 * Run `render` for `slug` unless one is already in flight, in which case await
 * the existing one and return its result. The in-flight entry clears when the
 * render settles (success or failure), so a later request renders fresh.
 *
 * A large CV's render waits seconds for its citations, long enough for the owner to
 * unpublish the page or change its settings meanwhile. `invalidatePublicPage`
 * therefore also forgets the render in flight: later requests don't join it, and
 * `isCurrent()` turns false, so that it must not be cached.
 */
export function dedupePublicRender(
  slug: string,
  render: (isCurrent: () => boolean) => Promise<PublicPageEntry>,
): Promise<PublicPageEntry> {
  const existing = inFlightRenders.get(slug);
  if (existing) return existing;
  const isCurrent = (): boolean => inFlightRenders.get(slug) === p;
  const p: Promise<PublicPageEntry> = (async () => {
    // Start after `p` is registered, so `isCurrent` holds from the first line.
    await Promise.resolve();
    try {
      return await render(isCurrent);
    } finally {
      if (isCurrent()) inFlightRenders.delete(slug);
    }
  })();
  inFlightRenders.set(slug, p);
  return p;
}

// ─── OG social-card image cache ──────────────────────────────────────────────
// The per-CV OG card (`/p/<slug>/og`) is rendered to a PNG by a CPU-heavy
// rasterizer (Satori → Resvg). Without a server cache, a flood of `/p/<slug>/og`
// hits (social-unfurl scrapers or a synthetic flood) spends the shared public
// rate-limit budget on image renders and starves the HTML page. Cache the PNG
// bytes per slug for a short TTL (matching the client `max-age`) and single-flight
// concurrent renders.

export interface OgImageEntry {
  bytes: Uint8Array;
  indexable: boolean;
}

interface ImageRecord extends OgImageEntry {
  expires: number;
}

interface ImageBytesCache {
  get(slug: string, now: number): OgImageEntry | null;
  set(slug: string, entry: OgImageEntry, now: number): void;
  dedupe(slug: string, render: () => Promise<OgImageEntry>): Promise<OgImageEntry>;
  delete(slug: string): void;
  clear(): void;
}

/**
 * Build a TTL- and byte-bounded cache of rendered PNG bytes with single-flight.
 */
function createImageBytesCache(
  ttlMs: number,
  maxEntries: number,
  maxBytes: number,
): ImageBytesCache {
  const store = new Map<string, ImageRecord>();
  const inFlight = new Map<string, Promise<OgImageEntry>>();
  return {
    get(slug, now) {
      const rec = store.get(slug);
      if (!rec) return null;
      if (now >= rec.expires) {
        store.delete(slug);
        return null;
      }
      return { bytes: rec.bytes, indexable: rec.indexable };
    },
    set(slug, entry, now) {
      store.set(slug, { bytes: entry.bytes, indexable: entry.indexable, expires: now + ttlMs });
      let total = 0;
      for (const r of store.values()) total += r.bytes.length;
      while (store.size > maxEntries || total > maxBytes) {
        const oldest = store.keys().next().value;
        /* v8 ignore next -- defensive: never evict the just-set entry / empty map */
        if (oldest === undefined || oldest === slug) break;
        total -= store.get(oldest)!.bytes.length;
        store.delete(oldest);
      }
    },
    dedupe(slug, render) {
      const existing = inFlight.get(slug);
      if (existing) return existing;
      const p = (async () => {
        try {
          return await render();
        } finally {
          inFlight.delete(slug);
        }
      })();
      inFlight.set(slug, p);
      return p;
    },
    delete(slug) {
      store.delete(slug);
    },
    clear() {
      store.clear();
      inFlight.clear();
    },
  };
}

// OG PNGs are ~50–150 KB: 5-minute TTL (matches the route's Cache-Control
// max-age), ≤1000 slugs, ≤64 MB.
const ogImageStore = createImageBytesCache(300_000, 1000, 64_000_000);

/** Cached OG PNG for a slug, or null on miss/expiry. */
export function getCachedOgImage(slug: string, now: number = Date.now()): OgImageEntry | null {
  return ogImageStore.get(slug, now);
}
/** Cache an OG PNG for a slug, bounded by entry count + total bytes. */
export function setCachedOgImage(
  slug: string,
  entry: OgImageEntry,
  now: number = Date.now(),
): void {
  ogImageStore.set(slug, entry, now);
}
/** Single-flight the (CPU-heavy) OG render for a slug, like dedupePublicRender. */
export function dedupeOgImage(
  slug: string,
  render: () => Promise<OgImageEntry>,
): Promise<OgImageEntry> {
  return ogImageStore.dedupe(slug, render);
}

/** Drop a slug from the cache — call on any publish/unpublish/index change so
 *  the new state (including 404 after unpublish) takes effect immediately. Also
 *  clears the negative cache so a freshly-published slug appears at once, and
 *  every cached embed of the CV, so turning embedding off is immediate too. */
export function invalidatePublicPage(slug: string): void {
  cache.delete(slug);
  inFlightRenders.delete(slug);
  missCache.delete(slug);
  ogImageStore.delete(slug);
  clearEmbedsFor(slug);
}

// ─── Public institution pages (/i/<ror-id>) ──────────────────────────────────
// Rendered per ROR id from the opted-in CVs. Same TTL as the CV page; bounded by
// entry count (an institution page is small — no citeproc render). The consent
// setter purges the ids a researcher withdrew from, so withdrawal is effective
// immediately rather than within the TTL.

const institutionCache = new Map<string, CacheRecord>();
const INSTITUTION_MAX_ENTRIES = 1000;

/** Cached rendered institution page for a bare ROR id, or null on miss/expiry. */
export function getCachedInstitutionPage(
  rorId: string,
  now: number = Date.now(),
): PublicPageEntry | null {
  const rec = institutionCache.get(rorId);
  if (!rec) return null;
  if (now >= rec.expires) {
    institutionCache.delete(rorId);
    return null;
  }
  return { html: rec.html, indexable: rec.indexable, signposting: rec.signposting };
}

/** Cache a rendered institution page for a bare ROR id. */
export function setCachedInstitutionPage(
  rorId: string,
  entry: PublicPageEntry,
  now: number = Date.now(),
): void {
  institutionCache.set(rorId, { ...entry, expires: now + TTL_MS });
  while (institutionCache.size > INSTITUTION_MAX_ENTRIES) {
    const oldest = institutionCache.keys().next().value;
    /* v8 ignore next -- defensive: never evict the just-set entry / empty map */
    if (oldest === undefined || oldest === rorId) break;
    institutionCache.delete(oldest);
  }
}

/** Drop the cached pages of these ROR ids — called when a researcher withdraws
 *  (or loses, with indexing / publishing) their institution-page consent, so
 *  the withdrawal is visible at once. No-op-safe: unknown ids, duplicates and
 *  an empty list are fine. */
export function purgeInstitutionPages(rorIds: readonly string[]): void {
  for (const id of rorIds) institutionCache.delete(id);
}

/** Test-only: clear the cache. */
export function __resetPublicPageCache(): void {
  cache.clear();
  missCache.clear();
  ogImageStore.clear();
  institutionCache.clear();
  __resetEmbedCache();
}
