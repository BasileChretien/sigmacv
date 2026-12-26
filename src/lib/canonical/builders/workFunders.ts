/** The funders OpenAlex records on a work. */

import type { CvItem } from "../schema";
import { shortId, type OpenAlexWork } from "@/lib/openalex/types";

const MAX_WORK_FUNDERS = 20;
const MAX_FUNDER_NAME = 1000;
const MAX_FUNDER_AWARD = 500;

/**
 * Canonical URL form of an OpenAlex funder id ("https://openalex.org/F4320332161")
 * from either the URL form OpenAlex returns or a bare "F…" id; undefined for
 * anything else (a FundRef DOI, an empty string) — an identifier is never
 * invented from a shape we don't recognise.
 */
export function normalizeOpenAlexFunderId(raw: string | null | undefined): string | undefined {
  const short = shortId(raw);
  const m = /^F(\d+)$/i.exec(short);
  return m ? `https://openalex.org/F${m[1]}` : undefined;
}

type WorkFunder = NonNullable<CvItem["meta"]["funders"]>[number];

/** Locale-independent (code-unit) string order — deterministic on every host. */
function compareCodeUnits(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Stable order for a work's funders: by funder id, then by award number
 * (case-folded; an award-less entry sorts first). Applied BEFORE the cap so
 * the surviving 20 are the same set on every sync regardless of the order
 * OpenAlex happens to list `awards[]` in.
 */
function compareWorkFunders(a: WorkFunder, b: WorkFunder): number {
  return (
    compareCodeUnits(a.id, b.id) ||
    compareCodeUnits(a.awardId?.toLowerCase() ?? "", b.awardId?.toLowerCase() ?? "")
  );
}

/**
 * The funders acknowledged on the work (`meta.funders`): OpenAlex `awards[]`
 * reduced to funder id (canonical URL form) + display name + award number,
 * deduped by funder id + award number (case-insensitive — so two awards from
 * the same funder both survive, an exact repeat collapses), sorted by
 * (id, awardId) and only THEN bounded at {@link MAX_WORK_FUNDERS} (so the
 * survivors are deterministic across syncs); undefined when the work carries
 * no keyable award. Pure source data for the work OpenAlex returned — see the
 * schema doc for why it is stored, what a carried work keeps, and why every
 * public surface strips it.
 */
export function workFunders(work: OpenAlexWork): CvItem["meta"]["funders"] {
  const seen = new Set<string>();
  const out: WorkFunder[] = [];
  for (const a of work.awards ?? []) {
    const id = normalizeOpenAlexFunderId(a.funder_id);
    if (!id) continue;
    const name = a.funder_display_name?.trim().slice(0, MAX_FUNDER_NAME) || undefined;
    const awardId = a.funder_award_id?.trim().slice(0, MAX_FUNDER_AWARD) || undefined;
    const key = `${id}|${awardId?.toLowerCase() ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id, ...(name ? { name } : {}), ...(awardId ? { awardId } : {}) });
  }
  if (out.length === 0) return undefined;
  return [...out].sort(compareWorkFunders).slice(0, MAX_WORK_FUNDERS);
}
