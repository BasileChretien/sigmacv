import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import type { CslItem } from "@/types/csl";
import { DEFAULT_LOCALE, getLocaleXml, getStyleXml } from "./assets";
import { formatBibliography } from "./worker/format.mjs";

// citeproc-js ships a CommonJS build. Load it via createRequire so it works
// under ESM ("type": "module") in both Next's Node runtime and Vitest.
const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const citeprocModule: any = require("citeproc");
const CSL: any = citeprocModule.CSL ?? citeprocModule;

export type CiteprocOutputFormat = "html" | "text";

export interface RenderedEntry {
  /** Matches the CslItem.id that produced this entry. */
  id: string;
  /** Bibliography entry in the requested output format (HTML or plain text). */
  content: string;
}

/**
 * Render memo. Constructing a CSL.Engine and generating a bibliography for 100+
 * works is the dominant render cost, and it repeats on every preview keystroke,
 * every export, and every public-page GET. Cache the result by (style, locale,
 * format, content fingerprint); editing a section title (items unchanged) is
 * then free. Bounded LRU so memory can't grow unbounded.
 */
const bibCache = new Map<string, RenderedEntry[]>();
const BIB_CACHE_MAX = 64;

/** Everything that decides what a bibliography looks like. */
export interface BibliographyRequest {
  items: CslItem[];
  styleKey: string;
  locale: string;
  outputFormat: CiteprocOutputFormat;
}

/** Hashed as JSON, which writes out malformed characters that UTF-8 would make alike. */
const sha256 = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("base64");

/** The last style hashed. A CV's lists share one, and a custom style can be large. */
let lastStyle = { xml: "", hash: sha256("") };

function styleHash(xml: string): string {
  if (xml !== lastStyle.xml) lastStyle = { xml, hash: sha256(xml) };
  return lastStyle.hash;
}

/**
 * The cache key of a bibliography. It covers the CONTENT of the style, because custom
 * styles are registered by id and two CVs can hold different revisions of one. A
 * cryptographic hash, because the cache is shared: a checksum that is easy to collide
 * would let one document show up as another's citations.
 */
export function bibliographyKey(
  { items, styleKey, locale, outputFormat }: BibliographyRequest,
  styleXml: string = getStyleXml(styleKey),
): string {
  return sha256([styleHash(styleXml), locale, outputFormat, items]);
}

/** A bibliography formatted earlier, if it is still in the cache. */
export function cachedBibliography(key: string): RenderedEntry[] | undefined {
  return bibCache.get(key);
}

/** Cache a bibliography as the newest entry (also when it was already there). */
export function storeBibliography(key: string, entries: RenderedEntry[]): void {
  bibCache.delete(key);
  if (bibCache.size >= BIB_CACHE_MAX) {
    bibCache.delete(bibCache.keys().next().value as string);
  }
  bibCache.set(key, entries);
}

/**
 * Render a CSL bibliography for the given items in a given style + output
 * format. Returns one {id, content} per item, in the order citeproc emits them
 * (the style decides sort order). Pure with respect to the CSL assets on disk.
 *
 * Every output format (HTML preview/PDF, Markdown, LaTeX, DOCX) renders through
 * this one path, so citations are identical everywhere. A large bibliography is
 * formatted beforehand on a worker thread (`warm.ts`) and is found in the cache here.
 */
export function renderBibliography(
  items: CslItem[],
  styleKey: string,
  locale: string = DEFAULT_LOCALE,
  outputFormat: CiteprocOutputFormat = "html",
): RenderedEntry[] {
  if (items.length === 0) return [];

  const styleXml = getStyleXml(styleKey);
  const cacheKey = bibliographyKey({ items, styleKey, locale, outputFormat }, styleXml);
  const cached = cachedBibliography(cacheKey);
  if (cached) return cached;

  const result = formatBibliography(CSL, { items, styleXml, locale, outputFormat }, getLocaleXml);
  storeBibliography(cacheKey, result);
  return result;
}

/**
 * Validate that an XML string is a usable INDEPENDENT CSL style by actually
 * building an engine and rendering a one-item bibliography. This catches the
 * cases that matter for us: malformed XML, dependent styles (which need their
 * parent and throw here), and note-only styles (no `<bibliography>` →
 * `makeBibliography()` returns false). Returns a reason on failure.
 */
export function validateStyleXml(
  xml: string,
  locale: string = DEFAULT_LOCALE,
): { ok: true } | { ok: false; reason: string } {
  const probe: CslItem = {
    id: "__probe__",
    type: "article-journal",
    title: "Probe",
    author: [{ family: "Doe", given: "Jane" }],
    issued: { "date-parts": [[2020, 1, 1]] },
  };
  const sys = {
    retrieveLocale: (lang: string) => getLocaleXml(lang),
    retrieveItem: () => probe,
  };
  try {
    const engine = new CSL.Engine(sys, xml, locale);
    engine.updateItems([probe.id]);
    const bib = engine.makeBibliography();
    if (!bib || !Array.isArray((bib as [unknown, string[]])[1])) {
      return {
        ok: false,
        reason: "This style has no bibliography (note-only styles aren't supported).",
      };
    }
    return { ok: true };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "unknown error";
    return { ok: false, reason: `citeproc rejected the style: ${detail}` };
  }
}
