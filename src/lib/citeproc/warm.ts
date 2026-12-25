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

/**
 * Works that may be waiting for the thread (or being formatted) when another CV
 * arrives: as many as the largest document allowed, about 2 minutes of work. Each
 * waiting CV is held in memory, so without a limit the queue could fill the server.
 * For the same reason a CV asked for twice counts twice, although it is formatted once.
 */
const MAX_WAITING_WORKS = 12_000;
let waitingWorks = 0;

/**
 * Too many works are waiting already. Like a timeout, and unlike every other failure,
 * this must not lead to formatting on the main thread: routes answer 503.
 */
export class CitationsBusyError extends Error {
  constructor() {
    super("Too many citations are waiting to be formatted.");
    this.name = "CitationsBusyError";
  }
}

/** What a route's 503 answer tells the client to wait. */
export const CITATIONS_RETRY_AFTER_SEC = "30";

/** Bibliographies being formatted now, so the same one is not formatted twice. */
const inFlight = new Map<string, Promise<RenderedEntry[]>>();

function formatOnce(
  key: string,
  { items, locale, outputFormat }: BibliographyRequest,
  styleXml: string,
): Promise<RenderedEntry[]> {
  const running = inFlight.get(key);
  if (running) return running;
  const job = formatOnWorker({ items, styleXml, locale, outputFormat });
  const tracked = job.finally(() => inFlight.delete(key));
  inFlight.set(key, tracked);
  return tracked;
}

/**
 * Put these bibliographies in the cache `renderBibliography` reads, formatting the
 * missing ones on the worker thread. Fail-soft: if the thread cannot do it, nothing
 * is cached and the render formats them itself, as it did before there was a thread.
 * The exceptions are a timeout and a full queue (`CitationsBusyError`), which are
 * thrown: neither document may be formatted on the main thread.
 */
export async function warmBibliographies(requests: BibliographyRequest[]): Promise<void> {
  const wanted = requests
    .filter((r) => r.items.length > 0)
    .map((req) => {
      const key = bibliographyKey(req);
      return { key, req, cached: cachedBibliography(key) };
    });
  const missing = wanted.filter((w) => !w.cached);
  const works = missing.reduce((n, w) => n + w.req.items.length, 0);
  if (works < MIN_WORKS) return;
  if (waitingWorks >= MAX_WAITING_WORKS) throw new CitationsBusyError();

  // Read before anything is awaited: custom styles are registered by id for the whole
  // process, and another CV may register a different style under the same id meanwhile.
  const jobs = wanted.map((w) => ({ ...w, styleXml: getStyleXml(w.req.styleKey) }));
  const done = new Map<string, RenderedEntry[]>();
  let failure: unknown;
  waitingWorks += works;
  try {
    // One at a time, so that a CV refused for a timeout leaves nothing in the queue.
    for (const { key, req, cached, styleXml } of jobs) {
      try {
        done.set(key, cached ?? done.get(key) ?? (await formatOnce(key, req, styleXml)));
      } catch (err) {
        if (err instanceof BibliographyTimeoutError) throw err;
        failure = err;
      }
    }
  } finally {
    waitingWorks -= works;
  }
  // Stored together, with nothing awaited between here and the caller's render, so
  // another CV's bibliographies cannot push these out of the cache in the meantime.
  // The ones that were already cached are stored again for the same reason.
  for (const [key, entries] of done) storeBibliography(key, entries);
  if (failure) logger.warn("citeproc.worker_fallback", { err: failure });
}
