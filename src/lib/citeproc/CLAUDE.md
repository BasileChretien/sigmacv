# citeproc

CSL citation rendering — the reason citations are **identical across every output format**.

- **`engine.ts`** — builds a `citeproc-js` engine from vendored CSL assets, with `retrieveLocale`/`retrieveItem` reading from `assets/`. Engine init is ~0.7s, which is why the test timeout is raised.
- **`worker/`** — `format.mjs` is the only code that formats a bibliography, shared by the main thread (`engine.ts`) and the worker thread (`thread.mjs`); `validateStyleXml` in `engine.ts` also builds an engine, on the main thread, to test a custom style. Plain JavaScript loaded from disk: no `@/` imports. The Dockerfile and `next.config.ts` must ship the folder; if it is missing, renders silently fall back to the main thread and log `citeproc.worker_failed`.
- **`warm.ts`** + **`bibliographyWorker.ts`** — format a CV's missing bibliographies on that thread (from 30 works up) and put them in the cache `renderBibliography` reads. Any new async path that renders a CV calls `render/warmCitations.ts` right before its render, with the same `cv`; otherwise a large CV holds up every other request while it is formatted. Await nothing between the two. When 12,000 works are already waiting it throws `CitationsBusyError`: a route answers 503 (the streamed no-login preview answers `busy`), never a main-thread render.
- **`assets.ts`** — loads the vendored `.csl` styles + en-US locale. They are vendored by **`npm run fetch-csl`** (not committed-by-hand); the "missing asset" branches are defensive and marked `/* v8 ignore */`.
- **`styleCatalog.ts`** + **`customStyle.ts`** — the selectable style list and validation/resolution of a chosen style (strict CSL validation; the editor's single searchable style control resolves through here).
- **`highlight.ts`** — wraps the account holder's `selfNameVariants` for **`authoredBySelf` items only**. Highlighting is identifier-driven; a name string is never the trigger, so common names / CJK scripts never false-highlight.

Renderers consume citeproc **text** output via `render/prepare.ts` — don't re-format citations per format.
