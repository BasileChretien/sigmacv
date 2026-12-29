/**
 * How long an UPDATE of a CV waits for Crossref: for its query by iD, and in all for the
 * works' records. Crossref answers in 3 to 10 s on most days, and in up to 30 s on some
 * (measured 2026-12-29). The CV keeps what Crossref said before, and a work without an
 * answer is asked about first next time. A first import has nothing to keep, so it waits
 * for as long as the queries themselves may take.
 */
export const CROSSREF_UPDATE_WAIT_MS = 10_000;

/**
 * What `work` gives, or what `over` gives once `ms` have passed (never, when undefined).
 * The work goes on, so that its answer can serve the next update.
 */
export async function waitAtMost<T>(
  work: Promise<T>,
  ms: number | undefined,
  over: () => T,
): Promise<T> {
  if (ms === undefined) return work;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(over()), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
