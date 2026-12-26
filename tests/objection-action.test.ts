import { beforeEach, describe, expect, it, vi } from "vitest";

const { signIn, redirect } = vi.hoisted(() => ({ signIn: vi.fn(), redirect: vi.fn() }));
vi.mock("@/auth", () => ({ signIn }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/cv/previewSuppression", () => ({ setOrcidPreviewSuppressed: vi.fn() }));

import { objectWithOrcid } from "@/app/object/actions";

beforeEach(() => vi.clearAllMocks());

describe("objectWithOrcid", () => {
  it("sends the visitor to ORCID through the objection provider", async () => {
    signIn.mockResolvedValue("https://orcid.org/oauth/authorize?client_id=x");
    await objectWithOrcid();
    expect(signIn).toHaveBeenCalledWith("orcid-object", {
      redirectTo: "/object/done",
      redirect: false,
    });
    expect(redirect).toHaveBeenCalledWith("https://orcid.org/oauth/authorize?client_id=x");
  });

  it("says the objection was not recorded when ORCID cannot be reached", async () => {
    signIn.mockResolvedValue("https://sigmacv.org/auth/error?error=Configuration");
    await objectWithOrcid();
    expect(redirect).toHaveBeenCalledWith("/object/done?outcome=failed");
  });
});
