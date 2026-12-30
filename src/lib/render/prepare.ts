import { markSuperviseeNames } from "./nameMarks";
import { shouldMarkSupervisees, superviseeNameVariants } from "@/lib/canonical/supervisees";
import {
  displayInstitution,
  itemDateRange,
  itemDisplayText,
  type CanonicalCv,
  type CvItem,
  type CvSection,
  type DisplayChoices,
} from "@/lib/canonical/schema";
import { localizedYearRange, yearRange } from "@/lib/canonical/entryLine";
import { DEFAULT_STYLE, isBundledStyle, registerStyleXml } from "@/lib/citeproc/assets";
import {
  renderBibliography,
  type BibliographyRequest,
  type CiteprocOutputFormat,
} from "@/lib/citeproc/engine";
import { renderStrings } from "@/lib/i18n/render";
import type { CslItem } from "@/types/csl";
import { contributionItem, contributionTitle } from "@/lib/canonical/contributions";
import { isProseSectionType, type Contribution } from "@/lib/canonical/schema";
import { selectSections } from "./citationItems";
import { cslForRender } from "./cslOverride";
import { entryLink } from "./entryLink";
import { escapeHtml } from "./escape";
import { withSelfAuthorTail } from "./selfTail";
import { supervisionEntry, supervisionEntryHtml, supervisionEntryText } from "./supervision";
import { supervisionSummary, supervisionSummaryText } from "./supervisionSummary";
import { softwareDetailsText, verifiedSuffix } from "./textMarks";
import type { RenderOpts } from "./types";

const escapeHtmlText = escapeHtml;

export interface PreparedItem {
  item: CvItem;
  /** The citeproc-rendered bibliography entry (HTML or plain text). */
  entry: string;
}

/**
 * One structured contribution of a contributions section, prepared ONCE for
 * every format: its number, its title (the owner's wording, else the linked
 * entry's), the linked entry when it is still on the record, and that entry's
 * reference as the citation style prints it (citeproc; the self-author tail and
 * the supervisee mark applied; a numbered style's own number removed, since the
 * contribution carries its own). "" when there is no entry to reference.
 */
export interface PreparedContribution {
  contribution: Contribution;
  n: number;
  title: string;
  item?: CvItem;
  reference: string;
}

export interface PreparedSection {
  section: CvSection;
  /** A contributions section's structured contributions (absent when it has none). */
  contributions?: PreparedContribution[];
  /**
   * An optional one-line lead-in rendered between the heading and the list (in
   * the output format — HTML-escaped markup or plain text). Today: the opt-in
   * Supervision summary. Absent for every other section.
   */
  intro?: string;
  items: PreparedItem[];
}

/**
 * The supervision section's opt-in summary line (`display.showSupervisionSummary`),
 * over the items this render lists. "" when off or nothing to count.
 */
function sectionIntro(cv: CanonicalCv, section: CvSection, items: CvItem[]): string {
  if (section.type !== "supervision" || !cv.display.showSupervisionSummary) return "";
  return supervisionSummaryText(supervisionSummary(items), renderStrings(cv.display.locale));
}

/**
 * The non-citation line text (positions / education), localized to the CV's
 * language: the institution name swapped for ROR's variant when one exists, and
 * the date-range term ("present" / "until …") swapped for the CV-language form.
 * Both bake an English/canonical value into `displayText` at build time and are
 * localized here so all formats agree; skipped when the user overrode the whole
 * line (their text is authoritative). Mirrors `withRorLink`'s `lastIndexOf` lookup
 * so the ROR link still wraps the now-localized institution name.
 */
function localizeEntryLine(item: CvItem, locale: string): string {
  let text = itemDisplayText(item) ?? "";
  if (item.displayTextOverride) return text;
  // Institution: swap the source name for ROR's localized variant.
  const base = item.meta.institution?.trim();
  const display = displayInstitution(item, locale);
  if (base && display && display !== base) {
    const at = text.lastIndexOf(base);
    if (at >= 0) text = text.slice(0, at) + display + text.slice(at + base.length);
  }
  // Date term: swap the English "present"/"until" baked into the line for the
  // CV-language term (a closed numeric range carries no words, so it's unchanged).
  const { startYear, endYear } = itemDateRange(item);
  const en = yearRange(startYear, endYear);
  if (en) {
    const rs = renderStrings(locale);
    const loc = localizedYearRange(startYear, endYear, rs.datePresent, rs.dateUntil);
    if (loc !== en) {
      const at = text.lastIndexOf(en);
      if (at >= 0) text = text.slice(0, at) + loc + text.slice(at + en.length);
    }
  }
  return text;
}

/**
 * Shared front-end for every renderer: take the canonical object, drop hidden
 * sections/items, and render the bibliography ONCE (in the requested output
 * format), mapping each entry back to its item. Format-specific self-name
 * emphasis is applied by the individual renderers. `opts.readerMode` (the public
 * route's assessor view — a render option the exports never set) trims the
 * supervision record's third-party detail (`supervisionEntry`).
 */
/** A numbered style prints "1. " / "[1]" before each entry; a contribution has its own number. */
const NUMBER_PREFIX_HTML = /<div class="csl-left-margin">[\s\S]*?<\/div>/;
const NUMBER_PREFIX_TEXT = /^\s*(?:\[\d+\]|\(\d+\)|\d+[.)])\s+/;

/** A contributions section's cards that have something to print. */
function contributionRows(cv: CanonicalCv, section: CvSection) {
  if (!isProseSectionType(section.type)) return [];
  return (section.contributions ?? [])
    .map((c) => ({ c, item: contributionItem(cv, c), title: contributionTitle(cv, c) }))
    .filter((r) => r.title.length > 0);
}

/** The citations those cards refer to, each once: ONE bibliography. */
function contributionCsl(rows: ReturnType<typeof contributionRows>): CslItem[] {
  const byId = new Map<string, CslItem>();
  for (const { item } of rows) {
    const csl = item ? cslForRender(item) : undefined;
    if (csl && !byId.has(String(csl.id))) byId.set(String(csl.id), csl);
  }
  return [...byId.values()];
}

/** The citations a section lists: ONE bibliography. The per-work year/venue
 *  overrides (cslForRender) go on BEFORE citeproc, so a correction shows
 *  identically in every format (never feed raw item.csl). */
function sectionCsl(items: CvItem[]): CslItem[] {
  return items.map((i) => cslForRender(i)).filter((c): c is CslItem => Boolean(c));
}

function prepareContributions(
  cv: CanonicalCv,
  section: CvSection,
  outputFormat: CiteprocOutputFormat,
  styleKey: string,
  superviseeVariants: string[],
): PreparedContribution[] {
  const rows = contributionRows(cv, section);
  const cslItems = contributionCsl(rows);
  const entries = cslItems.length
    ? renderBibliography(cslItems, styleKey, cv.display.locale, outputFormat)
    : [];
  const byId = new Map(entries.map((e) => [e.id, e.content]));
  return rows.map(({ c, item, title }, i) => {
    let reference = "";
    if (item?.csl) {
      const raw = (byId.get(item.id) ?? "").replace(
        outputFormat === "html" ? NUMBER_PREFIX_HTML : NUMBER_PREFIX_TEXT,
        "",
      );
      reference = markSuperviseeNames(
        withSelfAuthorTail(item, raw, cv.display.locale, outputFormat),
        superviseeVariants,
        outputFormat,
      );
    } else if (item) {
      const text = localizeEntryLine(item, cv.display.locale);
      reference = outputFormat === "html" ? escapeHtmlText(text) : text;
    }
    return { contribution: c, n: i + 1, title, ...(item ? { item } : {}), reference };
  });
}

/**
 * The effective citation style for THIS render (and, for a custom style, its
 * registration with the citeproc assets).
 */
function resolveStyleKey(cv: CanonicalCv): string {
  //  - A custom style whose payload this document carries → register + use it.
  //  - A custom style id WITHOUT a matching payload → do NOT resolve it from the
  //    shared, process-global custom-style cache (another user may have
  //    registered that id); fall back to the default bundled style.
  //  - A bundled style id → use it directly.
  const custom = cv.display.customStyle;
  const styleKey = cv.display.cslStyle;
  if (custom && custom.id === styleKey) {
    registerStyleXml(custom.id, custom.xml);
    return styleKey;
  }
  return isBundledStyle(styleKey) ? styleKey : DEFAULT_STYLE;
}

/**
 * The bibliographies `prepareSections` will ask citeproc for, for this CV and output
 * format. Built from the same helpers, so that formatting them beforehand
 * (`warmCitations.ts`) leaves it nothing to format; a test holds the two together.
 */
export function bibliographyRequests(
  cv: CanonicalCv,
  outputFormat: CiteprocOutputFormat,
): BibliographyRequest[] {
  const styleKey = resolveStyleKey(cv);
  return selectSections(cv)
    .flatMap(({ section, items }) => [
      sectionCsl(items),
      contributionCsl(contributionRows(cv, section)),
    ])
    .filter((items) => items.length > 0)
    .map((items) => ({ items, styleKey, locale: cv.display.locale, outputFormat }));
}

export function prepareSections(
  cv: CanonicalCv,
  outputFormat: CiteprocOutputFormat,
  opts?: Pick<RenderOpts, "readerMode">,
): PreparedSection[] {
  const styleKey = resolveStyleKey(cv);

  // Which entries to list, in what order, under which corrections: the shared
  // selection (`citationItems.ts`) — the SAME one the BibTeX / CSL-JSON / RIS
  // exports serialise, so a file a reference manager imports can never disagree
  // with the CV. It already applies the owner's preferred publication name.
  //
  // Render each section's bibliography SEPARATELY. Numbered CSL styles
  // (Vancouver, AMA, Nature, IEEE…) number a bibliography 1..N and may sort it;
  // rendering all sections in one pass meant Publications showed gappy numbers
  // (3,4,5,…,11) because Preprints/Datasets occupied the skipped numbers. Per
  // section, each list is contiguous (Publications 1..K, Preprints 1..M).
  // Author–date styles (APA) carry no numbers, so their output is unchanged.
  // Supervisee names to mark with an asterisk in the owner's references (the FRQ
  // rule), once for every format; [] unless the owner asked and is not hiding names.
  const superviseeVariants = shouldMarkSupervisees(cv.display) ? superviseeNameVariants(cv) : [];
  return selectSections(cv).map(({ section, items }) => {
    const cslItems = sectionCsl(items);
    const entries = cslItems.length
      ? renderBibliography(cslItems, styleKey, cv.display.locale, outputFormat)
      : [];
    const byId = new Map(entries.map((e) => [e.id, e.content]));
    const intro = sectionIntro(cv, section, items);
    const hideNames = cv.display.hideSuperviseeNames === true;
    const baseEntry = (item: CvItem): string => {
      if (item.csl) {
        // The owner past the style's et-al cut → a compact "[incl. …, author 9
        // of 12]" tail INSIDE the entry, so the account holder stays visible on
        // their own work in every format (selfTail.ts). "" when they are printed.
        const entry = byId.get(item.id) ?? "";
        return markSuperviseeNames(
          withSelfAuthorTail(item, entry, cv.display.locale, outputFormat),
          superviseeVariants,
          outputFormat,
        );
      }
      // A STRUCTURED supervision record is serialized here, once, for every
      // format (the two-line HTML record / the flat text line) — with the
      // supervisee-name hiding applied in the same place. An unstructured
      // supervision entry falls through to its free-text line below.
      if (section.type === "supervision") {
        const rec = supervisionEntry(item, cv.display.locale, hideNames, opts?.readerMode);
        if (rec) {
          return outputFormat === "html" ? supervisionEntryHtml(rec) : supervisionEntryText(rec);
        }
      }
      const text = localizeEntryLine(item, cv.display.locale);
      // citeproc HTML is already markup; plain displayText must be escaped for HTML.
      return outputFormat === "html" ? escapeHtmlText(text) : text;
    };
    const contributions = prepareContributions(
      cv,
      section,
      outputFormat,
      styleKey,
      superviseeVariants,
    );
    return {
      section,
      ...(contributions.length > 0 ? { contributions } : {}),
      ...(intro ? { intro: outputFormat === "html" ? escapeHtmlText(intro) : intro } : {}),
      items: items.map((item) => {
        const entry = baseEntry(item);
        return {
          item,
          entry: outputFormat === "text" ? withTextMarks(entry, item, section, cv.display) : entry,
        };
      }),
    };
  });
}

/**
 * The text formats' per-entry trust marks + identifiers, appended to the entry
 * ONCE here so DOCX / Markdown / LaTeX can never disagree (the biosketch / grant
 * CV build their position / award lists from the raw display text instead, and
 * append the same `verifiedSuffix` themselves): the plain "(verified by <org>)" suffix on an
 * institution-asserted entry, the entry's own link, and a Software entry's
 * " · "-joined details (repository, version, licence, opt-in archive link). The
 * HTML path renders the same data as badges and links itself (html.ts), so this
 * is text output only. Per-item marks — nothing here counts or summarises.
 *
 * The link is printed in FULL — "… (https://example.org/team/jane)" — where the
 * HTML shows only its host: a printed CV cannot be clicked, so the whole URL has
 * to be on the page. That is the convention the supervision and dataset entries
 * already follow, and the LaTeX renderer picks a bare URL back up into \url{}.
 */
function withTextMarks(
  entry: string,
  item: CvItem,
  section: CvSection,
  display: DisplayChoices,
): string {
  const link = entryLink(item);
  const marked = entry + verifiedSuffix(item, display) + (link ? ` (${link.href})` : "");
  if (section.type !== "software") return marked;
  const details = softwareDetailsText(item, display);
  return details.length ? `${marked} · ${details.join(" · ")}` : marked;
}
