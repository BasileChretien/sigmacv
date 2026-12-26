import { describe, expect, it } from "vitest";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { nextStepsStrings } from "@/lib/i18n/nextSteps";

describe("next-steps copy", () => {
  it.each(SUPPORTED_LOCALES)("%s is complete and keeps its placeholders", (locale) => {
    const s = nextStepsStrings(locale);
    expect(Object.values(s).every((v) => v.trim().length > 0)).toBe(true);
    expect(s.checkFlagged).toContain("{n}");
    expect(s.checkClear).toContain("{notMine}");
    expect(s.designCta).toContain("{design}");
  });

  it("falls back to English for an unknown locale", () => {
    expect(nextStepsStrings("xx")).toBe(nextStepsStrings("en-US"));
  });
});
