import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/cv/previewSuppression", () => ({ setOrcidPreviewSuppressed: vi.fn() }));

import { rerouteFailedObjection } from "@/lib/auth/objectionCallback";

const ORIGIN = "https://sigmacv.org";
const callback = (provider: string) =>
  new Request(`${ORIGIN}/api/auth/callback/${provider}?code=c&state=s`);
const redirect = (to: string) =>
  new Response(null, { status: 302, headers: { Location: to, "Set-Cookie": "state=; Max-Age=0" } });
const FAILED = `${ORIGIN}/auth/error?error=Configuration`;

describe("rerouteFailedObjection", () => {
  it("answers a failed objection on the objection's own page, cookies kept", () => {
    const out = rerouteFailedObjection(callback("orcid-object"), redirect(FAILED));
    expect(out.status).toBe(302);
    expect(out.headers.get("Location")).toBe(`${ORIGIN}/object/done?outcome=failed`);
    expect(out.headers.get("Set-Cookie")).toBe("state=; Max-Age=0");
  });

  it("does so too when the person declined at ORCID, which Auth.js sends home", () => {
    const declined = redirect(`${ORIGIN}/?error=OAuthCallbackError`);
    expect(rerouteFailedObjection(callback("orcid-object"), declined).headers.get("Location")).toBe(
      `${ORIGIN}/object/done?outcome=failed`,
    );
  });

  it("leaves a failed ordinary sign-in on the sign-in error page", () => {
    const res = redirect(FAILED);
    expect(rerouteFailedObjection(callback("orcid"), res)).toBe(res);
  });

  it("leaves a recorded objection, and an answer that is no redirect, alone", () => {
    const done = redirect(`${ORIGIN}/object/done?outcome=suppressed`);
    expect(rerouteFailedObjection(callback("orcid-object"), done)).toBe(done);
    const plain = new Response("x");
    expect(rerouteFailedObjection(callback("orcid-object"), plain)).toBe(plain);
  });
});
