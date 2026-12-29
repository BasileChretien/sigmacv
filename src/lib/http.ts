/**
 * Shared resilient fetch for outbound calls to external research APIs
 * (OpenAlex, ORCID, ROR, DataCite, Crossref, …).
 *
 * Every external call MUST have a timeout and bounded retry — a hung upstream
 * connection otherwise stalls a whole sync (and the cron resync) indefinitely.
 * Retries cover transient 429/5xx and network errors with exponential backoff,
 * honoring `Retry-After` when present.
 */

export interface ResilientFetchOptions {
  timeoutMs?: number;
  /** Number of RETRIES after the first attempt (so total attempts = retries+1). */
  retries?: number;
  /**
   * Wall-clock budget over ALL attempts and the waits between them (default: none,
   * so a hung upstream costs `timeoutMs` × attempts). No attempt outlives it and no
   * retry starts past it. It allows a `timeoutMs` long enough for a slow answer
   * without multiplying it by the number of attempts.
   */
  totalMs?: number;
  /**
   * For an upstream whose slowness strikes single requests at random: when the first
   * attempt has not been answered after this long, the same request is sent once more
   * and the first answer to arrive is taken (default: never). For idempotent requests
   * only. One extra request at most, whatever the number of retries.
   */
  secondAfterMs?: number;
  headers?: Record<string, string>;
  /** Next.js fetch cache hint (server components / route handlers). */
  next?: { revalidate?: number };
  /** `"no-store"` keeps a request out of Next's data cache entirely — required
   *  when any part of the URL is chosen by an anonymous visitor, since each
   *  distinct URL would otherwise write a disk entry. Pass `next: undefined`
   *  alongside it. */
  cache?: "no-store";
  /** `PUT` exists for the idempotent DataCite DOI update (tombstone). */
  method?: "GET" | "POST" | "PUT";
  body?: BodyInit;
  /**
   * Redirect handling (default: fetch's `"follow"`). Trusted, hard-coded hosts
   * (OpenAlex, ORCID, …) leave this unset. Callers fetching a USER-SUPPLIED URL
   * that they SSRF-validated up front MUST pass `"error"` so a 3xx to an internal
   * target can't bypass that check by being silently followed.
   */
  redirect?: RequestRedirect;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_RETRIES = 2;
const MAX_BACKOFF_MS = 8_000;
/**
 * Cap on ONE `Retry-After` wait. The header is honoured (it is the polite
 * thing to do) but an upstream asking for an hour would otherwise hold a sync
 * — or a whole cron tick, which now makes a few hundred paced calls — hostage
 * to a single response; past this the request simply retries and, if still
 * rate-limited, fails fast to the caller's fail-soft path.
 */
const MAX_RETRY_AFTER_MS = 30_000;

function backoffMs(attempt: number): number {
  // 400ms, 800ms, 1600ms … capped.
  return Math.min(MAX_BACKOFF_MS, 400 * 2 ** attempt);
}

function retryAfterMs(res: Response): number | null {
  const ra = res.headers.get("retry-after");
  if (!ra) return null;
  const secs = Number(ra);
  return Number.isFinite(secs) ? Math.min(MAX_RETRY_AFTER_MS, secs * 1000) : null;
}

/** Whether `res` settles the matter while the other request is still under way: an
 *  answer does, and so does the first request being refused for what it asks. */
function isFinal(res: Response, isSecond: boolean): boolean {
  if (res.status < 400) return true;
  return !isSecond && res.status < 500 && res.status !== 429;
}

/**
 * One attempt: `send`, and `send` again after `secondAfterMs` without an answer; the
 * first answer is taken. A failure only counts once no other request is under way, and
 * a wait the server asked for (`Retry-After`) is kept even when the other request fails
 * after it. The first request is never cancelled for the second: it is left to finish,
 * within `timeoutMs`, because it is the one that fills Next's data cache.
 */
function attemptOnce(
  send: (signal: AbortSignal, isSecond: boolean) => Promise<Response>,
  timeoutMs: number,
  secondAfterMs?: number,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const underWay = new Set<AbortController>();
    let refused: Response | undefined;
    let settled = false;

    const start = async (isSecond: boolean) => {
      const controller = new AbortController();
      underWay.add(controller);
      const result = await send(controller.signal, isSecond).then(
        (res) => ({ res }),
        (err: unknown) => ({ err }),
      );
      underWay.delete(controller);
      if (underWay.size === 0) clearTimeout(timeout);
      const res = "res" in result ? result.res : undefined;
      if (settled) {
        // Too late to be used. The data cache reads its own copy.
        void res?.body?.cancel().catch(() => undefined);
        return;
      }
      if (underWay.size > 0 && !(res && isFinal(res, isSecond))) {
        refused = res;
        return;
      }
      settled = true;
      clearTimeout(second);
      if (!isSecond) underWay.forEach((c) => c.abort());
      const failed = !res || !isFinal(res, isSecond);
      const answer = failed && refused && retryAfterMs(refused) ? refused : res;
      if (answer) resolve(answer);
      else reject((result as { err: unknown }).err);
    };

    const timeout = setTimeout(() => underWay.forEach((c) => c.abort()), timeoutMs);
    const second =
      secondAfterMs === undefined ? undefined : setTimeout(() => void start(true), secondAfterMs);
    void start(false);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Fetch with a per-attempt timeout and bounded retry on transient failures.
 * Returns the final Response (callers handle status). Throws only on a network
 * error / timeout that persists across all attempts.
 */
export async function resilientFetch(
  url: string | URL,
  opts: ResilientFetchOptions = {},
): Promise<Response> {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = DEFAULT_RETRIES,
    totalMs = Infinity,
    secondAfterMs,
    headers,
    next,
    cache,
    method = "GET",
    body,
    redirect,
  } = opts;

  const send = (signal: AbortSignal, isSecond: boolean) => {
    // Next's data cache makes a request wait for an identical one already under way, so
    // the second one stays out of it.
    const caching = isSecond
      ? { cache: "no-store" as const }
      : { ...(next ? { next } : {}), ...(cache ? { cache } : {}) };
    return fetch(url, {
      method,
      headers,
      body,
      signal,
      ...caching,
      ...(redirect ? { redirect } : {}),
    });
  };

  const deadline = Date.now() + totalMs;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await attemptOnce(
        send,
        Math.min(timeoutMs, deadline - Date.now()),
        attempt === 0 ? secondAfterMs : undefined,
      );
      // Retry transient server/rate-limit statuses (but not the last attempt).
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const wait = retryAfterMs(res) ?? backoffMs(attempt);
        if (Date.now() + wait < deadline) {
          await sleep(wait);
          continue;
        }
      }
      return res;
    } catch (err) {
      lastErr = err;
      const wait = backoffMs(attempt);
      if (attempt >= retries || Date.now() + wait >= deadline) break;
      await sleep(wait);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Request to ${String(url)} failed`);
}

/**
 * A response body as text, read chunk by chunk against a deadline (epoch ms) and
 * a byte cap: undefined when there is no body, when it stalls past the deadline or
 * when it grows past `maxBytes` — the stream is then cancelled at once, never
 * buffered whole first. {@link resilientFetch}'s timeout stops at the headers, so a
 * caller holding a wall-clock budget reads the body through this.
 */
export async function readBodyWithin(
  res: Response,
  deadline: number,
  maxBytes: number,
): Promise<string | undefined> {
  const reader = res.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<"timed-out">((resolve) => {
        timer = setTimeout(() => resolve("timed-out"), Math.max(0, deadline - Date.now()));
      });
      const chunk = await Promise.race([reader.read(), timedOut]).finally(() =>
        clearTimeout(timer),
      );
      if (chunk === "timed-out") return undefined;
      if (chunk.done) return text + decoder.decode();
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) return undefined;
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    /* v8 ignore next -- cancelling a finished or errored stream is fail-soft by design */
    void reader.cancel().catch(() => undefined);
  }
}
