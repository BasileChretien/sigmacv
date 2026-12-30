import type { CanonicalCv } from "@/lib/canonical/schema";
import { renderStrings } from "@/lib/i18n/render";
import { escapeHtml } from "./escape";
import { buildRenderedSections } from "./html";
import { resolveTheme } from "./templates";
import { commonCss, cvPageShell, formatSyncDate, sectionsHtml } from "./templates/shared";

/**
 * The document another website shows in an iframe (`/p/<slug>/embed`): the one
 * section `cv/embed.ts` kept, rendered by the ordinary section renderer (the
 * same citeproc output, ordering and identifier-matched self highlight as the
 * public page), and a footer saying whose CV it comes from.
 *
 * No header, photo, contact details or figures; no script; the document
 * template's accent and fonts, never an animated public style. Not a template
 * in the registry, so the editor's gallery never offers it and no export can
 * use it.
 */

export interface EmbedRenderOpts {
  /** Absolute URL of the CV's public page, linked from the footer. */
  pageUrl: string;
}

const EMBED_CSS = `
  .cv.cv-embed { max-width: none; margin: 0; padding: 12px 16px; }
  .cv-embed .cv-section:first-child > h2 { margin-top: 0; }
  .cv-embed-foot {
    margin-top: 1rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--cv-rule);
    font-size: 0.8em;
    color: var(--cv-muted);
  }
  .cv-embed-foot a { color: var(--cv-accent); }`;

/** "From <name>'s CV · SigmaCV · updated <date>", the first part linking to the full page. */
function embedFooterHtml(cv: CanonicalCv, pageUrl: string): string {
  const s = renderStrings(cv.display.locale);
  const name = cv.owner.displayName.trim();
  const source = name ? s.embedSource.replace("{name}", name) : s.cvFallbackTitle;
  const synced = formatSyncDate(cv.provenance.lastSyncedAt, cv.display.locale);
  const updated = synced ? ` · ${escapeHtml(s.embedUpdated.replace("{date}", synced))}` : "";
  return `<footer class="cv-embed-foot"><a href="${escapeHtml(pageUrl)}">${escapeHtml(
    source,
  )}</a> · SigmaCV${updated}</footer>`;
}

/** The complete, self-contained embed document for an already-narrowed CV. */
export function renderEmbedHtml(cv: CanonicalCv, opts: EmbedRenderOpts): string {
  const theme = resolveTheme(cv.display);
  const body = `<div class="cv cv-embed">${sectionsHtml(cv, buildRenderedSections(cv))}${embedFooterHtml(
    cv,
    opts.pageUrl,
  )}</div>`;
  return cvPageShell(cv, commonCss(theme) + EMBED_CSS, body);
}
