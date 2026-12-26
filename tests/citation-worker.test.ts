import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/log", () => ({ logger: log }));
// Counts what the MAIN thread formats. The worker loads its own copy from disk.
vi.mock("@/lib/citeproc/worker/format.mjs", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/citeproc/worker/format.mjs")>();
  return { ...real, formatBibliography: vi.fn(real.formatBibliography) };
});

import { CanonicalCvSchema, type CanonicalCv } from "@/lib/canonical/schema";
import { getStyleXml, listAvailableStyles } from "@/lib/citeproc/assets";
import {
  __stopBibliographyWorker,
  BibliographyTimeoutError,
  formatOnWorker,
} from "@/lib/citeproc/bibliographyWorker";
import { renderBibliography } from "@/lib/citeproc/engine";
import { formatBibliography } from "@/lib/citeproc/worker/format.mjs";
import { getRenderer } from "@/lib/render";
import { renderCvHtml } from "@/lib/render/html";
import { renderPublicCvHtml } from "@/lib/render/publicStyles";
import { warmCitations } from "@/lib/render/warmCitations";
import type { RenderFormat } from "@/lib/render/types";
import type { CslItem } from "@/types/csl";

const hasStyles = listAvailableStyles().includes("apa");
const onMainThread = vi.mocked(formatBibliography);
const fixture = (name: string) => join(process.cwd(), "tests/fixtures/citation-worker", name);

let run = 0;
/** Works no other test has rendered, so nothing is in the cache beforehand. */
function csl(n: number): CslItem[] {
  run++;
  return Array.from({ length: n }, (_, i) => ({
    id: `W${run}-${i}`,
    type: i % 7 === 0 ? "book" : "article-journal",
    title: `Étude <i>in vitro</i> n° ${run}-${i} & suite`,
    author: Array.from({ length: (i % 12) + 1 }, (_, a) => ({
      family: a === i % 5 ? "Chrétien" : `Auteur${(i * 31 + a) % 50}`,
      given: `Jean-${a}`,
    })),
    issued: { "date-parts": [[1990 + (i % 30), (i % 12) + 1]] },
    "container-title": "Revue fictive",
    volume: String(i),
    page: `${i}-${i + 9}`,
    DOI: `10.0000/${run}.${i}`,
  })) as CslItem[];
}

/** A CV with two citation lists, and a contributions section citing them. */
function cvOf(
  n: number,
  display: Record<string, unknown> = {},
  { preprints = 5, owner = {} }: { preprints?: number; owner?: Record<string, unknown> } = {},
): CanonicalCv {
  const items = csl(n).map((c, order) => ({
    id: c.id,
    source: "openalex",
    sourceId: c.id,
    included: true,
    notMine: false,
    order,
    authoredBySelf: true,
    selfNameVariants: ["Chrétien"],
    csl: c,
    // Where `csl` puts the owner among the authors.
    meta: { year: 2020, authorPosition: (order % 5) + 1 },
  }));
  const section = (id: string, type: string, list: unknown[], extra = {}) => ({
    id,
    type,
    title: id,
    visible: true,
    order: 0,
    items: list,
    ...extra,
  });
  return CanonicalCvSchema.parse({
    id: "cv_worker",
    schemaVersion: 2,
    owner: {
      displayName: "Basile Chrétien",
      orcid: "0000-0002-7483-2489",
      openAlexAuthorIds: [],
      ...owner,
    },
    display: { cslStyle: "apa", locale: "en-US", ...display },
    sections: [
      section("publications", "publications", items.slice(0, n - preprints)),
      section("preprints", "preprints", items.slice(n - preprints)),
      section("contrib", "narrative-knowledge", [], {
        contributions: [
          { id: "c1", itemId: items[1]!.id },
          { id: "c2", itemId: items[n - 1]!.id },
          { id: "c3", itemId: items[1]!.id, title: "The same work again" },
        ],
      }),
    ],
    provenance: { generatedAt: "2026-01-01T00:00:00.000Z", sources: [] },
  });
}

beforeEach(() => {
  onMainThread.mockClear();
  for (const f of Object.values(log)) f.mockClear();
});
afterEach(() => __stopBibliographyWorker());

describe.skipIf(!hasStyles)("citations formatted on the worker thread", () => {
  it.each(["html", "text"] as const)(
    "are identical to the main thread's, in every bundled style (%s)",
    async (outputFormat) => {
      const items = csl(14);
      for (const style of listAvailableStyles()) {
        for (const locale of style === "apa" ? ["en-US", "fr-FR", "ja-JP", "xx"] : ["en-US"]) {
          const job = { items, styleXml: getStyleXml(style), locale, outputFormat };
          const off = await formatOnWorker(job);
          expect(off, `${style} ${locale}`).toEqual(
            renderBibliography(items, style, locale, outputFormat),
          );
          expect(off).toHaveLength(items.length);
        }
      }
    },
  );

  it.each<[string, Record<string, unknown>, Record<string, unknown>?]>([
    ["the default display", {}],
    [
      "a numbered style, in French, with a cap",
      {
        cslStyle: "vancouver",
        locale: "fr-FR",
        publicationsLimit: 35,
      },
    ],
    ["an unknown style", { cslStyle: "no-such-style" }],
    ["the owner's preferred name", {}, { publicationName: { family: "Chrétien-Test" } }],
  ])("leave the render nothing to format: %s", async (_, display, owner) => {
    const cv = cvOf(45, display, { owner });
    for (const [format, render] of [
      ["html", () => renderCvHtml(cv)],
      ["html", () => renderPublicCvHtml(cv)],
    ] as const) {
      await warmCitations(cv, format);
      const html = render();
      expect(onMainThread).not.toHaveBeenCalled();
      expect(html).toContain("Revue fictive");
      if (owner) expect(html).toContain("Chrétien-Test");
    }
  });

  it("leave every document export nothing to format", async () => {
    for (const format of [
      "html",
      "markdown",
      "latex",
      "docx",
      "biosketch",
      "ro-crate",
      "erc",
      "msca",
      "nsf",
      "jsps",
    ] satisfies RenderFormat[]) {
      const renderer = await getRenderer(format);
      // A funder draft caps the publications at five or ten, so only the preprints
      // make its bibliographies large enough for the thread.
      await renderer.render({ cv: cvOf(80, {}, { preprints: 40 }) });
      const works = onMainThread.mock.calls.map(([, job]) => job.items.length);
      // A funder draft also prints the narrative's own few references, outside the preset.
      expect(
        works.every((n) => n < 30),
        `${format}: ${works}`,
      ).toBe(true);
    }
  });

  it("carry a custom style with them", async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0" default-locale="en-US">
  <info><title>Worker style</title><id>http://www.zotero.org/styles/worker-style</id></info>
  <citation><layout><text variable="title"/></layout></citation>
  <bibliography><layout><text value="WORKERSTYLE "/><text variable="title"/></layout></bibliography>
</style>`;
    const cv = cvOf(45, {
      cslStyle: "worker-style",
      customStyle: { id: "worker-style", title: "Worker style", xml },
    });
    await warmCitations(cv, "html");
    expect(renderCvHtml(cv)).toContain("WORKERSTYLE");
    expect(onMainThread).not.toHaveBeenCalled();
  });

  it("does not use the thread for a small CV", async () => {
    const cv = cvOf(12);
    await warmCitations(cv, "html");
    renderCvHtml(cv);
    expect(onMainThread).toHaveBeenCalled();
  });

  it("reports citeproc's own error, and carries on with the next job", async () => {
    const items = csl(2);
    const job = { items, locale: "en-US", outputFormat: "html" as const };
    await expect(formatOnWorker({ ...job, styleXml: "<nonsense" })).rejects.toThrow();
    await expect(formatOnWorker({ ...job, styleXml: getStyleXml("apa") })).resolves.toHaveLength(2);
  });

  it("refuses a job that cannot be sent to the thread, without blocking the queue", async () => {
    const good = { items: csl(2), styleXml: getStyleXml("apa"), locale: "en-US" };
    const bad = [{ id: "x", fn: () => 0 }] as unknown as CslItem[];
    await expect(formatOnWorker({ ...good, items: bad, outputFormat: "html" })).rejects.toThrow();
    await expect(formatOnWorker({ ...good, outputFormat: "html" })).resolves.toHaveLength(2);
  });
});

describe("a citation worker that fails", () => {
  const job = { items: [], styleXml: "", locale: "en-US", outputFormat: "html" as const };

  it.each([
    ["crashes", "crash.mjs", /worker crashed/],
    ["stops", "exit.mjs", /stopped/],
    ["is missing from the server", "missing.mjs", /missing\.mjs/],
  ])("rejects every waiting job when it %s", async (_, file, message) => {
    const jobs = [1, 2].map(() => formatOnWorker(job, { path: fixture(file) }));
    for (const r of await Promise.allSettled(jobs)) {
      expect(r).toMatchObject({
        status: "rejected",
        reason: { message: expect.stringMatching(message) },
      });
    }
  });

  it("times out the running job only, and hands the queued ones to a new thread", async () => {
    const opts = { path: fixture("stuck.mjs"), timeoutMs: 1500 };
    const [running, ...queued] = await Promise.allSettled(
      ["stuck", "a", "b"].map((locale) => formatOnWorker({ ...job, locale }, opts)),
    );
    expect(running).toMatchObject({ reason: expect.any(BibliographyTimeoutError) });
    expect(queued).toEqual(
      ["a", "b"].map((content) => ({ status: "fulfilled", value: [{ id: "ok", content }] })),
    );
  });

  // The queued job may be a variant of the document that just ran out of time, so it
  // must never be sent back to the main thread: it gets a clock of its own.
  it("gives a queued job that is stuck too its own timeout", async () => {
    const opts = { path: fixture("silent.mjs"), timeoutMs: 50 };
    for (const r of await Promise.allSettled([1, 2, 3].map(() => formatOnWorker(job, opts)))) {
      expect(r).toMatchObject({ reason: expect.any(BibliographyTimeoutError) });
    }
    if (hasStyles) {
      const next = { ...job, items: csl(1), styleXml: getStyleXml("apa") };
      await expect(formatOnWorker(next)).resolves.toHaveLength(1);
    }
  });
});

describe("the server image", () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  // A missing thread file would not fail anything visible: every render would just
  // fall back to the main thread.
  it("ships the worker thread's files next to the CSL assets", () => {
    expect(read("Dockerfile")).toMatch(
      /^COPY --from=builder \/app\/src\/lib\/citeproc\/worker \.\/src\/lib\/citeproc\/worker$/m,
    );
    expect(read("next.config.ts")).toContain("./src/lib/citeproc/worker/**/*");
  });
});
