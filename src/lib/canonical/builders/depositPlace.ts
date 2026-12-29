/** Where a dataset or software deposit was, and is, on show in the owner's CV. */

import { isHidden, type CanonicalCv, type CvItem, type CvSection } from "../schema";
import { isSoftwareItem } from "../softwareItem";
import type { DataciteOutput } from "@/lib/datacite/client";
import { depositDoisOf, supersededBy } from "./deposits";

type Previous = CanonicalCv | null | undefined;

/** The section a deposit goes to, by its recorded type. */
const sectionTypeOf = (it: CvItem): "software" | "datasets" =>
  isSoftwareItem(it) ? "software" : "datasets";

const isSectionHidden = (previous: Previous, type: CvSection["type"]): boolean =>
  previous?.sections.find((s) => s.type === type)?.visible === false;

/**
 * `previous` without the exclusions its views keep under Software for entries that are in
 * Datasets: they count for nothing there, and would take the entry out of the view the day
 * it goes back to Software.
 */
export function withoutLeftovers(previous: CanonicalCv): CanonicalCv {
  const idsOf = (type: CvSection["type"]) =>
    previous.sections.filter((s) => s.type === type).flatMap((s) => s.items.map((it) => it.id));
  const software = new Set(idsOf("software"));
  const elsewhere = new Set(idsOf("datasets").filter((id) => !software.has(id)));
  const clean = <T extends { display: CanonicalCv["display"] }>(view: T): T => {
    const { software: list = [], ...rest } = view.display.excludedItems ?? {};
    const kept = list.filter((id) => !elsewhere.has(id));
    if (kept.length === list.length) return view;
    const lists = kept.length > 0 ? { ...rest, software: kept } : rest;
    const excludedItems = Object.keys(lists).length > 0 ? lists : undefined;
    return { ...view, display: { ...view.display, excludedItems } };
  };
  return { ...clean(previous), presets: previous.presets.map(clean) };
}

/**
 * Whether a deposit is on show in the section the owner has for it: neither may be hidden,
 * nor the entry left out of the current view, there or in the section it is leaving (the
 * view follows it). Left out of a section it is not in says nothing.
 */
export function isDepositOnShow(previous: Previous): (it: CvItem) => boolean {
  const excluded = previous?.display.excludedItems ?? {};
  const known = new Set((previous?.sections ?? []).flatMap((s) => s.items).map((it) => it.id));
  const leftOut = new Set(
    (previous?.sections ?? []).flatMap((s) => {
      const here = new Set(excluded[s.id] ?? []);
      return s.items.filter((it) => here.has(it.id)).map((it) => it.id);
    }),
  );
  return (it) => {
    const type = sectionTypeOf(it);
    return (
      !isHidden(it) &&
      !isSectionHidden(previous, type) &&
      !leftOut.has(it.id) &&
      (known.has(it.id) || !excluded[type]?.includes(it.id))
    );
  };
}

/**
 * `entries`, where one whose new type belongs in a section the owner hid keeps the type it
 * had while it was on show in the other: it would vanish from the CV otherwise, with nobody
 * having hidden it. The type, not only the place: the migration on read files by type too.
 * It moves at the first sync after the owner shows that section.
 */
export function keepOnShow(entries: readonly CvItem[], previous: Previous): CvItem[] {
  return entries.map((it) => {
    const type = sectionTypeOf(it);
    if (isHidden(it) || !isSectionHidden(previous, type)) return it;
    const from = previous?.sections.find(
      (s) => s.type === (type === "software" ? "datasets" : "software"),
    );
    if (!from?.visible) return it;
    const ids = new Set([it.id, ...(it.meta.replaces ?? [])]);
    const was = from.items.find((old) => ids.has(old.id) && !isHidden(old));
    return was ? { ...it, meta: { ...it.meta, type: was.meta.type } } : it;
  });
}

/**
 * The previous entries on show whose deposit `entries` list only out of sight: on a CV that
 * had it twice, the owner may have hidden either. They stay, as when their section has no
 * other entry and is carried over whole.
 */
export function stillOnShow(
  entries: readonly CvItem[],
  datacite: readonly DataciteOutput[],
  previous: Previous,
): CvItem[] {
  const isOnShow = isDepositOnShow(previous);
  const isSuperseded = supersededBy(entries, datacite, isOnShow);
  const doisOf = depositDoisOf(datacite);
  const doisIn = (of: readonly CvItem[]) => new Set(of.flatMap((it) => [...doisOf(it)]));
  const listed = doisIn(entries);
  const shown = doisIn(entries.filter(isOnShow));
  return (previous?.sections ?? [])
    .flatMap((s) => s.items)
    .filter((it) => {
      const doi = (it.meta.doi ?? "").toLowerCase();
      return (
        it.id.startsWith("dataset:") &&
        listed.has(doi) &&
        !shown.has(doi) &&
        isOnShow(it) &&
        !isSuperseded(it)
      );
    });
}
