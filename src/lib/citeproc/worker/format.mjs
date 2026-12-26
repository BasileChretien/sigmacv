/**
 * The one place that formats bibliographies with citeproc (`validateStyleXml` in
 * `engine.ts` also builds an engine, to test a custom style). The app imports it
 * (`engine.ts`) and so does the worker thread (`thread.mjs`), so a bibliography is
 * the same whichever thread formatted it. Plain JavaScript because the worker is
 * loaded from disk, outside the Next.js bundle: no TypeScript, no "@/" imports, nothing but this folder.
 *
 * @typedef {{ id: string }} Item
 * @typedef {{ id: string, content: string }} Entry
 */

/**
 * Map a requested language tag ("fr-FR", "fr", "ja"…) to one of the bundled
 * locales, by primary subtag; anything else falls back to the default.
 *
 * @param {string | undefined} lang
 * @param {readonly string[]} bundled
 * @param {string} fallback
 * @returns {string}
 */
export function resolveLocaleKey(lang, bundled, fallback) {
  const primary = (lang ?? "").toLowerCase().split("-")[0];
  return bundled.find((l) => l.toLowerCase().split("-")[0] === primary) ?? fallback;
}

/**
 * Format a bibliography: one entry per item, in the order the style decides.
 *
 * @param {any} CSL the citeproc module
 * @param {{
 *   items: readonly Item[],
 *   styleXml: string,
 *   locale: string,
 *   outputFormat: "html" | "text",
 * }} job
 * @param {(lang: string) => string} getLocaleXml
 * @returns {Entry[]}
 */
export function formatBibliography(CSL, { items, styleXml, locale, outputFormat }, getLocaleXml) {
  const itemMap = new Map(items.map((it) => [it.id, it]));
  const sys = {
    retrieveLocale: getLocaleXml,
    retrieveItem: (/** @type {string} */ id) => {
      const item = itemMap.get(id);
      // Defensive: citeproc only requests ids we registered, so this never fires
      // in practice, but it surfaces a clear error instead of an opaque crash.
      if (!item) throw new Error(`[citeproc] unknown item id: ${id}`);
      return item;
    },
  };

  const engine = new CSL.Engine(sys, styleXml, locale);
  if (outputFormat === "html") {
    // Render DOIs and URLs as clickable <a> anchors — off by default in
    // citeproc-js, which emits them as bare text. The document wrapper
    // (`pageShell`) then makes every anchor open in a new tab. This is HTML-only:
    // the plain-text format (consumed by Markdown/LaTeX/DOCX) carries no markup.
    engine.opt.development_extensions.wrap_url_and_doi = true;
  } else {
    engine.setOutputFormat(outputFormat);
  }
  engine.updateItems(items.map((i) => i.id));

  const bib = engine.makeBibliography();
  // Styles without a bibliography section (e.g. note styles) return false. None
  // of the bundled styles do, so this guard is defensive.
  if (!bib) return [];

  const [params, entries] = bib;
  const entryIds = params.entry_ids ?? [];
  return entries.map((/** @type {string} */ content, /** @type {number} */ i) => {
    const idEntry = entryIds[i];
    const id = Array.isArray(idEntry) ? idEntry[0] : idEntry;
    return { id: String(id ?? items[i]?.id ?? i), content };
  });
}
