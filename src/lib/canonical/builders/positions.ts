/** Positions section, and the ORCID affiliation sections built the same way (education, awards, talks, service). */

import type { CvItem, CvSection } from "../schema";
import { formatEntryLine, rederiveEntryLine } from "../entryLine";
import type { ResolvedAffiliation } from "@/lib/openalex/resolveAuthor";
import type { OrcidPosition } from "@/lib/orcid/client";
import {
  normInstitution,
  reindexItems,
  verifiedMeta,
  makeEntryItem,
  grantYears,
} from "./entryItem";

/**
 * The Positions / Education line for an ORCID entry, from the SOURCE values. The
 * builders re-derive it through {@link rederiveEntryLine} so any carried-over
 * role / institution / date override is applied; this is the no-override form.
 */
function formatPositionText(p: OrcidPosition): string {
  return formatEntryLine({
    roleTitle: p.roleTitle,
    department: p.department,
    institution: p.organization,
    startYear: p.startYear,
    endYear: p.endYear,
  });
}

/** Re-derive an entry's line from its effective meta (applying carried
 *  role/institution/date overrides); falls back to the built line when the item
 *  has no institution (so non-entry items pass through untouched). */
function withDerivedLine(item: CvItem): CvItem {
  const line = rederiveEntryLine(item);
  return line === undefined ? item : { ...item, displayText: line };
}

/** "present"/current positions first, then by start year descending. */
function positionRecency(start?: number, end?: number): number {
  return (end ?? 9999) * 10000 + (start ?? 0);
}

/**
 * Positions / employment. Primary source: ORCID employments (role + dates).
 * OpenAlex affiliations fill in institutions ORCID doesn't list. The user's own
 * manually-added positions are always carried over.
 */
export function buildPositionsSection(
  employments: OrcidPosition[],
  affiliations: ResolvedAffiliation[],
  prevItems: Map<string, CvItem>,
  manual: CvItem[],
  now: string,
): CvSection | null {
  const items: CvItem[] = [];
  const seen = new Set<string>();
  let rank = 0;

  const sortedEmp = [...employments].sort(
    (a, b) => positionRecency(b.startYear, b.endYear) - positionRecency(a.startYear, a.endYear),
  );
  for (const e of sortedEmp) {
    seen.add(normInstitution(e.organization));
    const id = `position:orcid:${e.putCode}`;
    // The line is re-derived from the item's effective meta (role / institution /
    // date overrides), so the source `formatPositionText(e)` is just the no-override
    // form; `withDerivedLine` applies whatever the user has carried over.
    items.push(
      withDerivedLine(
        makeEntryItem(
          id,
          "orcid",
          e.putCode,
          formatPositionText(e),
          prevItems.get(id),
          rank++,
          e.startYear,
          {
            rorId: e.rorId,
            institution: e.organization,
            institutionNames: e.institutionNames,
            institutionUrl: e.institutionUrl,
            roleTitle: e.roleTitle,
            department: e.department,
            entryUrl: e.url,
            startYear: e.startYear,
            endYear: e.endYear,
            lastVerifiedAt: now,
            ...verifiedMeta(e),
          },
        ),
      ),
    );
  }
  for (const a of affiliations) {
    if (seen.has(normInstitution(a.institution))) continue;
    seen.add(normInstitution(a.institution));
    const id = `position:openalex:${normInstitution(a.institution).replace(/[^a-z0-9]+/g, "-")}`;
    // OpenAlex affiliations carry no job title; `withDerivedLine` honours a role /
    // institution / dates the user typed in (carried overrides), else the line is
    // just institution + years.
    const prev = prevItems.get(id);
    const text = formatEntryLine({
      institution: a.institution,
      startYear: a.startYear,
      endYear: a.endYear,
    });
    // OpenAlex affiliations are inferred from papers and are NOISY (they include
    // co-authors' institutions / spurious years). They default to HIDDEN, but we
    // respect a user who explicitly un-hid one (prev.included === true) so the
    // choice survives re-sync. New ones start hidden.
    const item = withDerivedLine(
      makeEntryItem(id, "openalex", "openalex", text, prev, rank++, a.startYear, {
        rorId: a.rorId,
        institution: a.institution,
        institutionNames: a.institutionNames,
        institutionUrl: a.institutionUrl,
        startYear: a.startYear,
        endYear: a.endYear,
        lastVerifiedAt: now,
      }),
    );
    items.push({ ...item, included: prev?.included ?? false });
  }
  for (const m of manual) {
    items.push({ ...m, order: prevItems.get(m.id)?.order ?? rank++ });
  }

  if (items.length === 0) return null;
  return {
    id: "positions",
    type: "positions",
    title: "Positions",
    visible: true,
    order: 2,
    items: reindexItems(items),
  };
}

/** Award/distinction text: "<award>, <org> (<year>)". */
function formatAwardText(p: OrcidPosition): string {
  const label = p.roleTitle
    ? `${p.roleTitle}${p.organization ? `, ${p.organization}` : ""}`
    : p.organization;
  const yrs = grantYears(p.startYear, p.endYear);
  return yrs ? `${label} ${yrs}` : label;
}

interface OrcidEntrySectionOpts {
  id: string;
  type: CvSection["type"];
  title: string;
  order: number;
  idPrefix: string;
  prevItems: Map<string, CvItem>;
  manual: CvItem[];
  /** Build timestamp — per-item freshness for these live (ORCID) entries. */
  now: string;
  /** Awards are points in time → "(2020)"; positions/education are ranges. */
  singleYear?: boolean;
}

/** Generic builder for ORCID-sourced entry sections (education, awards, service). */
export function buildOrcidEntrySection(
  entries: OrcidPosition[],
  opts: OrcidEntrySectionOpts,
): CvSection | null {
  const items: CvItem[] = [];
  let rank = 0;
  const sorted = [...entries].sort(
    (a, b) => positionRecency(b.startYear, b.endYear) - positionRecency(a.startYear, a.endYear),
  );
  for (const e of sorted) {
    const id = `${opts.idPrefix}:orcid:${e.putCode}`;
    const prev = opts.prevItems.get(id);
    if (opts.singleYear) {
      // Awards are points-in-time (the "role" IS the award name) — formatted as-is,
      // no structured role/dates and no line re-derive.
      items.push(
        makeEntryItem(id, "orcid", e.putCode, formatAwardText(e), prev, rank++, e.startYear, {
          rorId: e.rorId,
          institution: e.organization,
          institutionNames: e.institutionNames,
          institutionUrl: e.institutionUrl,
          entryUrl: e.url,
          lastVerifiedAt: opts.now,
          ...verifiedMeta(e),
        }),
      );
    } else {
      // Range entries (education/talks/service) carry structured, editable
      // role / institution / dates; their line is re-derived from effective meta.
      items.push(
        withDerivedLine(
          makeEntryItem(id, "orcid", e.putCode, formatPositionText(e), prev, rank++, e.startYear, {
            rorId: e.rorId,
            institution: e.organization,
            institutionNames: e.institutionNames,
            institutionUrl: e.institutionUrl,
            roleTitle: e.roleTitle,
            department: e.department,
            entryUrl: e.url,
            startYear: e.startYear,
            endYear: e.endYear,
            lastVerifiedAt: opts.now,
            ...verifiedMeta(e),
          }),
        ),
      );
    }
  }
  for (const m of opts.manual) {
    items.push({ ...m, order: opts.prevItems.get(m.id)?.order ?? rank++ });
  }
  if (items.length === 0) return null;
  return {
    id: opts.id,
    type: opts.type,
    title: opts.title,
    visible: true,
    order: opts.order,
    items: reindexItems(items),
  };
}
