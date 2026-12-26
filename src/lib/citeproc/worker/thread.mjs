/**
 * The citation worker thread: receives `{ id, job }`, answers `{ id, entries }` or
 * `{ id, error }`. Started and supervised by `../bibliographyWorker.ts`. It gets
 * the locale files from its parent and touches neither the disk nor the network.
 */
import { createRequire } from "node:module";
import { parentPort, workerData } from "node:worker_threads";
import { formatBibliography, resolveLocaleKey } from "./format.mjs";

const citeproc = createRequire(import.meta.url)("citeproc");
const CSL = citeproc.CSL ?? citeproc;

const { locales, defaultLocale } = workerData;
const bundled = Object.keys(locales);
const getLocaleXml = (lang) => locales[resolveLocaleKey(lang, bundled, defaultLocale)];

parentPort.on("message", ({ id, job }) => {
  try {
    parentPort.postMessage({ id, entries: formatBibliography(CSL, job, getLocaleXml) });
  } catch (err) {
    parentPort.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
});
