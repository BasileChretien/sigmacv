/**
 * How far apart single-record requests to Crossref start. It allows its polite pool 3 at
 * a time and 10 a second; this is 8.
 */
export const SPACING_MS = 125;

/** Waits for its turn: turns are `spacing()` ms apart, in the order asked. */
export function createPace(spacing: () => number = () => SPACING_MS): () => Promise<void> {
  let next = 0;
  return async () => {
    const now = Date.now();
    const turn = Math.max(now, next);
    next = turn + spacing();
    if (turn > now) await new Promise((resolve) => setTimeout(resolve, turn - now));
  };
}
