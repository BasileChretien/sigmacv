import { chromium } from "playwright";
import { cvSlug, renderCvHtml } from "./html";
import type { Renderer, RenderInput, RenderResult } from "./types";
import { warmCitations } from "./warmCitations";

// Cap concurrent Chromium instances so a burst of export requests can't OOM the
// VPS. Excess requests fail fast rather than piling up browser processes.
const PDF_CONCURRENCY_LIMIT = 3;
const PDF_TIMEOUT_MS = 30_000;
let activeRenders = 0;

/**
 * The printed page margin: ZERO on every side. Every margin a template wants comes
 * from its OWN box (the centred templates' `.cv` padding; the Sidebar's panel +
 * main-column padding), so the PDF renders the SAME box as the on-screen editor
 * preview with no page gutter to diverge — and full-bleed templates (the Sidebar's
 * coloured panel) reach the page edges exactly as they do on screen. MUST stay in
 * lockstep with the `@page { margin: 0 }` rule in the shared template CSS;
 * `tests/pdf-page-geometry` fails if they drift apart.
 */
export const PDF_PAGE_MARGIN = {
  top: "0",
  bottom: "0",
  left: "0",
  right: "0",
} as const;

/** Thrown when the concurrent-render slots are full; the route maps it to 503. */
export class PdfBusyError extends Error {
  constructor() {
    super("PDF renderer is busy — please try again in a moment.");
    this.name = "PdfBusyError";
  }
}

/**
 * PDF renderer. Composes the HTML renderer (no separate pipeline) and prints
 * the result with headless Chromium via Playwright.
 *
 * Hardening: the render page runs with JavaScript disabled and under a strict
 * CSP (from the template), so any markup that slips through citeproc cannot
 * execute in the headless browser. Concurrency is capped and every step is
 * time-bounded.
 *
 * Requires a Chromium install: `npx playwright install chromium` locally, or
 * the Playwright base image in the Docker runtime.
 */
export const pdfRenderer: Renderer = {
  format: "pdf",
  async render({ cv, opts }: RenderInput): Promise<RenderResult> {
    // Before taking a slot: a large CV can wait minutes for its citations, and must
    // not keep the others from printing meanwhile.
    await warmCitations(cv, "html");
    if (activeRenders >= PDF_CONCURRENCY_LIMIT) {
      throw new PdfBusyError();
    }
    activeRenders += 1;
    // The decrement MUST bracket everything after the increment — a throw from
    // renderCvHtml or chromium.launch (both before the browser exists) would
    // otherwise leak a slot and, after PDF_CONCURRENCY_LIMIT such errors,
    // permanently wedge PDF export.
    try {
      const html = renderCvHtml(cv, opts);
      const browser = await chromium.launch({
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      });
      try {
        // The CV is static HTML — no scripts needed, so disable JS entirely.
        const context = await browser.newContext({ javaScriptEnabled: false });
        const page = await context.newPage();
        await page.setContent(html, {
          waitUntil: "load",
          timeout: PDF_TIMEOUT_MS,
        });
        const pdf = await page.pdf({
          // Paper size follows the user's choice (a4 = ISO default, letter = US).
          // The shared CSS `@page { size }` matches this; the printed text column
          // is the same fixed-width `.cv` box either way, so only the paper (and
          // hence pagination) changes.
          format: cv.display.pageFormat === "letter" ? "Letter" : "A4",
          printBackground: true,
          // Vertical page margin only; the horizontal gutter is owned by the
          // template's `.cv` box so the printed text column is pixel-identical to
          // the editor preview. See PDF_PAGE_MARGIN — kept in lockstep with the
          // `@page { margin: … 0 }` rule in the shared CSS by a unit test.
          margin: PDF_PAGE_MARGIN,
          // Accessibility: emit a TAGGED PDF (structure tree from the HTML's
          // headings/lists/links + the document's `<html lang>`) plus a document
          // outline, so screen readers and "reflow" can navigate the CV. The
          // source HTML is already semantic (h1/h2, lang on <html>), so the tags
          // are meaningful rather than a flat blob.
          tagged: true,
          outline: true,
        });
        return {
          format: "pdf",
          mimeType: "application/pdf",
          filename: `${cvSlug(cv.owner.displayName)}-cv.pdf`,
          buffer: Buffer.from(pdf),
        };
      } finally {
        await browser.close();
      }
    } finally {
      activeRenders -= 1;
    }
  },
};
