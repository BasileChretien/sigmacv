import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { logger } from "@/lib/log";
import type { CslItem } from "@/types/csl";
import { BUNDLED_LOCALES, DEFAULT_LOCALE, getLocaleXml } from "./assets";
import type { CiteprocOutputFormat, RenderedEntry } from "./engine";

/**
 * Formats bibliographies on a second thread. citeproc is synchronous and takes
 * about 10 ms per work, so a 600-work CV formatted on the main thread holds up
 * every other visitor's request for several seconds.
 *
 * ONE thread, started on first use and kept (a warm citeproc is about twice as fast
 * as a cold one); jobs queue. The thread file is loaded from disk, not bundled: the
 * Dockerfile and `next.config.ts` ship the `worker/` folder next to the CSL assets.
 */

export interface BibliographyJob {
  items: CslItem[];
  styleXml: string;
  locale: string;
  outputFormat: CiteprocOutputFormat;
}

/**
 * The thread spent the whole time allowance on one job. Deliberately distinct from
 * every other failure: those are safe to redo on the main thread, but redoing this
 * one there would stop the site for at least as long.
 */
export class BibliographyTimeoutError extends Error {
  constructor(ms: number) {
    super(`Formatting the citations took longer than ${ms} ms.`);
    this.name = "BibliographyTimeoutError";
  }
}

/** Generous: the largest document allowed (12,000 entries) needs about 2 minutes. */
const JOB_TIMEOUT_MS = 180_000;

interface Pending {
  job: BibliographyJob;
  resolve: (entries: RenderedEntry[]) => void;
  reject: (err: Error) => void;
}

interface Thread {
  worker: Worker;
  path: string;
  /** Unanswered jobs, oldest (the one running) first. */
  pending: Map<number, Pending>;
  timer?: NodeJS.Timeout;
}

let current: Thread | null = null;
let nextId = 0;

function threadPath(): string {
  return join(process.cwd(), "src", "lib", "citeproc", "worker", "thread.mjs");
}

/** Give up on a thread: its unanswered jobs fail, and the next job starts a new one. */
function retire(thread: Thread, err: Error): void {
  if (current === thread) current = null;
  clearTimeout(thread.timer);
  const waiting = [...thread.pending.values()];
  thread.pending.clear();
  for (const p of waiting) p.reject(err);
  void thread.worker.terminate();
}

/** (Re)start the clock for the job now running. Waiting in the queue is not counted. */
function watch(thread: Thread, timeoutMs: number): void {
  clearTimeout(thread.timer);
  const running = thread.pending.keys().next().value;
  if (running === undefined) return;
  thread.timer = setTimeout(() => {
    logger.error("citeproc.worker_timeout", { timeoutMs });
    thread.pending.get(running)?.reject(new BibliographyTimeoutError(timeoutMs));
    thread.pending.delete(running);
    // Those queued behind it go to a new thread, each with a clock of its own. They
    // must not fail over to the main thread: one may be the same document again.
    const queued = [...thread.pending.values()];
    thread.pending.clear();
    retire(thread, new Error("The citation worker was restarted."));
    for (const { job, resolve, reject } of queued) {
      formatOnWorker(job, { path: thread.path, timeoutMs }).then(resolve, reject);
    }
  }, timeoutMs);
  thread.timer.unref();
}

function start(path: string, timeoutMs: number): Thread {
  const locales = Object.fromEntries(BUNDLED_LOCALES.map((l) => [l, getLocaleXml(l)]));
  const worker = new Worker(/* turbopackIgnore: true */ path, {
    workerData: { locales, defaultLocale: DEFAULT_LOCALE },
    // The thread needs nothing from the environment, so it is not given the secrets.
    env: {},
  });
  // Never keep the process alive for an idle thread.
  worker.unref();
  const thread: Thread = { worker, path, pending: new Map() };

  worker.on("message", (msg: { id: number; entries?: RenderedEntry[]; error?: string }) => {
    const job = thread.pending.get(msg.id);
    thread.pending.delete(msg.id);
    watch(thread, timeoutMs);
    if (msg.entries) job?.resolve(msg.entries);
    else job?.reject(new Error(msg.error));
  });
  worker.on("error", (err) => {
    logger.error("citeproc.worker_failed", { err });
    retire(thread, err instanceof Error ? err : new Error(String(err)));
  });
  worker.on("exit", () => retire(thread, new Error("The citation worker stopped.")));
  return thread;
}

/** Format one bibliography on the worker thread. Rejects if the thread cannot. */
export function formatOnWorker(
  job: BibliographyJob,
  opts: { path?: string; timeoutMs?: number } = {},
): Promise<RenderedEntry[]> {
  const timeoutMs = opts.timeoutMs ?? JOB_TIMEOUT_MS;
  return new Promise((resolve, reject) => {
    const thread = (current ??= start(opts.path ?? threadPath(), timeoutMs));
    const id = nextId++;
    // Posted first: a job that cannot be copied to the thread throws here, and must
    // not stay in the queue.
    thread.worker.postMessage({ id, job });
    thread.pending.set(id, { job, resolve, reject });
    if (thread.pending.size === 1) watch(thread, timeoutMs);
  });
}

/** Test-only: stop the thread. */
export async function __stopBibliographyWorker(): Promise<void> {
  const thread = current;
  if (!thread) return;
  retire(thread, new Error("The citation worker stopped."));
  await thread.worker.terminate();
}
