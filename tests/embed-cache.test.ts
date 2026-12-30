import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEmbedsFor,
  dedupeEmbedRender,
  getCachedEmbed,
  setCachedEmbed,
  type EmbedEntry,
} from "@/lib/cv/embedCache";
import { __resetPublicPageCache, invalidatePublicPage } from "@/lib/cv/publicPageCache";

const entry = (html = "<p>x</p>"): EmbedEntry => ({
  html,
  indexable: false,
  frameAncestors: "'self' https:",
});

beforeEach(() => __resetPublicPageCache());

describe("embed cache", () => {
  it("returns a cached variant until its TTL, then forgets it", () => {
    setCachedEmbed("ada-x7", "publications?", entry(), 1_000);
    expect(getCachedEmbed("ada-x7", "publications?", 30_000)).toEqual(entry());
    expect(getCachedEmbed("ada-x7", "publications?since=2020", 30_000)).toBeNull();
    expect(getCachedEmbed("ada-x7", "publications?", 61_000)).toBeNull();
    // Expired entries are dropped, not just hidden.
    expect(getCachedEmbed("ada-x7", "publications?", 1_000)).toBeNull();
  });

  it("drops every variant of one CV, and only that CV, on a publish-state change", () => {
    setCachedEmbed("ada-x7", "publications?", entry());
    setCachedEmbed("ada-x7", "narrative-knowledge?", entry());
    setCachedEmbed("ada-x70", "publications?", entry());
    invalidatePublicPage("ada-x7");
    expect(getCachedEmbed("ada-x7", "publications?")).toBeNull();
    expect(getCachedEmbed("ada-x7", "narrative-knowledge?")).toBeNull();
    expect(getCachedEmbed("ada-x70", "publications?")).not.toBeNull();
    clearEmbedsFor("ada-x70");
    expect(getCachedEmbed("ada-x70", "publications?")).toBeNull();
  });

  it("evicts the oldest entries past its entry budget", () => {
    for (let i = 0; i <= 2000; i++) setCachedEmbed(`cv-${i}`, "publications?", entry());
    expect(getCachedEmbed("cv-0", "publications?")).toBeNull();
    expect(getCachedEmbed("cv-1", "publications?")).not.toBeNull();
    expect(getCachedEmbed("cv-2000", "publications?")).not.toBeNull();
  });

  it("evicts the oldest entries past its byte budget", () => {
    const big = "x".repeat(40_000_000);
    setCachedEmbed("cv-a", "publications?", entry(big));
    setCachedEmbed("cv-b", "publications?", entry(big));
    expect(getCachedEmbed("cv-a", "publications?")).toBeNull();
    expect(getCachedEmbed("cv-b", "publications?")?.html).toHaveLength(40_000_000);
  });

  it("renders a variant once for concurrent misses, and again after it settles", async () => {
    const render = vi.fn(async () => entry());
    const [a, b] = await Promise.all([
      dedupeEmbedRender("ada-x7", "publications?", render),
      dedupeEmbedRender("ada-x7", "publications?", render),
    ]);
    expect(a).toBe(b);
    expect(render).toHaveBeenCalledTimes(1);
    await dedupeEmbedRender("ada-x7", "publications?", render);
    expect(render).toHaveBeenCalledTimes(2);
  });

  it("clears a failed render so the next request tries again", async () => {
    await expect(
      dedupeEmbedRender("ada-x7", "publications?", async () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    await expect(
      dedupeEmbedRender("ada-x7", "publications?", async () => entry()),
    ).resolves.toEqual(entry());
  });
});
