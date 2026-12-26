import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  unsubscribeByToken: vi.fn(),
  confirmContactEmailByToken: vi.fn(),
  enforceRateLimit: vi.fn(),
}));
vi.mock("@/lib/email/digest", () => ({
  unsubscribeByToken: mocks.unsubscribeByToken,
  confirmContactEmailByToken: mocks.confirmContactEmailByToken,
}));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: mocks.enforceRateLimit }));

import { GET as confirm } from "@/app/api/email/confirm/route";
import { GET as unsubscribe, POST as unsubscribePost } from "@/app/api/email/unsubscribe/route";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { digestEmail } from "@/lib/i18n/digestEmail";

const req = (path: string, query: string, method = "GET") =>
  new Request(`https://cv.example.org/api/email/${path}?${query}`, { method });

beforeEach(() => {
  mocks.unsubscribeByToken.mockReset().mockResolvedValue(true);
  mocks.confirmContactEmailByToken.mockReset().mockResolvedValue(true);
  mocks.enforceRateLimit.mockReset().mockResolvedValue({ ok: true });
});

describe("the pages the mailed links land on", () => {
  it("unsubscribes in one click, without a session, in every language", async () => {
    for (const lang of SUPPORTED_LOCALES) {
      const res = await unsubscribe(req("unsubscribe", `token=t&lang=${lang}`));
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain(`<html lang="${lang}">`);
      expect(html).toContain(digestEmail(lang).unDone);
    }
    expect(mocks.unsubscribeByToken).toHaveBeenLastCalledWith("t");
  });

  it("accepts the mail client's own one-click POST (RFC 8058)", async () => {
    expect((await unsubscribePost(req("unsubscribe", "token=t", "POST"))).status).toBe(200);
  });

  it("confirms an address", async () => {
    const res = await confirm(req("confirm", "token=t&lang=de-DE"));
    expect(await res.text()).toContain(digestEmail("de-DE").ceDone);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("says when a link is not valid, or used too often, and ignores a forged language", async () => {
    mocks.unsubscribeByToken.mockResolvedValue(false);
    mocks.confirmContactEmailByToken.mockResolvedValue(false);
    const bad = await unsubscribe(req("unsubscribe", "lang=%22%3E%3Cscript%3E"));
    expect(bad.status).toBe(400);
    const html = await bad.text();
    expect(html).toContain('<html lang="en-US">');
    expect(html).not.toContain("<script");
    expect((await confirm(req("confirm", ""))).status).toBe(400);
    mocks.enforceRateLimit.mockResolvedValue({ ok: false });
    expect((await unsubscribe(req("unsubscribe", "token=t"))).status).toBe(429);
    expect((await confirm(req("confirm", "token=t"))).status).toBe(429);
  });
});
