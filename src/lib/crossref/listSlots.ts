/**
 * How many Crossref LIST queries one build runs at once.
 *
 * Crossref allows its polite pool 3 list queries at a time. A build has several to
 * make (what is registered against the iD, and the works' records by the hundred), and
 * each takes seconds whatever it returns, so they run side by side: through one set of
 * slots, which leaves a query to others however many of them are ready.
 */

const LIST_CONCURRENCY = 2;

export interface ListSlots {
  /** Runs `query` once a slot is free, in the order asked. */
  <T>(query: () => Promise<T>): Promise<T>;
  /** Whether a list query is running. */
  busy: () => boolean;
}

export function createListSlots(limit: number = LIST_CONCURRENCY): ListSlots {
  let free = limit;
  const waiting: Array<() => void> = [];
  const run = async <T>(query: () => Promise<T>): Promise<T> => {
    if (free > 0) free -= 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await query();
    } finally {
      // Handed straight to the next in line, so nobody can slip in between.
      const next = waiting.shift();
      if (next) next();
      else free += 1;
    }
  };
  return Object.assign(run, { busy: () => free < limit });
}
