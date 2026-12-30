import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { listAvailableStyles } from "@/lib/citeproc/assets";
import { __resetPublicPageCache, invalidatePublicPage } from "@/lib/cv/publicPageCache";
import { projectCvForPublic } from "@/lib/cv/publicProjection";
import { absoluteUrl } from "@/lib/siteUrl";
import type { ResolvedAuthor } from "@/lib/openalex/resolveAuthor";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

Object.assign(process.env, {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "x".repeat(20),
  ORCID_CLIENT_ID: "APP-1",
  ORCID_CLIENT_SECRET: "secret",
  OPENALEX_MAILTO: "ci@example.org",
  AUTH_URL: "https://sigmacv.test",
});

const mocks = vi.hoisted(() => ({
  getPublicCvForEmbed: vi.fn(),
  enforceRateLimit: vi.fn(),
}));

vi.mock("@/lib/cv/publicEmbed", () => ({ getPublicCvForEmbed: mocks.getPublicCvForEmbed }));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: mocks.enforceRateLimit }));
vi.mock("@/lib/log", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { GET } from "@/app/p/[slug]/embed/route";

const resolved: ResolvedAuthor = {
  orcid: "0000-0002-7483-2489",
  authorIds: ["A5001069481", "A5136414971"],
  displayName: "Basile Chrétien",
};
const hasApa = listAvailableStyles().includes("apa");
const SLUG = "basile-chretien-ab12";

function publicCv(): CanonicalCv {
  return projectCvForPublic(
    buildCanonicalCv({
      id: "cv_er",
      resolved,
      works: worksFixture as unknown as OpenAlexWork[],
      now: "2026-06-02T00:00:00.000Z",
    }),
  );
}

function serve(embedOrigins: string[] = ["https://www.unicaen.fr"], indexable = true) {
  mocks.getPublicCvForEmbed.mockResolvedValue({
    status: "ok",
    cv: publicCv(),
    indexable,
    embedOrigins,
  });
}

async function get(query = "?section=publications", slug = SLUG, headers?: HeadersInit) {
  const res = await GET(new Request(`https://sigmacv.test/p/${slug}/embed${query}`, { headers }), {
    params: Promise.resolve({ slug }),
  });
  return { res, html: await res.text() };
}

const frameAncestors = (res: Response) =>
  res.headers.get("Content-Security-Policy")?.match(/frame-ancestors ([^;]*)/)?.[1];

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.enforceRateLimit.mockResolvedValue({ ok: true });
  __resetPublicPageCache();
});

describe.skipIf(!hasApa)("/p/[slug]/embed, allowed (needs vendored CSL assets)", () => {
  it("serves the section, frameable only by the owner's sites and SigmaCV itself", async () => {
    serve();
    const { res, html } = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(frameAncestors(res)).toBe("'self' https://www.unicaen.fr");
    expect(res.headers.get("X-Frame-Options")).toBeNull();
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(res.headers.get("Content-Security-Policy")).toContain("form-action 'none'");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    expect(res.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(html).toContain('class="cv cv-embed"');
    expect(html).toContain(`href="${absoluteUrl(`/p/${SLUG}`)}"`);
  });

  it("lets any https site frame it only when the owner chose that, and none while the list is empty", async () => {
    serve(["*"]);
    expect(frameAncestors((await get()).res)).toBe("'self' https:");
    __resetPublicPageCache();
    serve([]);
    expect(frameAncestors((await get()).res)).toBe("'self'");
  });

  it("stays out of search results on its own, and inside the host page only with the owner's indexing consent", async () => {
    serve(["https://www.unicaen.fr"], true);
    expect((await get()).res.headers.get("X-Robots-Tag")).toBe("noindex, indexifembedded");
    __resetPublicPageCache();
    serve(["https://www.unicaen.fr"], false);
    expect((await get()).res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  });

  it("serves a repeat from the cache, and reads again after a publish-state change", async () => {
    serve();
    const first = await get();
    const second = await get("?section=publications", SLUG, { referer: "https://www.unicaen.fr/" });
    expect(second.html).toBe(first.html);
    expect(mocks.getPublicCvForEmbed).toHaveBeenCalledTimes(1);
    await get("?section=publications&limit=1");
    expect(mocks.getPublicCvForEmbed).toHaveBeenCalledTimes(2);
    invalidatePublicPage(SLUG);
    await get();
    expect(mocks.getPublicCvForEmbed).toHaveBeenCalledTimes(3);
  });

  it("uses buckets of its own, never the public page's", async () => {
    serve();
    await get();
    const keys = mocks.enforceRateLimit.mock.calls.map((c) => c[0] as string);
    expect(keys).toContain("embed:global");
    expect(keys.some((k) => k.startsWith("embed:") && k !== "embed:global")).toBe(true);
    expect(keys.some((k) => k.startsWith("pubpage:"))).toBe(false);
  });

  it("has nothing to show for a section that is not on the public page", async () => {
    serve();
    const { res, html } = await get("?section=nope");
    expect(res.status).toBe(404);
    expect(html).toContain("This content is not available.");
  });
});

describe("/p/[slug]/embed, nothing to serve", () => {
  const expectNotice = (res: Response, html: string, status = 404) => {
    expect(res.status).toBe(status);
    expect(frameAncestors(res)).toBe("'self' https:");
    expect(res.headers.get("X-Frame-Options")).toBeNull();
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(html).not.toContain(SLUG);
  };

  it("answers a malformed slug or request without a database read", async () => {
    for (const [query, slug] of [
      ["?section=publications", "Bad_Slug"],
      ["", SLUG],
      ["?section=%3Cscript%3E", SLUG],
    ] as const) {
      const { res, html } = await get(query, slug);
      expectNotice(res, html);
    }
    expect(mocks.getPublicCvForEmbed).not.toHaveBeenCalled();
  });

  it("negative-caches an unknown or unpublished slug, like the page", async () => {
    mocks.getPublicCvForEmbed.mockResolvedValue({ status: "missing" });
    const { res, html } = await get();
    expectNotice(res, html);
    await get();
    expect(mocks.getPublicCvForEmbed).toHaveBeenCalledTimes(1);
  });

  it("never negative-caches a published CV whose owner has not allowed embedding", async () => {
    mocks.getPublicCvForEmbed.mockResolvedValue({ status: "off" });
    const { res, html } = await get();
    expectNotice(res, html);
    await get();
    expect(mocks.getPublicCvForEmbed).toHaveBeenCalledTimes(2);
  });

  it("answers 429 with Retry-After when its limit is hit, still frameable", async () => {
    mocks.enforceRateLimit.mockResolvedValue({ ok: false, retryAfterSec: 42 });
    const { res, html } = await get();
    expectNotice(res, html, 429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(html).toContain("Too many requests");
    expect(mocks.getPublicCvForEmbed).not.toHaveBeenCalled();
  });

  it("answers 429 when the global ceiling is hit after the per-IP one passed", async () => {
    mocks.enforceRateLimit
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, retryAfterSec: 7 });
    const { res } = await get();
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("7");
  });
});
