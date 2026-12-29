import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("@/lib/env", () => ({ getEnv: () => ({ OPENALEX_MAILTO: "ci@example.org" }) }));
vi.mock("@/lib/db", () => ({ prisma: {} }));

import { enrichCvWithSupervision } from "@/lib/canonical/enrich";
import type { CanonicalCv } from "@/lib/canonical/schema";

/** When each host was asked, in ms from the start, for supervision theses with these DOIs. */
async function askedAt(dois: string[]): Promise<{ crossref: number[]; datacite: number[] }> {
  const start = Date.now();
  const at = { crossref: [] as number[], datacite: [] as number[] };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: URL | string) => {
      const host = new URL(String(url)).hostname;
      at[host === "api.crossref.org" ? "crossref" : "datacite"].push(Date.now() - start);
      return new Response("", { status: 404 });
    }),
  );
  const items = dois.map((thesisDoi, i) => ({ id: `s${i}`, included: true, meta: { thesisDoi } }));
  const cv = { sections: [{ type: "supervision", items }] } as unknown as CanonicalCv;
  const pending = enrichCvWithSupervision(cv, "ci@example.org");
  await vi.runAllTimersAsync();
  await pending;
  return at;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks Crossref about theses 8 times a second at most", async () => {
  const { crossref } = await askedAt(["10.5555/a", "10.5555/b", "10.5555/c", "10.5555/d"]);
  expect(crossref).toEqual([0, 125, 250, 375]);
});

it("does not hold back a thesis Crossref is not asked about", async () => {
  const { crossref, datacite } = await askedAt(["10.5281/zenodo.1", "10.5281/zenodo.2"]);
  expect(crossref).toEqual([]);
  expect(datacite).toEqual([0, 0]);
});
