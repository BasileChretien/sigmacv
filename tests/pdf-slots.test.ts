import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ warmCitations: vi.fn(), launch: vi.fn() }));
vi.mock("@/lib/render/warmCitations", () => ({ warmCitations: mocks.warmCitations }));
vi.mock("playwright", () => ({ chromium: { launch: mocks.launch } }));

import { buildCanonicalCv } from "@/lib/canonical/build";
import { pdfRenderer } from "@/lib/render/pdf";

const cv = buildCanonicalCv({
  id: "cv_pdf",
  resolved: { orcid: "0000-0002-7483-2489", authorIds: [], displayName: "Basile Chrétien" },
  works: [],
  now: "2026-06-02T00:00:00.000Z",
});
const page = { setContent: vi.fn(), pdf: vi.fn(async () => Buffer.from("%PDF")) };
const browser = { newContext: async () => ({ newPage: async () => page }), close: vi.fn() };

beforeEach(() => {
  mocks.warmCitations.mockReset().mockResolvedValue(undefined);
  mocks.launch.mockReset().mockResolvedValue(browser);
});

it("does not hold a PDF slot while a CV waits for its citations", async () => {
  let release = () => {};
  const waiting = new Promise<void>((r) => (release = r));
  mocks.warmCitations.mockReturnValue(waiting);
  const large = [1, 2, 3].map(() => pdfRenderer.render({ cv }));
  mocks.warmCitations.mockResolvedValue(undefined);
  await expect(pdfRenderer.render({ cv })).resolves.toMatchObject({ format: "pdf" });
  release();
  await expect(Promise.all(large)).resolves.toHaveLength(3);
});

it("still runs at most three browsers at a time, and frees a slot after a failure", async () => {
  let fail = () => {};
  mocks.launch.mockReturnValue(new Promise((_, reject) => (fail = () => reject(new Error("no")))));
  const running = [1, 2, 3].map(() => pdfRenderer.render({ cv }));
  await expect(pdfRenderer.render({ cv })).rejects.toMatchObject({ name: "PdfBusyError" });
  fail();
  await Promise.allSettled(running);
  mocks.launch.mockResolvedValue(browser);
  await expect(pdfRenderer.render({ cv })).resolves.toMatchObject({ format: "pdf" });
});
