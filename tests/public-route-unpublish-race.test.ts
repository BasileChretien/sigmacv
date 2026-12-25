import { beforeEach, expect, it, vi } from "vitest";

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
import { projectCvForPublic } from "@/lib/cv/publicProjection";

const SLUG = "basile-chretien-ab12";
const get = () =>
  GET(new Request(`https://sigmacv.test/p/${SLUG}`), { params: Promise.resolve({ slug: SLUG }) });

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
