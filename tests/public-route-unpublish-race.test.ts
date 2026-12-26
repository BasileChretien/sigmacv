import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPublicCvForPage: vi.fn(), warmCitations: vi.fn() }));
vi.mock("@/lib/cv/sync", () => ({ getPublicCvForPage: mocks.getPublicCvForPage }));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/log", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/render/warmCitations", () => ({ warmCitations: mocks.warmCitations }));

import { GET } from "@/app/p/[slug]/route";
import { buildCanonicalCv } from "@/lib/canonical/build";
import {
  __resetPublicPageCache,
  getCachedPublicPage,
  invalidatePublicPage,
} from "@/lib/cv/publicPageCache";
import { CitationsBusyError } from "@/lib/citeproc/warm";
import { projectCvForPublic } from "@/lib/cv/publicProjection";

const SLUG = "basile-chretien-ab12";
const get = () =>
  GET(new Request(`https://sigmacv.test/p/${SLUG}`), { params: Promise.resolve({ slug: SLUG }) });

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  __resetPublicPageCache();
  mocks.warmCitations.mockReset();
  const cv = buildCanonicalCv({
    id: "cv_race",
    resolved: { orcid: "0000-0002-7483-2489", authorIds: [], displayName: "Basile Chrétien" },
    works: [],
    now: "2026-06-02T00:00:00.000Z",
  });
  mocks.getPublicCvForPage.mockResolvedValue({
    cv: projectCvForPublic(cv),
    indexable: true,
    coauthorCvs: [],
    recentlyAdded: [],
  });
});

it("keeps a page it has just rendered", async () => {
  expect((await get()).status).toBe(200);
  expect(getCachedPublicPage(SLUG)).not.toBeNull();
});

it("does not keep a page that was unpublished while its citations were being formatted", async () => {
  mocks.warmCitations.mockImplementation(async () => invalidatePublicPage(SLUG));
  await get();
  expect(getCachedPublicPage(SLUG)).toBeNull();
});

// An edit does not invalidate the page; it shows within a minute. So the minute runs
// from when the CV was read, not from when its citations were done.
it("keeps a page for a minute from when its CV was read, however long the render waited", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
  mocks.warmCitations.mockImplementation(async () => void vi.setSystemTime(1_050_000));
  await get();
  expect(getCachedPublicPage(SLUG, 1_059_000)).not.toBeNull();
  expect(getCachedPublicPage(SLUG, 1_061_000)).toBeNull();
});

it.each(["", "?type=article"])("asks to try again when the server is busy (%s)", async (query) => {
  mocks.warmCitations.mockRejectedValue(new CitationsBusyError());
  const res = await GET(new Request(`https://sigmacv.test/p/${SLUG}${query}`), {
    params: Promise.resolve({ slug: SLUG }),
  });
  expect(res.status).toBe(503);
  expect(res.headers.get("Retry-After")).toBe("30");
  expect(res.headers.get("Cache-Control")).toContain("no-store");
  expect(getCachedPublicPage(SLUG)).toBeNull();
});

it("does not hide any other failure", async () => {
  mocks.warmCitations.mockRejectedValue(new Error("boom"));
  await expect(get()).rejects.toThrow("boom");
});
