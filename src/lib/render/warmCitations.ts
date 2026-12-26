import type { CanonicalCv } from "@/lib/canonical/schema";
import { warmBibliographies } from "@/lib/citeproc/warm";
import type { CiteprocOutputFormat } from "@/lib/citeproc/engine";
import { bibliographyRequests } from "./prepare";

/**
 * Format a CV's citations on the worker thread, ahead of the (synchronous) render,
 * which then finds them in the bibliography cache. Await it right before rendering
 * the SAME cv in the same output format: "html" for HTML, PDF and the public page,
 * "text" for DOCX, LaTeX and Markdown.
 *
 * Skipping it is never wrong, only slower for everyone else: the render formats
 * whatever it does not find, on the main thread.
 */
export async function warmCitations(
  cv: CanonicalCv,
  outputFormat: CiteprocOutputFormat,
): Promise<void> {
  await warmBibliographies(bibliographyRequests(cv, outputFormat));
}
