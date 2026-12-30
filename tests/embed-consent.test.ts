import { describe, expect, it } from "vitest";
import {
  EmbedOriginError,
  MAX_EMBED_ORIGINS,
  frameAncestors,
  isEmbedOrigin,
  normalizeEmbedOrigin,
  normalizeEmbedOrigins,
  resolveEmbedding,
} from "@/lib/cv/embedConsent";

describe("normalizeEmbedOrigin", () => {
  it.each([
    ["example.org", "https://example.org"],
    ["https://www.example.org/", "https://www.example.org"],
    ["  HTTPS://Lab.Example.ORG  ", "https://lab.example.org"],
    ["https://*.unicaen.fr", "https://*.unicaen.fr"],
    ["*.unicaen.fr/", "https://*.unicaen.fr"],
    ["https://example.org:8443", "https://example.org:8443"],
    ["https://example.org:443", "https://example.org"],
    ["université.fr", "https://xn--universit-j4a.fr"],
    ["https://例え.jp", "https://xn--r8jz45g.jp"],
    ["my-lab.example.co.uk", "https://my-lab.example.co.uk"],
  ])("accepts %j as %j", (input, expected) => {
    expect(normalizeEmbedOrigin(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "http://example.org",
    "ftp://example.org",
    "javascript:alert(1)",
    "https://example.org/staff/ada",
    "https://example.org?x=1",
    "https://example.org#top",
    "https://user:pw@example.org",
    "https://example.org;script-src *",
    "https://example.org 'unsafe-inline'",
    "https://a.org,https://b.org",
    'https://example.org"',
    "*",
    "https://*",
    "https://*.",
    "https://ex*ample.org",
    "https://*.*.example.org",
    "localhost",
    "https://192.168.0.1",
    "https://[::1]",
    "https://example",
    "https://-bad.example.org",
    "https://bad-.example.org",
    "https://example.org.",
    "https://example.org:99999",
    "https://example.org\\evil",
    `https://${"a".repeat(64)}.org`,
    `https://${"a".repeat(300)}.org`,
  ])("refuses %j", (input) => {
    expect(normalizeEmbedOrigin(input)).toBeNull();
  });

  it("refuses a host longer than 253 characters even when every label is short", () => {
    const host = `${Array.from({ length: 52 }, () => "abcd").join(".")}.org`;
    expect(host.length).toBeGreaterThan(253);
    expect(host.length).toBeLessThanOrEqual(300);
    expect(normalizeEmbedOrigin(host)).toBeNull();
  });
});

describe("isEmbedOrigin", () => {
  it("accepts only what normalizeEmbedOrigin writes", () => {
    expect(isEmbedOrigin("https://example.org")).toBe(true);
    expect(isEmbedOrigin("https://*.example.org")).toBe(true);
    expect(isEmbedOrigin("https://example.org:8443")).toBe(true);
    expect(isEmbedOrigin("https://Example.org")).toBe(false);
    expect(isEmbedOrigin("https://example.org:443")).toBe(false);
    expect(isEmbedOrigin("example.org")).toBe(false);
    expect(isEmbedOrigin("https://example.org; frame-ancestors *")).toBe(false);
    expect(isEmbedOrigin("*")).toBe(false);
  });
});

describe("normalizeEmbedOrigins", () => {
  it("normalises and collapses duplicates, keeping the owner's order", () => {
    expect(
      normalizeEmbedOrigins(["www.unicaen.fr", "https://www.unicaen.fr/", "*.nagoya-u.ac.jp"]),
    ).toEqual(["https://www.unicaen.fr", "https://*.nagoya-u.ac.jp"]);
    expect(normalizeEmbedOrigins([])).toEqual([]);
  });

  it("names every entry that is not a site", () => {
    let caught: unknown;
    try {
      normalizeEmbedOrigins(["example.org", "http://plain.org", "https://x.org/path"]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(EmbedOriginError);
    expect((caught as EmbedOriginError).invalidOrigins).toEqual([
      "http://plain.org",
      "https://x.org/path",
    ]);
  });

  it("truncates a long invalid entry in the error", () => {
    const long = `http://${"a".repeat(400)}.org`;
    try {
      normalizeEmbedOrigins([long]);
      expect.unreachable();
    } catch (err) {
      expect((err as EmbedOriginError).invalidOrigins[0]).toHaveLength(300);
    }
  });

  it("refuses more than the maximum number of distinct sites", () => {
    const many = Array.from({ length: MAX_EMBED_ORIGINS + 1 }, (_, i) => `site${i}.example.org`);
    expect(() => normalizeEmbedOrigins(many)).toThrow(EmbedOriginError);
    expect(normalizeEmbedOrigins(many.slice(0, MAX_EMBED_ORIGINS))).toHaveLength(MAX_EMBED_ORIGINS);
  });
});

describe("resolveEmbedding", () => {
  const off = { allowEmbedding: false, embedOrigins: [] as string[] };
  const narrow = { allowEmbedding: true, embedOrigins: ["https://www.unicaen.fr"] };

  it("is off unless asked, and asking turns it on while published", () => {
    expect(resolveEmbedding(true, off)).toEqual(off);
    expect(resolveEmbedding(true, off, { allow: true })).toEqual({
      allowEmbedding: true,
      embedOrigins: [],
    });
  });

  it("never stands while unpublished, whatever is asked or stored", () => {
    expect(resolveEmbedding(false, off, { allow: true }).allowEmbedding).toBe(false);
    expect(resolveEmbedding(false, narrow).allowEmbedding).toBe(false);
  });

  it("keeps each stored field the request leaves out", () => {
    expect(resolveEmbedding(true, narrow)).toEqual(narrow);
    expect(resolveEmbedding(true, narrow, { origins: ["lab.example.org"] })).toEqual({
      allowEmbedding: true,
      embedOrigins: ["https://lab.example.org"],
    });
    expect(resolveEmbedding(true, narrow, { allow: false })).toEqual({
      allowEmbedding: false,
      embedOrigins: ["https://www.unicaen.fr"],
    });
  });

  it("keeps the site list when the switch goes off, so turning it on again never widens it", () => {
    const switchedOff = resolveEmbedding(true, narrow, { allow: false });
    expect(resolveEmbedding(true, switchedOff, { allow: true })).toEqual(narrow);
    const unpublished = resolveEmbedding(false, narrow);
    expect(resolveEmbedding(true, unpublished, { allow: true })).toEqual(narrow);
  });

  it("an explicit empty list means any site", () => {
    expect(resolveEmbedding(true, narrow, { origins: [] }).embedOrigins).toEqual([]);
  });

  it("throws on an invalid site before deciding anything", () => {
    expect(() => resolveEmbedding(true, off, { allow: true, origins: ["http://x.org"] })).toThrow(
      EmbedOriginError,
    );
  });

  it("returns a copy, never the stored array", () => {
    const out = resolveEmbedding(true, narrow);
    expect(out.embedOrigins).not.toBe(narrow.embedOrigins);
  });
});

describe("frameAncestors", () => {
  it("allows every https site when the owner listed none, and the site itself always", () => {
    expect(frameAncestors([])).toBe("'self' https:");
  });

  it("allows only the listed sites otherwise", () => {
    expect(frameAncestors(["https://www.unicaen.fr", "https://*.nagoya-u.ac.jp"])).toBe(
      "'self' https://www.unicaen.fr https://*.nagoya-u.ac.jp",
    );
  });

  it("drops a stored entry that is no longer valid, and never widens to any site", () => {
    expect(frameAncestors(["https://ok.org", "https://bad.org; script-src *"])).toBe(
      "'self' https://ok.org",
    );
    expect(frameAncestors(["*", "http://x.org"])).toBe("'self'");
  });
});
