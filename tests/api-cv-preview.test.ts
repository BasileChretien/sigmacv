import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getPublishState: vi.fn(),
  warmCitations: vi.fn(),
  renderCvHtml: vi.fn(),
  renderPublicCvHtml: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/auth", () => ({ auth: vi.fn(async () => ({ user: { id: "u1" } })) }));
vi.mock("@/lib/security/origin", () => ({ isSameOrigin: () => true }));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/siteUrl", () => ({ absoluteUrl: (p: string) => `https://sigmacv.test/${p}` }));
vi.mock("@/lib/log", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: mocks.error } }));
vi.mock("@/lib/cv/sync", () => ({
  MAX_TOTAL_CV_ITEMS: 12_000,
  cvItemCount: () => 0,
  getPublishState: mocks.getPublishState,
}));
vi.mock("@/lib/render/warmCitations", () => ({ warmCitations: mocks.warmCitations }));
vi.mock("@/lib/render/html", () => ({ renderCvHtml: mocks.renderCvHtml }));
vi.mock("@/lib/render/publicStyles", () => ({ renderPublicCvHtml: mocks.renderPublicCvHtml }));

import { POST } from "@/app/api/cv/preview/route";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { CitationsBusyError } from "@/lib/citeproc/warm";

const document = buildCanonicalCv({
  id: "cv_preview",
  resolved: { orcid: "0000-0002-7483-2489", authorIds: [], displayName: "Basile Chrétien" },
  works: [],
  now: "2026-06-02T00:00:00.000Z",
});
const post = (surface?: string) =>
  POST(
    new Request("https://sigmacv.test/api/cv/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ document, surface }),
    }),
  );

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.getPublishState.mockResolvedValue({ published: true, publicSlug: "basile" });
  mocks.renderCvHtml.mockReturnValue("<document>");
  mocks.renderPublicCvHtml.mockReturnValue("<public>");
});

describe("POST /api/cv/preview", () => {
  // Anything awaited between the two gives other CVs time to push the freshly
  // formatted citations out of the cache.
  it("formats the citations last, right before the render", async () => {
    const res = await post();
    expect(await res.json()).toEqual({ html: "<document>" });
    expect(mocks.renderCvHtml.mock.calls[0]![1]).toMatchObject({
      publicPageUrl: "https://sigmacv.test/p/basile",
    });
    const order = (m: ReturnType<typeof vi.fn>) => m.mock.invocationCallOrder[0]!;
    expect(order(mocks.getPublishState)).toBeLessThan(order(mocks.warmCitations));
    expect(order(mocks.warmCitations)).toBeLessThan(order(mocks.renderCvHtml));
  });

  it("does not read the publish state for the public surface", async () => {
    expect(await (await post("public")).json()).toEqual({ html: "<public>" });
    expect(mocks.getPublishState).not.toHaveBeenCalled();
  });

  it("asks to try again when too many citations are waiting", async () => {
    mocks.warmCitations.mockRejectedValue(new CitationsBusyError());
    const res = await post();
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(mocks.error).not.toHaveBeenCalled();
    expect(mocks.renderCvHtml).not.toHaveBeenCalled();
  });

  it("still answers 500 for any other failure", async () => {
    mocks.warmCitations.mockRejectedValue(new Error("boom"));
    expect((await post()).status).toBe(500);
    expect(mocks.error).toHaveBeenCalled();
  });
});
