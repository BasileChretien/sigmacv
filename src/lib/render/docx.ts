import {
  BookmarkEnd,
  BookmarkStart,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  InternalHyperlink,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type ParagraphChild,
} from "docx";
import type { ResolvedEvidenceSegment } from "@/lib/canonical/evidenceRefs";
import { isProseSectionType, type CanonicalCv } from "@/lib/canonical/schema";
import { authorshipRoleLabel, renderStrings } from "@/lib/i18n/render";
import { authorshipCounts } from "./authorship";
import { cvChartSvgs } from "./charts";
import { splitSelf } from "./emphasize";
import { safeHref } from "./escape";
import { proseEvidence } from "./evidenceRefs";
import { contributionMeta } from "./contributionsText";
import { proseStarterStrings } from "@/lib/i18n/proseStarter";
import type { PreparedContribution } from "./prepare";
import { labeledContact, textHeader } from "./headerText";
import { cvSlug } from "./html";
import { isSummaryBlockHidden, metricsLineText } from "./metrics";
import { prepareSections } from "./prepare";
import { researchAreasLine } from "./textMarks";
import type { Renderer, RenderInput, RenderOpts, RenderResult } from "./types";
import { qrGifBuffer } from "@/lib/cv/qrSvg";
import { warmCitations } from "./warmCitations";

// 1×1 transparent PNG — the required fallback for the SVG charts. Modern Word
// (2016+) renders the crisp SVG; only very old viewers fall back to this.
const FALLBACK_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

/** A simple borderless data table (no header). */
function dataTable(rows: string[][]): Table {
  return new Table({
    width: { size: 70, type: WidthType.PERCENTAGE },
    rows: rows.map(
      (r) =>
        new TableRow({
          children: r.map(
            (c) => new TableCell({ children: [new Paragraph({ children: [new TextRun(c)] })] }),
          ),
        }),
    ),
  });
}

/** The per-year publication + citation charts, embedded as SVG images (a bold
 *  caption + the chart) — the same charts the PDF shows, not a data table. */
function chartParagraphs(cv: CanonicalCv): Paragraph[] {
  const out: Paragraph[] = [];
  for (const chart of cvChartSvgs(cv)) {
    const scale = Math.min(2.2, 320 / chart.width);
    out.push(
      new Paragraph({
        children: [new TextRun({ text: chart.caption, bold: true })],
        spacing: { before: 120, after: 40 },
      }),
    );
    out.push(
      new Paragraph({
        children: [
          new ImageRun({
            type: "svg",
            data: Buffer.from(chart.svg, "utf8"),
            transformation: {
              width: Math.round(chart.width * scale),
              height: Math.round(chart.height * scale),
            },
            fallback: { type: "png", data: FALLBACK_PNG },
          }),
        ],
        spacing: { after: 80 },
      }),
    );
  }
  return out;
}

/**
 * A prose paragraph's runs: its text, with each resolved evidence reference
 * (`[[id]]`) as a "(label)" run — an internal hyperlink to the referenced entry's
 * bookmark when that entry is in this document (`bookmarkOf`), an outbound
 * hyperlink to the entry's DOI / landing page when it is off the page but has
 * one, else plain text. An unresolved reference is omitted.
 */
function proseRuns(
  segments: ResolvedEvidenceSegment[],
  bookmarkOf: (itemId: string) => string | undefined,
): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  for (const seg of segments) {
    if (seg.kind === "text") {
      runs.push(new TextRun(seg.text));
      continue;
    }
    if (!seg.resolved) continue;
    const anchor = bookmarkOf(seg.id);
    const label = `(${seg.label})`;
    const link = anchor ? "" : safeHref(seg.url);
    runs.push(
      anchor
        ? new InternalHyperlink({
            anchor,
            children: [new TextRun({ text: label, style: "Hyperlink" })],
          })
        : link
          ? new ExternalHyperlink({
              link,
              children: [new TextRun({ text: label, style: "Hyperlink" })],
            })
          : new TextRun(label),
    );
  }
  return runs;
}

/**
 * A prose section as DOCX paragraphs: a heading paragraph + its body split into
 * paragraphs on blank lines (the body is the user's own plain-text prose, emitted
 * as text runs — Word escapes XML for us; `resolve` turns its evidence references
 * into linked labels). "" body → no paragraphs.
 */
function proseSectionParagraphs(
  title: string,
  body: string,
  resolve: (text: string) => ResolvedEvidenceSegment[],
  bookmarkOf: (itemId: string) => string | undefined,
): Paragraph[] {
  const out: Paragraph[] = [];
  out.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: title, bold: true })],
    }),
  );
  const bodyParas = body
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  for (const para of bodyParas) {
    out.push(
      new Paragraph({
        children: proseRuns(resolve(para), bookmarkOf),
        spacing: { after: 120 },
      }),
    );
  }
  return out;
}

/**
 * A contributions section's structured contributions as DOCX paragraphs: a bold
 * numbered title with its period and audience, the role and impact under bold
 * labels, each place it is cited (a hyperlink when it has a safe link), and the
 * linked entry's reference, indented, the account holder's name in bold.
 */
function contributionParagraphs(
  cv: CanonicalCv,
  list: readonly PreparedContribution[],
  resolve: (text: string) => ResolvedEvidenceSegment[],
  bookmarkOf: (itemId: string) => string | undefined,
): Paragraph[] {
  const s = proseStarterStrings(cv.display.locale);
  const out: Paragraph[] = [];
  const indent = { left: 360 };
  for (const p of list) {
    const meta = contributionMeta(p, s);
    out.push(
      new Paragraph({
        children: [
          new TextRun({ text: `${p.n}. ${p.title}`, bold: true }),
          ...(meta ? [new TextRun({ text: ` (${meta})` })] : []),
        ],
        spacing: { before: 160, after: 60 },
        keepNext: true,
      }),
    );
    const fact = (label: string, text: string | undefined) => {
      const value = text?.trim();
      if (!value) return;
      out.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${label} : `, bold: true }),
            ...proseRuns(resolve(value.replace(/\s*\n+\s*/g, " ")), bookmarkOf),
          ],
          indent,
          spacing: { after: 60 },
        }),
      );
    };
    fact(s.role, p.contribution.role);
    fact(s.impact, p.contribution.impact);
    for (const c of (p.contribution.citedIn ?? []).filter((x) => x.text.trim())) {
      const href = safeHref(c.url);
      const text = c.text.trim();
      out.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${s.citedIn} : `, bold: true }),
            href
              ? new ExternalHyperlink({
                  link: href,
                  children: [new TextRun({ text, style: "Hyperlink" })],
                })
              : new TextRun(text),
          ],
          indent,
          spacing: { after: 60 },
        }),
      );
    }
    if (p.reference) {
      const runs =
        cv.display.highlightSelf && p.item && p.item.selfNameVariants.length > 0
          ? splitSelf(p.reference, p.item.selfNameVariants).map(
              (seg) => new TextRun({ text: seg.text, bold: seg.self, size: 20 }),
            )
          : [new TextRun({ text: p.reference, size: 20 })];
      out.push(new Paragraph({ children: runs, indent, spacing: { after: 120 } }));
    }
  }
  return out;
}

/**
 * Build a PLAIN, template-agnostic .docx: a clean, single-column, black-on-white
 * EDITABLE document — header, the per-year charts (embedded as SVG images, like
 * the PDF) + the authorship table, then each section's items (citeproc text,
 * with the account holder's name bolded on their own works). Template styling
 * (accent colour, sidebar, centring) is intentionally NOT applied: the PDF is
 * the template-faithful export, while the .docx is meant to be edited in Word.
 * The one template it honours is ATS — not as styling, but as restraint: labelled
 * contact lines, and never the charts or the authorship table.
 */
export async function renderCvDocxBuffer(cv: CanonicalCv, opts?: RenderOpts): Promise<Buffer> {
  const bodyFont = cv.display.fontPairing === "sans" ? "Calibri" : "Cambria";
  const s = renderStrings(cv.display.locale);
  const ats = cv.display.template === "ats";
  const sections = prepareSections(cv, "text");
  const head = textHeader(cv);
  const children: (Paragraph | Table)[] = [];
  // Evidence references in the prose sections: each referenced entry's paragraph
  // gets a bookmark (Word names: letters/digits/underscore, ≤ 40 chars — a short
  // ordinal, never the raw id) that the "(label)" runs hyperlink to.
  const evidence = proseEvidence(cv, sections);
  const bookmarks = new Map([...evidence.referenced].map((id, i) => [id, `ev_${i + 1}`]));
  const bookmarkOf = (id: string) => bookmarks.get(id);
  // Wrap an entry's runs in a bookmark. Built from the start/end markers directly
  // rather than the lib's `Bookmark` wrapper, whose numeric `w:id` restarts at 1
  // for every instance (a per-instance generator) — Word pairs bookmarkStart /
  // bookmarkEnd by that id, so two bookmarks sharing it is a corrupt document.
  // The markers are plain XML components a Paragraph accepts at runtime (the
  // wrapper itself only splices its start + children + end into the paragraph).
  let bookmarkSeq = 0;
  const bookmarked = (name: string, runs: ParagraphChild[]): ParagraphChild[] => {
    const n = ++bookmarkSeq;
    return [
      new BookmarkStart(name, n) as unknown as ParagraphChild,
      ...runs,
      new BookmarkEnd(n) as unknown as ParagraphChild,
    ];
  };

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [
        new TextRun(
          (cv.owner.honorific ? `${cv.owner.honorific} ` : "") +
            (cv.owner.displayName || s.cvFallbackTitle),
        ),
      ],
    }),
  );
  if (head.headline) {
    children.push(new Paragraph({ children: [new TextRun(head.headline)] }));
  }
  if (cv.owner.orcid) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: `ORCID: ${cv.owner.orcid}`, italics: true })],
      }),
    );
  }
  // Contact: one dot-joined line in the plain document; on the ATS template one
  // LABELLED line per field ("Email: …", "Phone: …") so a résumé parser reads
  // each field on its own — the same restraint the ATS HTML template applies.
  if (ats) {
    for (const { label, value } of labeledContact(cv)) {
      children.push(new Paragraph({ children: [new TextRun(`${label}: ${value}`)] }));
    }
  } else if (head.contact.length) {
    children.push(new Paragraph({ children: [new TextRun(head.contact.join("  ·  "))] }));
  }
  // The plain .docx keeps its fixed layout but honours the "hidden" placement
  // (drop the metrics line, the charts, and the authorship table). The ATS
  // template never embeds the charts or the table, whatever the toggles say
  // (its HTML strips them too); the metrics line stays, like the HTML's.
  const summaryHidden = isSummaryBlockHidden(cv);
  const figuresHidden = summaryHidden || ats;
  const metrics = summaryHidden ? "" : metricsLineText(cv);
  if (metrics) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: metrics, italics: true })],
        spacing: { after: 80 },
      }),
    );
  }

  if (!figuresHidden) children.push(...chartParagraphs(cv));

  // Authorship summary: role · "N (P%)", with the denominator in the caption.
  const authorRows =
    !figuresHidden && cv.display.showAuthorshipTable
      ? authorshipCounts(cv, cv.display.authorshipRoles)
      : [];
  if (authorRows.length > 0 && !authorRows.every((r) => r.count === 0)) {
    const total = authorRows[0]!.total; // guard above guarantees a row
    children.push(
      new Paragraph({
        children: [new TextRun({ text: `${s.authorshipCaption} · n=${total}`, bold: true })],
        spacing: { before: 80 },
      }),
    );
    children.push(
      dataTable(
        authorRows.map((r) => [
          authorshipRoleLabel(cv.display.locale, r.role),
          `${r.count} (${r.percent}%)`,
        ]),
      ),
    );
    if (authorRows.some((r) => r.role === "corresponding")) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: s.authorshipCorrespondingNote, italics: true, size: 16 })],
          spacing: { after: 80 },
        }),
      );
    }
  }

  if (head.summary) {
    children.push(
      new Paragraph({ children: [new TextRun(head.summary)], spacing: { before: 80, after: 120 } }),
    );
  }

  // Opt-in research areas: one plain labelled line right after the summary
  // (person → their fields → statistics), the text form of the HTML chip row.
  const areas = researchAreasLine(cv);
  if (areas) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({ text: `${areas.label}: `, bold: true }),
          new TextRun(areas.fields.join(" · ")),
        ],
        spacing: { after: 80 },
      }),
    );
  }

  // Opt-in career context: a bold caption + one plain paragraph per line.
  if (head.careerContext) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: head.careerContext.label, bold: true })],
        spacing: { before: 80 },
      }),
    );
    for (const line of head.careerContext.lines) {
      children.push(new Paragraph({ children: [new TextRun(line)] }));
    }
  }

  for (const { section, intro, items, contributions } of sections) {
    // Prose sections (narrative contributions / a statement) render their
    // free-text body in the section flow, in their reordered position, then the
    // structured contributions of a contributions section.
    if (isProseSectionType(section.type)) {
      const body = (section.body ?? "").trim();
      const list = contributions ?? [];
      if (body || list.length > 0) {
        children.push(...proseSectionParagraphs(section.title, body, evidence.resolve, bookmarkOf));
        children.push(...contributionParagraphs(cv, list, evidence.resolve, bookmarkOf));
      }
      continue;
    }
    if (items.length === 0) continue;
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [new TextRun({ text: section.title, bold: true })],
      }),
    );
    // Optional one-line lead-in (the Supervision summary), italic under the heading.
    if (intro) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: intro, italics: true })],
          spacing: { after: 80 },
        }),
      );
    }
    for (const { item, entry } of items) {
      const runs =
        cv.display.highlightSelf && item.selfNameVariants.length > 0
          ? splitSelf(entry, item.selfNameVariants).map(
              (seg) => new TextRun({ text: seg.text, bold: seg.self }),
            )
          : [new TextRun(entry)];
      const anchor = bookmarkOf(item.id);
      children.push(
        new Paragraph({
          children: anchor ? bookmarked(anchor, runs) : runs,
          spacing: { after: 120 },
        }),
      );
    }
  }

  // Opt-in document QR → this CV's public living page (raster GIF, since the docx
  // lib embeds bitmaps not SVG). Only when the page is actually published
  // (`opts.publicPageUrl` set) and the owner opted in; the human-readable URL line
  // beside it is the real, screen-reader-friendly link. Skipped on the ATS template,
  // where an embedded image would only add noise for résumé parsers.
  if (cv.display.showDocQr && opts?.publicPageUrl && cv.display.template !== "ats") {
    const url = opts.publicPageUrl;
    children.push(
      new Paragraph({
        spacing: { before: 220 },
        children: [
          new ImageRun({
            type: "gif",
            data: qrGifBuffer(url),
            transformation: { width: 84, height: 84 },
            altText: {
              name: s.liveVersionLabel,
              title: s.liveVersionLabel,
              description: `${s.liveVersionLabel}: ${url}`,
            },
          }),
        ],
      }),
      new Paragraph({
        children: [new TextRun({ text: `${s.liveVersionLabel}: ${url}`, italics: true, size: 16 })],
      }),
    );
  }

  const doc = new Document({
    styles: { default: { document: { run: { font: bodyFont } } } },
    sections: [{ children }],
  });
  return Packer.toBuffer(doc);
}

export const docxRenderer: Renderer = {
  format: "docx",
  async render({ cv, opts }: RenderInput): Promise<RenderResult> {
    await warmCitations(cv, "text");
    return {
      format: "docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      filename: `${cvSlug(cv.owner.displayName)}-cv.docx`,
      buffer: await renderCvDocxBuffer(cv, opts),
    };
  },
};
