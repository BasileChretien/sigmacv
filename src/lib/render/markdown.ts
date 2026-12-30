import { isProseSectionType, type CanonicalCv } from "@/lib/canonical/schema";
import { renderStrings } from "@/lib/i18n/render";
import { wrapSelf } from "./emphasize";
import { contributionsMarkdown } from "./contributionsText";
import { escapeMarkdown, escapeMarkdownEntry } from "./escape";
import { textHeader } from "./headerText";
import { evidenceMarkdown, listedItemIds, proseEvidence } from "./evidenceRefs";
import { cvSlug } from "./html";
import { isSummaryBlockHidden, metricsLineText } from "./metrics";
import { prepareSections } from "./prepare";
import { itemAnchorId } from "./templates/shared";
import { researchAreasLine } from "./textMarks";
import type { Renderer, RenderInput, RenderOpts, RenderResult } from "./types";
import { warmCitations } from "./warmCitations";

function yamlString(s: string): string {
  // Double-quoted YAML scalar. Collapse newlines / control chars to a space so a
  // multi-line value (e.g. a displayName containing "\n\n## Forged") can't break
  // out of the single-line frontmatter block, then escape backslash and the
  // quote so the scalar itself stays well-formed.
  let oneLine = "";
  for (const ch of s) {
    const code = ch.charCodeAt(0);
    oneLine += code < 0x20 || code === 0x7f ? " " : ch;
  }
  return `"${oneLine.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Markdown with YAML frontmatter (Hugo-compatible). Self name is bolded with
 * `**…**` on the user's own works. Prose sections render in the section flow as
 * `## <heading>` + their escaped body (heading + body are USER FREE-TEXT, so both
 * run through `escapeMarkdown` — a body of "# Not a heading" or stray `*`/`[`
 * can't change the document's block structure). An evidence reference (`[[id]]`)
 * in a body becomes `[label](#item-…)`, and the referenced entry carries a
 * matching `<a id="item-…"></a>` anchor so the link resolves in a rendered page.
 */
export function renderCvMarkdown(cv: CanonicalCv, opts?: RenderOpts): string {
  const sections = prepareSections(cv, "text");
  const listed = listedItemIds(sections);
  const { referenced } = proseEvidence(cv, sections);
  const fallbackTitle = renderStrings(cv.display.locale).cvFallbackTitle;

  const frontmatter = [
    "---",
    `title: ${yamlString(cv.owner.displayName || fallbackTitle)}`,
    cv.owner.orcid ? `orcid: ${yamlString(cv.owner.orcid)}` : null,
    `generated: ${yamlString(cv.provenance.generatedAt)}`,
    "source: openalex",
    "---",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");

  const body = sections
    .map(({ section, intro, items, contributions }) => {
      if (isProseSectionType(section.type)) {
        const prose = (section.body ?? "").trim();
        const list = contributions ?? [];
        if (!prose && list.length === 0) return "";
        const body = [
          prose ? evidenceMarkdown(cv, prose, { listedIds: listed, anchorId: itemAnchorId }) : "",
          list.length > 0
            ? contributionsMarkdown(cv, list, (t) =>
                evidenceMarkdown(cv, t, { listedIds: listed, anchorId: itemAnchorId }),
              )
            : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        return `## ${escapeMarkdown(section.title)}\n\n${body}`;
      }
      if (items.length === 0) return "";
      const lines = items.map(({ item, entry }, i) => {
        // Entry-aware escaping: a URL printed in full inside the line stays raw
        // so it can be copied out of the .md (see escapeMarkdownEntry).
        let text = escapeMarkdownEntry(entry);
        if (cv.display.highlightSelf && item.selfNameVariants.length > 0) {
          text = wrapSelf(text, item.selfNameVariants.map(escapeMarkdown), (s) => `**${s}**`);
        }
        const anchor = referenced.has(item.id) ? `<a id="${itemAnchorId(item.id)}"></a>` : "";
        return `${i + 1}. ${anchor}${text}`;
      });
      // Optional one-line lead-in (the Supervision summary), italic under the heading.
      const lead = intro ? `*${escapeMarkdown(intro)}*\n\n` : "";
      return `## ${escapeMarkdown(section.title)}\n\n${lead}${lines.join("\n")}`;
    })
    .filter(Boolean)
    .join("\n\n");

  const head = textHeader(cv);
  // displayName + honorific are user free-text — escape them so a name like
  // "Doe\n\n## Forged" can't inject Markdown block structure into the export.
  const name = escapeMarkdown(cv.owner.displayName || fallbackTitle);
  const heading = head.honorific ? `${escapeMarkdown(head.honorific)} ${name}` : name;
  const headlineBlock = head.headline ? `*${escapeMarkdown(head.headline)}*\n\n` : "";
  const contactBlock = head.contact.length
    ? `${head.contact.map(escapeMarkdown).join(" · ")}\n\n`
    : "";
  const summaryBlock = head.summary ? `${escapeMarkdown(head.summary)}\n\n` : "";
  // Opt-in research areas: one bold-labelled line after the summary (the text
  // form of the HTML chip row); "" when off.
  const areas = researchAreasLine(cv);
  const areasBlock = areas
    ? `**${escapeMarkdown(areas.label)}:** ${areas.fields.map(escapeMarkdown).join(" · ")}\n\n`
    : "";
  // Opt-in career context: a labelled list right after the summary (person →
  // their context → statistics). Plain lines, escaped; "" when off.
  const cc = head.careerContext;
  const careerBlock = cc
    ? `**${escapeMarkdown(cc.label)}**\n\n${cc.lines.map((l) => `- ${escapeMarkdown(l)}`).join("\n")}\n\n`
    : "";
  const metrics = isSummaryBlockHidden(cv) ? "" : metricsLineText(cv);
  const metricsBlock = metrics ? `*${escapeMarkdown(metrics)}*\n\n` : "";
  // Opt-in "Live version" link to the public page. Markdown is plain text, so no QR
  // image — the URL is the portable, parseable affordance. Only when the page is
  // actually published (`opts.publicPageUrl`) and the owner opted in, and never on
  // the ATS template (kept noise-free for résumé parsers, like the other formats).
  const live =
    cv.display.showDocQr && opts?.publicPageUrl && cv.display.template !== "ats"
      ? `\n\n---\n\n${escapeMarkdown(renderStrings(cv.display.locale).liveVersionLabel)}: <${opts.publicPageUrl}>\n`
      : "";
  return `${frontmatter}\n\n# ${heading}\n\n${headlineBlock}${contactBlock}${summaryBlock}${areasBlock}${careerBlock}${metricsBlock}${body}\n${live}`;
}

export const markdownRenderer: Renderer = {
  format: "markdown",
  async render({ cv, opts }: RenderInput): Promise<RenderResult> {
    await warmCitations(cv, "text");
    const text = renderCvMarkdown(cv, opts);
    return {
      format: "markdown",
      mimeType: "text/markdown; charset=utf-8",
      filename: `${cvSlug(cv.owner.displayName)}-cv.md`,
      text,
    };
  },
};
