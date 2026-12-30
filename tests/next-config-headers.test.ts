import { buildCustomRoute } from "next/dist/lib/build-custom-route";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

/**
 * The site-wide headers in next.config.ts, matched the way a Next build matches
 * them (the regex `buildCustomRoute` writes into the routes manifest). Every
 * response is `X-Frame-Options: DENY` except the embed route, which other sites
 * may frame and which sends its own `frame-ancestors` list.
 */
async function headerKeysFor(path: string): Promise<string[]> {
  const rules = (await nextConfig.headers?.()) ?? [];
  return rules
    .filter((rule) => new RegExp(buildCustomRoute("header", rule).regex).test(path))
    .flatMap((rule) => rule.headers.map((h) => h.key));
}

describe("next.config.ts headers", () => {
  it("leaves X-Frame-Options off the embed route only, and keeps the other baseline headers there", async () => {
    const keys = await headerKeysFor("/p/basile-chretien-ab12/embed");
    expect(keys).not.toContain("X-Frame-Options");
    expect(keys).toContain("X-Content-Type-Options");
    expect(keys).toContain("Permissions-Policy");
  });

  it.each([
    "/",
    "/cv",
    "/about",
    "/fr-FR/privacy",
    "/api/cv/publish",
    "/p/basile-chretien-ab12",
    "/p/basile-chretien-ab12.json",
    "/p/basile-chretien-ab12/feed.xml",
    "/p/basile-chretien-ab12/embedded",
    "/p/basile-chretien-ab12/embed/more",
    "/p/a/b/embed",
    "/i/compare",
  ])("denies framing of %s", async (path) => {
    expect(await headerKeysFor(path)).toContain("X-Frame-Options");
  });
});
