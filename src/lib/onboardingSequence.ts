/**
 * First-run onboarding prompts used to stack — a new user could face the
 * "what changed" sync banner and the next-steps card at once. This
 * module is the single source of truth for which ONE prompt is shown at a time,
 * and in what order.
 *
 * The publish nudge is deliberately NOT an onboarding step: prompting someone to
 * publish a freshly-imported, un-curated CV produces poor public pages. It now
 * fires later, after a successful document export (the "this is presentable"
 * signal) — see `PublishNudge` + `CvWorkspace`.
 *
 * Pure (no React, no DOM) so the priority logic is unit-tested directly; the
 * editor computes each prompt's `active` flag (its condition met AND not yet
 * dismissed) and asks here which one wins.
 */

export type OnboardingStep = "syncReport" | "nextSteps" | "indexing" | "institution" | "digest";

/**
 * Priority order, highest first:
 *  1. `syncReport`  — what the latest sync changed: the most timely,
 *     "here's what just happened" context. On a first visit the host holds the
 *     first import's report back until the next steps are closed.
 *  2. `nextSteps`   — the first-visit card: check, choose a layout, download.
 *  3. `indexing`    — the one-time "Should search engines index your page?"
 *     ask, once the page is live and not yet indexable. Before the institution
 *     ask because listing REQUIRES indexing: the two are asked in the order
 *     they can apply, never together.
 *  4. `institution` — the one-time "List yourself under {institution}?" ask.
 *     Late, because it is a choice about a page that is already live: it waits
 *     for everything about the CV itself. Its `active` flag is also false while
 *     the research-consent prompt or a freeze-request banner is on screen —
 *     those two are answered on their own terms and are NOT steps here (making
 *     them steps would hold the sync banner back for a whole session), so the
 *     editor folds them into this step's condition instead.
 *  5. `digest`      — the one-time offer of the email updates. Last: it is
 *     about coming back, so it waits for everything about this visit.
 */
export const ONBOARDING_PRIORITY: readonly OnboardingStep[] = [
  "syncReport",
  "nextSteps",
  "indexing",
  "institution",
  "digest",
];

/** Each step is "active" when its own condition is met AND it isn't dismissed. */
export type OnboardingActivity = Record<OnboardingStep, boolean>;

/**
 * The single onboarding prompt to show right now (highest-priority active step),
 * or null when none is active.
 */
export function selectOnboardingStep(activity: OnboardingActivity): OnboardingStep | null {
  return ONBOARDING_PRIORITY.find((step) => activity[step]) ?? null;
}
