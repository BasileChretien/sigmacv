import {
  displayInstitution,
  itemDateRange,
  itemDepartment,
  itemInstitution,
  itemRoleTitle,
  type CanonicalCv,
  type CvItem,
  type DisplayChoices,
} from "@/lib/canonical/schema";
import { bareYearRange } from "@/lib/canonical/entryLine";
import { highlightSelf } from "@/lib/citeproc/highlight";
import { renderStrings } from "@/lib/i18n/render";
import { citationCountsTitle } from "./citationSources";
import { escapeHtml, safeHref } from "./escape";
import { coinsSpan } from "./coins";
import { creditRolesHtml } from "./creditRoles";
import { dataLinksHtml } from "./dataLinksHtml";
import { entryLink, type EntryLink } from "./entryLink";
import { itemProvenanceHtml } from "./itemProvenance";
import { prepareSections } from "./prepare";
import { cvSlug } from "./slug";
import { getTemplate, resolveTheme } from "./templates";
import { UGC_REL } from "./templates/shared";
import { verifiedAsserter, verifiedSuffix } from "./textMarks";
import { workIndicators } from "./workIndicators";
import type { RenderedSection } from "./templates/types";
import type { RenderOpts, Renderer, RenderInput, RenderResult } from "./types";
import { warmCitations } from "./warmCitations";

export { cvSlug } from "./slug";

/**
 * The opt-in "Verified" mark for an entry a TRUSTED ORGANISATION asserted on the
 * ORCID record (`meta.verified`; positions / education / distinctions). Names the
 * confirming party in the accessible title when it may be named
 * (`verifiedAsserter`: ORCID supplied it and the owner didn't write it out of the
 * line), else a generic "confirmed via ORCID" title. "" when the toggle is off or
 * the entry isn't verified. Shares the `.cv-badge` family, which
 * the parser-safe ATS template blanks — so on ATS the mark is emitted as plain
 * text instead (`verifiedPlainHtml`), never as a badge.
 */
function verifiedBadgeHtml(item: CvItem, display: DisplayChoices): string {
  if (!display.showVerifiedBadges || !item.meta.verified) return "";
  if (display.template === "ats") return "";
  const s = renderStrings(display.locale);
  const org = verifiedAsserter(item);
  const title = org
    ? s.badgeVerifiedByTitle.replace("{org}", () => escapeHtml(org))
    : escapeHtml(s.badgeVerifiedTitle);
  return `<span class="cv-badge cv-badge-verified" title="${title}">✓ ${escapeHtml(
    s.badgeVerified,
  )}</span>`;
}

/**
 * The ATS template's verified mark: the same "(verified by <org>)" clause the
 * text exports print, as a plain span OUTSIDE the `.cv-badges` wrapper the ATS
 * stylesheet hides — so a résumé parser (and the PDF it receives) keeps the
 * institution's assertion. "" on every other template, or when the toggle is
 * off / the entry isn't verified (same gate as the badge).
 */
function verifiedPlainHtml(item: CvItem, display: DisplayChoices): string {
  if (display.template !== "ats") return "";
  const suffix = verifiedSuffix(item, display);
  return suffix ? ` <span class="cv-verified-text">${escapeHtml(suffix.trim())}</span>` : "";
}

/** Inline badges appended to a publication/preprint entry (HTML/PDF only). */
function itemBadges(item: CvItem, display: DisplayChoices): string {
  const badges: string[] = [];
  // Retraction is a research-integrity flag — always shown (never opt-out), and
  // first so it can't be missed.
  if (item.meta.retracted) {
    const s = renderStrings(display.locale);
    badges.push(
      `<span class="cv-badge cv-badge-retracted" title="${escapeHtml(
        s.badgeRetractedTitle,
      )}">${escapeHtml(s.badgeRetracted)}</span>`,
    );
  }
  // "Selected / featured" star — the user's deliberate pin (no display toggle): a
  // hand-picked work leads its section and is marked here. Sits after the integrity
  // flag, before the factual badges.
  if (item.featured) {
    const s = renderStrings(display.locale);
    badges.push(
      `<span class="cv-badge cv-badge-featured" title="${escapeHtml(
        s.badgeFeaturedTitle,
      )}">★ ${escapeHtml(s.badgeFeatured)}</span>`,
    );
  }
  if (display.showOpenAccess && item.meta.oaStatus) {
    const s = renderStrings(display.locale);
    const title = s.badgeOpenAccessTitle.replace("{status}", escapeHtml(item.meta.oaStatus));
    badges.push(
      `<span class="cv-badge cv-badge-oa" title="${title}">${escapeHtml(s.badgeOpenAccess)}</span>`,
    );
  }
  if (display.showAuthorRole && item.meta.authorRole) {
    badges.push(`<span class="cv-badge cv-badge-role">${escapeHtml(item.meta.authorRole)}</span>`);
  }
  if (display.showCitationCounts && typeof item.meta.citedByCount === "number") {
    const s = renderStrings(display.locale);
    const n = new Intl.NumberFormat(display.locale).format(item.meta.citedByCount);
    // Independent-source breakdown (OpenAlex vs OpenCitations) in the tooltip
    // only — the visible number stays OpenAlex's.
    const title = citationCountsTitle(
      s.badgeCitationsTitle,
      item.meta.citedByCount,
      item.meta.citedByOpenCitations,
      display.locale,
    );
    badges.push(
      `<span class="cv-badge cv-badge-cites" title="${escapeHtml(
        title,
      )}">${escapeHtml(s.badgeCitations.replace("{n}", n))}</span>`,
    );
  }
  // Institution-asserted entries that render through the FLAT path (distinctions,
  // a user-overridden history line) get their verified mark here; the structured
  // two-line history record places it on the lead line (positionEntryHtml).
  const verified = verifiedBadgeHtml(item, display);
  if (verified) badges.push(verified);
  // Opt-in per-work indicators (RCR / FWCI / clinical citations) — empty unless
  // `display.showWorkIndicators`; styled like the citation pill.
  for (const ind of workIndicators(item, display)) {
    badges.push(
      `<span class="cv-badge cv-badge-cites cv-badge-indicator" data-indicator="${ind.key}" title="${escapeHtml(
        ind.title,
      )}">${escapeHtml(ind.value)}</span>`,
    );
  }
  // Software Heritage archival status — a link, not a plain badge, so a reader
  // can jump straight to the preserved snapshot. Only ever set from a confirmed
  // ("require_snapshot=true") visit, so its presence alone means "archived".
  if (display.showArchivalStatus && item.meta.swhid) {
    const s = renderStrings(display.locale);
    const href = safeHref(`https://archive.softwareheritage.org/${item.meta.swhid}`);
    if (href) {
      badges.push(
        `<a class="cv-badge cv-badge-archived" href="${escapeHtml(
          href,
        )}" title="${escapeHtml(s.badgeArchivedTitle)}">${escapeHtml(s.badgeArchived)}</a>`,
      );
    }
  }
  // Wrap the group in an inline-flex container (own `gap` + `margin-left`) so the
  // badges can never collapse against the preceding citation text/URL or against
  // each other — a plain joining space did, depending on the CSL style's trailing
  // node (e.g. a bare URL in APA) and on whitespace collapsing.
  return badges.length ? `<span class="cv-badges">${badges.join("")}</span>` : "";
}

/**
 * Muted "Publicly evaluated: eLife (2024) · PREreview (2024)" line after a
 * preprint with Sciety-aggregated public evaluations (opt-in
 * `display.showPublicEvaluations`). Each entry links to the evaluation; the
 * year (when the evaluation carries a date) is locale-formatted. Returns ""
 * when the toggle is off or the item carries no evaluations.
 */
function publicEvaluationsHtml(item: CvItem, display: DisplayChoices): string {
  const evaluations = item.meta.publicEvaluations;
  if (!display.showPublicEvaluations || !evaluations || evaluations.length === 0) return "";
  const s = renderStrings(display.locale);
  const entries = evaluations
    .map((e) => {
      const href = safeHref(e.url);
      const year = e.date ? new Date(e.date).getFullYear() : undefined;
      const label = escapeHtml(year && Number.isFinite(year) ? `${e.group} (${year})` : e.group);
      return href ? `<a href="${escapeHtml(href)}">${label}</a>` : label;
    })
    .join(" · ");
  if (!entries) return "";
  return `<div class="cv-public-evaluations">${escapeHtml(
    s.publicEvaluationsPrefix,
  )} ${entries}</div>`;
}

/**
 * Muted details line under a Software entry: the source-code repository link
 * (`meta.repositoryUrl`, re-validated as http(s) via `safeHref`), the released
 * version (`meta.version`) and the reuse licence (`meta.license`), " · "-joined
 * in that order — only the parts the item actually carries. The Software
 * Heritage archival link is a badge on the entry line (itemBadges), not here.
 * Returns "" when the item carries none of the three. No display toggle: these
 * are factual identifiers of the artefact, not evaluative signals. On the ATS
 * template the repository URL is spelled out as the link TEXT ("Source code:
 * https://…") — a parser can't read an href, and the PDF only carries the text.
 */
function softwareDetailsHtml(item: CvItem, display: DisplayChoices): string {
  const s = renderStrings(display.locale);
  const parts: string[] = [];
  const repo = safeHref(item.meta.repositoryUrl);
  if (repo) {
    const href = escapeHtml(repo);
    const link = (text: string) =>
      `<a class="cv-software-repo" href="${href}" rel="nofollow">${text}</a>`;
    parts.push(
      display.template === "ats"
        ? `${escapeHtml(s.softwareRepository)}: ${link(href)}`
        : link(escapeHtml(s.softwareRepository)),
    );
  }
  const version = item.meta.version?.trim();
  if (version) parts.push(escapeHtml(s.softwareVersion.replace("{version}", version)));
  const license = item.meta.license?.trim();
  if (license) parts.push(escapeHtml(s.softwareLicense.replace("{license}", license)));
  return parts.length ? `<div class="cv-software-details">${parts.join(" · ")}</div>` : "";
}

/** The canonical ROR IRI shape: `https://ror.org/<id>` (lowercase alnum body). */
const ROR_IRI = /^https:\/\/ror\.org\/[0-9a-z]+$/;

/** Canonical ROR href for a stored id (full URL or bare body), or null. */
function rorHref(rorId: string | undefined): string | null {
  if (!rorId) return null;
  const candidate = ROR_IRI.test(rorId) ? rorId : `https://ror.org/${rorId.trim()}`;
  return ROR_IRI.test(candidate) ? safeHref(candidate) : null;
}

/**
 * The href the institution NAME should point at: its own homepage when ROR
 * recorded one (`meta.institutionUrl`, re-validated through `safeHref`), else the
 * ROR record (a persistent identifier that never rots). `isSite` tells the caller
 * which it got, so the tooltip can describe the target. Returns null when the
 * item carries neither a usable website nor a ROR id.
 */
function institutionHref(item: CvItem): { href: string; isSite: boolean } | null {
  const site = safeHref(item.meta.institutionUrl);
  if (site) return { href: site, isSite: true };
  const ror = rorHref(item.meta.rorId);
  if (ror) return { href: ror, isSite: false };
  return null;
}

/**
 * Link a Positions/Education entry's institution. The institution NAME inside the
 * already-escaped line is wrapped in a quiet `<a>` pointing at the institution's
 * homepage (per ROR) or, failing that, the ROR record. If the name can't be
 * located (e.g. the user edited the title and dropped it), a small trailing "ROR"
 * link is appended so the persistent identifier stays reachable. Links only — no
 * image / external resource — so it needs no CSP relaxation; `externalizeLinks`
 * adds `target`/`rel` uniformly. Returns the html unchanged when the item carries
 * no institution link at all.
 */
function withRorLink(html: string, item: CvItem, locale: string): string {
  const link = institutionHref(item);
  if (!link) return html;
  const strings = renderStrings(locale);
  // Match against the localized name actually rendered into the line (prepare.ts
  // swaps in the CV-language variant), so the link still wraps the institution.
  const org = displayInstitution(item, locale)?.trim();
  if (org) {
    const esc = escapeHtml(org);
    const at = html.lastIndexOf(esc);
    if (at >= 0) {
      const title = escapeHtml(link.isSite ? strings.institutionSiteTitle : strings.rorRecordTitle);
      const open = `<a class="cv-ror-link" href="${link.href}" title="${title}">`;
      return `${html.slice(0, at)}${open}${esc}</a>${html.slice(at + esc.length)}`;
    }
  }
  // No locatable institution name → surface the ROR persistent identifier as a
  // small trailing link (the website is meant to sit behind the name, not a token).
  const ror = rorHref(item.meta.rorId);
  /* v8 ignore next -- a stored institutionUrl always comes with a valid rorId */
  if (!ror) return html;
  const title = escapeHtml(strings.rorRecordTitle);
  return `${html} <a class="cv-ror-link" href="${ror}" title="${title}">ROR</a>`;
}

/**
 * The institution NAME as a (possibly linked) HTML span for a Positions/Education
 * entry. The SOURCE name is localized for the CV language (`displayInstitution`)
 * and wrapped in the same quiet `<a class="cv-ror-link">` `withRorLink` builds —
 * pointing at the institution homepage (per ROR) or its ROR record. A user
 * `institutionOverride` is shown verbatim and UNLINKED (their spelling wins, and
 * the source's ROR id no longer necessarily names it). "" when no institution.
 */
function institutionSpanHtml(item: CvItem, locale: string): string {
  const override = item.meta.institutionOverride?.trim();
  if (override) return escapeHtml(override);
  const name = displayInstitution(item, locale)?.trim();
  /* v8 ignore next -- unreachable: positionEntryHtml gates on a non-blank institution */
  if (!name) return "";
  const esc = escapeHtml(name);
  const link = institutionHref(item);
  if (!link) return esc;
  const strings = renderStrings(locale);
  const title = escapeHtml(link.isSite ? strings.institutionSiteTitle : strings.rorRecordTitle);
  return `<a class="cv-ror-link" href="${link.href}" title="${title}">${esc}</a>`;
}

/** The CV-language bare date range ("2012–2024" / "2018–present") for an entry's
 *  right-aligned date slot, or "" when no year is known. */
function entryDatesText(item: CvItem, locale: string): string {
  const { startYear, endYear } = itemDateRange(item);
  const rs = renderStrings(locale);
  return bareYearRange(startYear, endYear, rs.datePresent, rs.dateUntil);
}

/**
 * A Positions / Education entry as a structured TWO-LINE record (HTML/PDF only):
 * a prominent lead line — the role, with the date range pushed to the right edge —
 * over a quieter "department · institution" line. Built straight from the
 * structured `meta` (role / department / institution / dates), so it needs NONE of
 * the flat-string substring hacks (`localizeEntryLine` / `withRorLink`): the
 * institution is localized + ROR-linked here and the dates localized here. When the
 * role is absent (the common OpenAlex case yielding only an institution), the
 * institution is promoted to the lead line and the sub-line is dropped — so a
 * sparse entry collapses to a single clean line instead of an empty role slot.
 */
function positionEntryHtml(item: CvItem, display: DisplayChoices): string {
  const locale = display.locale;
  const role = itemRoleTitle(item)?.trim();
  const dept = itemDepartment(item)?.trim();
  const inst = institutionSpanHtml(item, locale);
  const dates = entryDatesText(item, locale);
  const datesHtml = dates ? `<span class="cv-entry-dates">${escapeHtml(dates)}</span>` : "";
  // The opt-in "Verified" mark sits on the lead line, right after the role (or
  // institution), inside the same badge wrapper the flat entries use — or, on the
  // ATS template, as the plain-text clause (the wrapper is hidden there).
  const verified = verifiedBadgeHtml(item, display);
  const badges = verified
    ? `<span class="cv-badges">${verified}</span>`
    : verifiedPlainHtml(item, display);
  // Role leads when known; otherwise the institution becomes the lead line.
  const lead = (role ? escapeHtml(role) : inst) + badges;
  // The entry's own link (ORCID's `url` for the activity) joins the muted
  // sub-line as its own part — the institution name is already a link (to the
  // ORGANISATION's site / ROR record), so the two never nest.
  const link = entryLink(item);
  const linkHtml = link ? entryUrlAnchor(link) : "";
  const subParts = role
    ? [dept ? escapeHtml(dept) : "", inst, linkHtml]
    : [dept ? escapeHtml(dept) : "", linkHtml];
  const sub = subParts.filter(Boolean).join(" · ");
  const head = `<div class="cv-entry-head"><span class="cv-entry-lead">${lead}</span>${datesHtml}</div>`;
  const subLine = sub ? `<div class="cv-entry-sub">${sub}</div>` : "";
  return `<div class="cv-entry">${head}${subLine}</div>`;
}

/**
 * The entry's OWN link ("· neuropresage.fr") as a quiet inline anchor, for a
 * FLAT entry line (Service, Awards, Invited Talks, and any history entry that
 * fell back to its flat line). The structured two-line record places the same
 * link on its sub-line instead — see {@link positionEntryHtml}. "" when the
 * entry carries no usable link.
 */
function entryUrlHtml(item: CvItem): string {
  const link = entryLink(item);
  return link ? ` · ${entryUrlAnchor(link)}` : "";
}

/**
 * The anchor itself. Carries {@link UGC_REL} because the destination is chosen
 * by the record holder (ORCID takes any URL they type) or by the owner's own
 * override — the same reason the free-text website + profile links carry it. A
 * declared rel also makes `externalizeLinks` leave it alone.
 */
function entryUrlAnchor(link: EntryLink): string {
  return `<a class="cv-entry-url" href="${escapeHtml(link.href)}"${UGC_REL}>${escapeHtml(
    link.label,
  )}</a>`;
}

/**
 * Linkify the trailing DOI URL on a Datasets / Software ENTRY line (DataCite /
 * OpenAIRE), so it's clickable like the citeproc-rendered work entries in the same
 * section. `formatDatasetText` appends `https://doi.org/<doi>` to the entry text;
 * here we wrap that exact substring in an anchor (`externalizeLinks` later adds
 * target/rel). No-op when the item has no DOI.
 */
function withDoiLink(html: string, item: CvItem): string {
  const doi = item.meta.doi;
  if (!doi) return html;
  const url = `https://doi.org/${doi.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}`;
  const esc = escapeHtml(url);
  const at = html.lastIndexOf(esc);
  /* v8 ignore next -- the URL is always present in a DataCite/OpenAIRE entry's text */
  if (at < 0) return html;
  return `${html.slice(0, at)}<a class="cv-doi-link" href="${esc}">${esc}</a>${html.slice(
    at + esc.length,
  )}`;
}

/** Map a FReD outcome label to a localized generic bucket word, or undefined
 *  when it doesn't match a recognized bucket (in which case the caller falls
 *  back to the dataset's own raw text, shown verbatim — see {@link outcomeLabel}). */
function outcomeBucketLabel(outcome: string | undefined, locale: string): string | undefined {
  if (!outcome) return undefined;
  const s = renderStrings(locale);
  switch (outcome.trim().toLowerCase()) {
    case "success":
    case "successful":
      return s.outcomeSuccess;
    case "failure":
    case "failed":
      return s.outcomeFailure;
    case "mixed":
      return s.outcomeMixed;
    case "informative failure":
      return s.outcomeInformativeFailure;
    default:
      return undefined;
  }
}

/** Localized bucket word when the outcome matches a known FReD category, else
 *  the dataset's own raw text verbatim (untranslated — it's source data, not UI
 *  copy). Undefined when the row carries no outcome at all. */
function outcomeLabel(outcome: string | undefined, locale: string): string | undefined {
  return outcomeBucketLabel(outcome, locale) ?? (outcome?.trim() || undefined);
}

/**
 * FORRT/FReD replication-evidence line(s), appended under a citation entry when
 * `display.showReplications` is on: "Replicated: N studies (…)" under a work
 * that has been replicated (`meta.replications`), "Replication of: …" under a
 * work that IS a replication (`meta.replicationOf`). Each linked DOI is
 * re-validated via `safeHref`. "" when the item carries neither.
 */
function replicationsHtml(item: CvItem, locale: string): string {
  const s = renderStrings(locale);
  const parts: string[] = [];

  const reps = item.meta.replications;
  if (reps && reps.length > 0) {
    const counts = new Map<string, number>();
    for (const r of reps) {
      const label = outcomeLabel(r.outcome, locale);
      if (!label) continue;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    const breakdown = [...counts.entries()]
      .map(([label, n]) => `${n} ${escapeHtml(label)}`)
      .join(", ");
    const n = new Intl.NumberFormat(locale).format(reps.length);
    const summary =
      escapeHtml(s.replicatedLabel.replace("{n}", n)) + (breakdown ? ` (${breakdown})` : "");
    const links = reps
      .map((r) => {
        const href = safeHref(r.doi ? `https://doi.org/${r.doi}` : undefined);
        if (!href) return "";
        const label = escapeHtml(outcomeLabel(r.outcome, locale) ?? s.replicatedLabel);
        const title = r.ref ? ` title="${escapeHtml(r.ref)}"` : "";
        return ` <a class="cv-replication-link" href="${escapeHtml(href)}"${title}>${label}</a>`;
      })
      .join("");
    parts.push(`<div class="cv-replications">${summary}${links}</div>`);
  }

  const of = item.meta.replicationOf;
  if (of) {
    const refText = escapeHtml(of.ref?.trim() || of.doi);
    const href = safeHref(`https://doi.org/${of.doi}`);
    const refHtml = href ? `<a href="${escapeHtml(href)}">${refText}</a>` : refText;
    parts.push(
      `<div class="cv-replication-of">${escapeHtml(s.replicatedOfLabel)} ${refHtml}</div>`,
    );
  }

  return parts.join("");
}

/**
 * Public-page-only per-publication affordances appended under a citation entry: a
 * no-JS "Cite" disclosure linking to the per-item BibTeX / RIS / CSL-JSON downloads
 * (`/p/<slug>/cite`), an open-access "Full text" link (when the work has one), and
 * an "Abstract" disclosure (when one was reconstructed). All CSS-only (`<details>`),
 * so it works under the strict no-JS public-page CSP. The slug is validated upstream
 * (`isValidPublicSlug`); the id + slug are URL-encoded and the whole href escaped,
 * and the abstract text is HTML-escaped. "" for non-citation entries.
 */
function itemToolsHtml(item: CvItem, slug: string, locale: string): string {
  if (!item.csl) return "";
  const s = renderStrings(locale);
  const cite = (fmt: string, label: string): string => {
    const href = `/p/${encodeURIComponent(slug)}/cite?id=${encodeURIComponent(
      item.id,
    )}&format=${fmt}`;
    return `<a href="${escapeHtml(href)}">${label}</a>`;
  };
  const parts: string[] = [
    `<details class="cv-cite"><summary>${escapeHtml(s.citeLabel)}</summary>` +
      `<span class="cv-cite-fmts">${cite("bibtex", "BibTeX")} ${cite("ris", "RIS")} ${cite(
        "csljson",
        "CSL-JSON",
      )}</span></details>`,
  ];
  const oa = safeHref(item.meta.oaUrl);
  if (oa) {
    parts.push(
      `<a class="cv-fulltext" href="${escapeHtml(oa)}">${escapeHtml(s.fullTextLabel)}</a>`,
    );
  }
  // A PubMed link when the work carries a PubMed id (bare numeric, from OpenAlex
  // `ids.pmid`). The id is validated numeric so the fixed-host URL is safe; the
  // visible label is the "PubMed" brand name (not localized UI copy).
  const pmid = item.meta.pmid?.trim();
  if (pmid && /^\d+$/.test(pmid)) {
    parts.push(`<a class="cv-pubmed" href="https://pubmed.ncbi.nlm.nih.gov/${pmid}/">PubMed</a>`);
  }
  const abstract = item.csl.abstract?.trim();
  if (abstract) {
    parts.push(
      `<details class="cv-abstract"><summary>${escapeHtml(
        s.abstractLabel,
      )}</summary><p>${escapeHtml(abstract)}</p></details>`,
    );
  }
  // An invisible COinS span so reference managers (Zotero, Mendeley…) detect this
  // work — one per publication on the page → the connector's multi-item select-and-
  // import (the Google-Scholar-style picker).
  return `<div class="cv-itemtools">${coinsSpan(item.csl)}${parts.join("")}</div>`;
}

/**
 * Render the canonical object to a standalone HTML document.
 *
 * Single rendering path shared by the preview and (via the PDF renderer) the
 * PDF export. Citations are produced once by citeproc for consistency; each
 * entry is then highlighted iff the item is the user's own (identifier match)
 * and highlighting is enabled.
 */
/**
 * Citeproc-render every section's bibliography (once), then highlight the
 * account holder's own entries and append inline badges. Shared by the print
 * templates (renderCvHtml) and the animated web export. `opts.publicExtras`
 * (+`opts.slug`, set only by the public `/p/[slug]` route) additionally appends the
 * per-publication Cite/Abstract/Full-text affordance under each citation entry.
 */
export function buildRenderedSections(cv: CanonicalCv, opts?: RenderOpts): RenderedSection[] {
  const publicExtras = Boolean(opts?.publicExtras && opts.slug);
  return prepareSections(cv, "html", opts).map(({ section, intro, items, contributions }) => {
    // Positions/Education entries render as a structured two-line record (built
    // from the source meta) — see positionEntryHtml. The flat-string ROR link
    // (withRorLink) is only the FALLBACK for these sections now (a user free-text
    // override, or an entry with no institution to anchor the structured layout).
    // (The rirekisho template builds its own 学歴・職歴 table from plain text, so it
    // naturally opts out — it never goes through buildRenderedSections.)
    const isHistory = section.type === "positions" || section.type === "education";
    // Datasets / Software ENTRY rows (DataCite/OpenAIRE) carry a DOI in their text;
    // make it clickable so they match the citeproc work rows in the same section.
    const linkDoi = section.type === "datasets" || section.type === "software";
    const isSoftware = section.type === "software";
    return {
      section,
      ...(contributions
        ? {
            contributions: contributions.map((p) =>
              cv.display.highlightSelf && p.item && p.item.selfNameVariants.length > 0
                ? { ...p, reference: highlightSelf(p.reference, p.item.selfNameVariants) }
                : p,
            ),
          }
        : {}),
      ...(intro ? { intro } : {}),
      items: items.map(({ item, entry }) => {
        // Structured two-line layout for a source-derived history entry; fall back
        // to the flat line when the user typed an override or there's no institution.
        if (isHistory && !item.displayTextOverride && itemInstitution(item)) {
          return { item, html: positionEntryHtml(item, cv.display) };
        }
        let html = entry;
        if (linkDoi && !item.csl) html = withDoiLink(html, item);
        // Highlight gated on the presence of `selfNameVariants` — populated ONLY
        // for the holder's own works (identifier-matched authorship, OR an
        // ORCID-discovered work the build filled from the owner name; see build.ts).
        // We don't also require `authoredBySelf` here: an ORCID-owned work whose
        // authorship OpenAlex put on an orphan profile has variants but no matched
        // authorship, and must still highlight.
        if (cv.display.highlightSelf && item.selfNameVariants.length > 0) {
          html = highlightSelf(html, item.selfNameVariants);
        }
        html += itemBadges(item, cv.display);
        // Opt-in CRediT "Roles: …" line under a citation that carries roles.
        if (cv.display.showCreditRoles) html += creditRolesHtml(item, cv.display.locale);
        // Opt-in open data / code line ("Data: GEO GSE… · Zenodo …") under the entry.
        if (cv.display.showDataLinks) html += dataLinksHtml(item, cv.display.locale);
        html += publicEvaluationsHtml(item, cv.display);
        if (isSoftware) html += softwareDetailsHtml(item, cv.display);
        // Reader view only (public route, owner opt-in): a compact provenance mark
        // per entry — works, datasets, awards, grants, … (history entries already
        // carry the structured Verified mark, so they're skipped). Gated on the
        // render OPTION, never a display toggle, so exports can't carry it.
        if (opts?.readerMode && !isHistory) html += itemProvenanceHtml(item, cv.display.locale);
        if (isHistory) html = withRorLink(html, item, cv.display.locale);
        // The entry's own link, appended AFTER the ROR pass for the same reason
        // the verified clause is: `withRorLink` locates the institution name by
        // `lastIndexOf` over the whole accumulated html, and must not scan text
        // this added. (A structured history entry never reaches here — it
        // returned its two-line record above, link included.)
        html += entryUrlHtml(item);
        // ATS only: the verified clause as plain text (the badge family is hidden
        // there) — appended AFTER the ROR link, whose `lastIndexOf` lookup of the
        // institution name would otherwise wrap the name INSIDE the clause.
        html += verifiedPlainHtml(item, cv.display);
        // Opt-in FORRT/FReD replication evidence under the entry.
        if (cv.display.showReplications) html += replicationsHtml(item, cv.display.locale);
        // Public-page-only: a no-JS Cite/Abstract/Full-text affordance per work.
        if (publicExtras) html += itemToolsHtml(item, opts!.slug!, cv.display.locale);
        return { item, html };
      }),
    };
  });
}

export function renderCvHtml(cv: CanonicalCv, opts?: RenderOpts): string {
  const rendered = buildRenderedSections(cv, opts);
  const template = getTemplate(cv.display.template);
  const theme = resolveTheme(cv.display);
  return template.render(cv, rendered, theme, opts);
}

export const htmlRenderer: Renderer = {
  format: "html",
  async render({ cv, opts }: RenderInput): Promise<RenderResult> {
    await warmCitations(cv, "html");
    const html = renderCvHtml(cv, opts);
    return {
      format: "html",
      mimeType: "text/html; charset=utf-8",
      filename: `${cvSlug(cv.owner.displayName)}-cv.html`,
      html,
      text: html,
    };
  },
};
