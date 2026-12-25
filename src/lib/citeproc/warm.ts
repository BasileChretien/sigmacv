import { logger } from "@/lib/log";
import { getStyleXml } from "./assets";
import { BibliographyTimeoutError, formatOnWorker } from "./bibliographyWorker";
import {
  bibliographyKey,
  cachedBibliography,
  storeBibliography,
  type BibliographyRequest,
  type RenderedEntry,
} from "./engine";

/**
 * Below this many works still to format, the main thread does it: that takes a
 * fraction of a second, and a small CV never queues behind a very large one.
 */
const MIN_WORKS = 30;

/** Bibliographies being formatted now, so the same one is not formatted twice. */
const inFlight = new Map<string, Promise<RenderedEntry[]>>();

function formatOnce(key: string, req: BibliographyRequest): Promise<RenderedEntry[]> {
  const running = inFlight.get(key);
  if (running) return running;
  const { items, styleKey, locale, outputFormat } = req;
  const job = formatOnWorker({ items, styleXml: getStyleXml(styleKey), locale, outputFormat });
  const tracked = job.finally(() => inFlight.delete(key));
  inFlight.set(key, tracked);
  return tracked;
}

/**
 * Put these bibliographies in the cache `renderBibliography` reads, formatting the
 * missing ones on the worker thread. Fail-soft: if the thread cannot do it, nothing
 * is cached and the render formats them itself, as it did before there was a thread.
 * The exception is a timeout, which is thrown: that document must not be tried on
 * the main thread.
 */
export async function warmBibliographies(requests: BibliographyRequest[]): Promise<void> {
  const wanted = requests
    .filter((r) => r.items.length > 0)
    .map((req) => {
      const key = bibliographyKey(req);
      return { key, req, cached: cachedBibliography(key) };
    });
  const missing = wanted.filter((w) => !w.cached);
  if (missing.reduce((n, w) => n + w.req.items.length, 0) < MIN_WORKS) return;

  const results = await Promise.allSettled(wanted.map((w) => w.cached ?? formatOnce(w.key, w.req)));
  // Stored together, with nothing awaited between here and the caller's render, so
  // another CV's bibliographies cannot push these out of the cache in the meantime.
  // The ones that were already cached are stored again for the same reason.
  let failure: unknown;
  results.forEach((r, i) => {
    if (r.status === "fulfilled") storeBibliography(wanted[i]!.key, r.value);
    else if (!(failure instanceof BibliographyTimeoutError)) failure = r.reason;
  });
  if (failure instanceof BibliographyTimeoutError) throw failure;
  if (failure) logger.warn("citeproc.worker_fallback", { err: failure });
}
