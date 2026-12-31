import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getPublicCvForEmbed: vi.fn(), warmCitations: vi.fn() }));
vi.mock("@/lib/cv/publicEmbed", () => ({ getPublicCvForEmbed: mocks.getPublicCvForEmbed }));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/log", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/render/warmCitations", () => ({ warmCitations: mocks.warmCitations }));

import { GET } from "@/app/p/[slug]/embed/route";
import { buildCanonicalCv } from "@/lib/canonical/build";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { BibliographyTimeoutError } from "@/lib/citeproc/bibliographyWorker";
import { CitationsBusyError } from "@/lib/citeproc/warm";
import { embedVariantKey } from "@/lib/cv/embed";
import { getCachedEmbed } from "@/lib/cv/embedCache";
import {
  __resetPublicPageCache,
  invalidatePublicPage,
  isKnownMiss,
} from "@/lib/cv/publicPageCache";
import { projectCvForPublic } from "@/lib/cv/publicProjection";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

const SLUG = "basile-chretien-ab12";
const VARIANT = embedVariantKey({ sectionId: "publications", filters: {} });
const get = () =>
  GET(new Request(`https://sigmacv.test/p/${SLUG}/embed?section=publications`), {
    params: Promise.resolve({ slug: SLUG }),
  });
const cached = (now?: number) => getCachedEmbed(SLUG, VARIANT, now);

const allowed = {
  status: "ok",
  cv: projectCvForPublic(
    buildCanonicalCv({
      id: "cv_embed_race",
      resolved: {
        orcid: "0000-0002-7483-2489",
        authorIds: ["A5001069481", "A5136414971"],
        displayName: "Basile Chrétien",
      },
      works: worksFixture as unknown as OpenAlexWork[],
      now: "2026-06-02T00:00:00.000Z",
    }),
  ),
  indexable: true,
  embedOrigins: [],
};

afterEach(() => vi.useRealTimers());
beforeEach(() => {
  __resetPublicPageCache();
  mocks.warmCitations.mockReset();
  mocks.getPublicCvForEmbed.mockReset().mockResolvedValue(allowed);
});

describe("formatting the citations of an embed", () => {
  it("is asked of the worker, for the one section shown, and the embed is then kept", async () => {
    expect((await get()).status).toBe(200);
    expect(mocks.warmCitations).toHaveBeenCalledTimes(1);
    const [cv, format] = mocks.warmCitations.mock.calls[0] as [CanonicalCv, string];
    expect(cv.sections.filter((s) => s.visible).map((s) => s.id)).toEqual(["publications"]);
    expect(format).toBe("html");
    expect(cached()).not.toBeNull();
  });

  it.each([
    ["too many are waiting", new CitationsBusyError()],
    ["they take too long", new BibliographyTimeoutError(5)],
  ])("answers 503, still frameable, when %s", async (_why, failure) => {
    mocks.warmCitations.mockRejectedValue(failure);
    const res = await get();
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(await res.clone().text()).toContain("temporarily unavailable");
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self' https:");
    expect(cached()).toBeNull();
  });

  it("does not hide any other failure", async () => {
    mocks.warmCitations.mockRejectedValue(new Error("boom"));
    await expect(get()).rejects.toThrow("boom");
  });

  it("does not lengthen the minute an embed is kept, which runs from when the CV was read", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 1_000_000 });
    mocks.warmCitations.mockImplementation(async () => void vi.setSystemTime(1_050_000));
    await get();
    expect(cached(1_059_000)).not.toBeNull();
    expect(cached(1_061_000)).toBeNull();
  });
});

describe("turning embedding off while an embed is being prepared", () => {
  const turnOff = () => {
    mocks.getPublicCvForEmbed.mockResolvedValue({ status: "off" });
    invalidatePublicPage(SLUG);
  };

  it("does not keep an embed whose citations were being formatted", async () => {
    mocks.warmCitations.mockImplementation(async () => turnOff());
    await get();
    expect(cached()).toBeNull();
    expect((await get()).status).toBe(404);
  });

  it("does not keep one whose CV was being read", async () => {
    mocks.getPublicCvForEmbed.mockImplementationOnce(async () => {
      turnOff();
      return allowed;
    });
    await get();
    expect(cached()).toBeNull();
    expect((await get()).status).toBe(404);
  });

  it("answers a visitor who comes afterwards from the new setting, not from that render", async () => {
    let finish = () => {};
    mocks.warmCitations.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const before = get();
    await vi.waitFor(() => expect(mocks.warmCitations).toHaveBeenCalled());
    turnOff();
    expect((await get()).status).toBe(404);
    finish();
    await before;
    expect(cached()).toBeNull();
  });
});

it("does not remember a CV as missing when it was published during the lookup", async () => {
  mocks.getPublicCvForEmbed.mockImplementationOnce(async () => {
    invalidatePublicPage(SLUG);
    return { status: "missing" };
  });
  expect((await get()).status).toBe(404);
  expect(isKnownMiss(SLUG)).toBe(false);
  expect((await get()).status).toBe(200);
});
