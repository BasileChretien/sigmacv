import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  unsubscribeByToken: vi.fn(),
  confirmContactEmailByToken: vi.fn(),
  verifyUnsubscribeToken: vi.fn(),
  enforceRateLimit: vi.fn(),
}));
vi.mock("@/lib/email/digest", () => ({
  unsubscribeByToken: mocks.unsubscribeByToken,
  confirmContactEmailByToken: mocks.confirmContactEmailByToken,
}));
vi.mock("@/lib/email/unsubscribeToken", () => ({
  verifyUnsubscribeToken: mocks.verifyUnsubscribeToken,
}));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: mocks.enforceRateLimit }));

import { GET as confirm } from "@/app/api/email/confirm/route";
import { GET as unsubscribe, POST as unsubscribePost } from "@/app/api/email/unsubscribe/route";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { digestEmail } from "@/lib/i18n/digestEmail";
import nextConfig from "../next.config";

const req = (path: string, query: string, method = "GET") =>
  new Request(`https://cv.example.org/api/email/${path}?${query}`, { method });

beforeEach(() => {
  mocks.unsubscribeByToken.mockReset().mockResolvedValue(true);
  mocks.confirmContactEmailByToken.mockReset().mockResolvedValue(true);
  mocks.verifyUnsubscribeToken.mockReset().mockReturnValue("user-1");
  mocks.enforceRateLimit.mockReset().mockResolvedValue({ ok: true });
});

describe("the pages the mailed links land on", () => {
  it("opening the unsubscribe link changes nothing and offers a button, in every language", async () => {
    for (const lang of SUPPORTED_LOCALES) {
      const res = await unsubscribe(req("unsubscribe", `token=t&lang=${lang}`));
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain(digestEmail(lang).unAsk);
      expect(html).toContain(
        `<form method="post"><button type="submit">${digestEmail(lang).unButton}</button></form>`,
      );
      expect(html).not.toContain(digestEmail(lang).unDone);
    }
    // A mail scanner that opens every link must not unsubscribe anyone, nor use
    // up the attempts of the person who then presses the button.
    expect(mocks.unsubscribeByToken).not.toHaveBeenCalled();
    expect(mocks.enforceRateLimit).not.toHaveBeenCalled();
  });

  it("the button unsubscribes, without a session, in every language", async () => {
    for (const lang of SUPPORTED_LOCALES) {
      const res = await unsubscribePost(req("unsubscribe", `token=t&lang=${lang}`, "POST"));
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(digestEmail(lang).unDone);
      expect(html).not.toContain("<form");
    }
    expect(mocks.unsubscribeByToken).toHaveBeenLastCalledWith("t");
  });

  it("accepts the mail client's own one-click POST (RFC 8058)", async () => {
    const post = new Request("https://cv.example.org/api/email/unsubscribe?token=t", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: "List-Unsubscribe=One-Click",
    });
    expect((await unsubscribePost(post)).status).toBe(200);
    expect(mocks.unsubscribeByToken).toHaveBeenCalledWith("t");
  });

  it("confirms an address", async () => {
    const res = await confirm(req("confirm", "token=t&lang=de-DE"));
    expect(await res.text()).toContain(digestEmail("de-DE").ceDone);
  });

  it("says when a link is not valid, or used too often, and ignores a forged language", async () => {
    mocks.verifyUnsubscribeToken.mockReturnValue(null);
    mocks.unsubscribeByToken.mockResolvedValue(false);
    mocks.confirmContactEmailByToken.mockResolvedValue(false);
    const bad = await unsubscribe(req("unsubscribe", "lang=%22%3E%3Cscript%3E"));
    expect(bad.status).toBe(400);
    const html = await bad.text();
    expect(html).toContain('<html lang="en-US">');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<form");
    expect((await unsubscribePost(req("unsubscribe", "token=x", "POST"))).status).toBe(400);
    expect((await confirm(req("confirm", ""))).status).toBe(400);
    mocks.enforceRateLimit.mockResolvedValue({ ok: false });
    expect((await unsubscribePost(req("unsubscribe", "token=t", "POST"))).status).toBe(429);
    expect((await confirm(req("confirm", "token=t"))).status).toBe(429);
  });

  // A header set by a route is replaced by the one `next.config.ts` sets for the
  // same path, so the policy has to be there. For one key, the last rule wins.
  it("sends no referrer from these pages: their address holds the token", async () => {
    const rules = await nextConfig.headers!();
    const referrer = rules
      .filter((r) => r.source === "/:path*" || r.source === "/api/email/:path*")
      .flatMap((r) => r.headers)
      .filter((h) => h.key === "Referrer-Policy");
    expect(referrer.at(-1)?.value).toBe("no-referrer");
  });
});
