import { describe, expect, it } from "vitest";
import {
  ONBOARDING_PRIORITY,
  selectOnboardingStep,
  type OnboardingActivity,
} from "@/lib/onboardingSequence";

const activity = (over: Partial<OnboardingActivity> = {}): OnboardingActivity => ({
  syncReport: false,
  nextSteps: false,
  institution: false,
  indexing: false,
  digest: false,
  ...over,
});

describe("selectOnboardingStep", () => {
  it("returns null when no prompt is active", () => {
    expect(selectOnboardingStep(activity())).toBeNull();
  });

  it("shows the highest-priority active prompt (sync report wins)", () => {
    expect(
      selectOnboardingStep(activity({ syncReport: true, nextSteps: true, institution: true })),
    ).toBe("syncReport");
  });

  it("falls through to the nextSteps when the sync report is inactive", () => {
    expect(selectOnboardingStep(activity({ nextSteps: true, institution: true }))).toBe(
      "nextSteps",
    );
  });

  it("the institution ask shows only when nothing else is on screen", () => {
    expect(selectOnboardingStep(activity({ institution: true }))).toBe("institution");
    expect(selectOnboardingStep(activity({ nextSteps: true }))).toBe("nextSteps");
  });

  it("documents the priority order: sync report → nextSteps → institution → email offer", () => {
    expect([...ONBOARDING_PRIORITY]).toEqual([
      "syncReport",
      "nextSteps",
      "indexing",
      "institution",
      "digest",
    ]);
  });
});
