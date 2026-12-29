import { withoutLeftovers } from "./builders/depositPlace";
import { followDepositsInViews } from "./depositViews";
import { moveExclusions } from "./moveSectionViewState";
import type { CanonicalCv, CvSection } from "./schema";

type Excluded = CanonicalCv["display"]["excludedItems"];
type Preset = CanonicalCv["presets"][number];
type View = { display: CanonicalCv["display"] };

const excludedIn = (view: View | null | undefined): Excluded => view?.display.excludedItems;
const withExcluded = <T extends View>(view: T, excludedItems: Excluded): T => ({
  ...view,
  display: { ...view.display, excludedItems },
});
const presetIn = (cv: CanonicalCv | null, id: string): Preset | undefined =>
  cv?.presets.find((p) => p.id === id);

const idsIn = (cv: CanonicalCv, type: CvSection["type"]): Set<string> =>
  new Set(cv.sections.filter((s) => s.type === type).flatMap((s) => s.items.map((it) => it.id)));

/** `cv` with its exclusions following what was in section `from` of `own` and is now in `to`. */
function followMoves(
  cv: CanonicalCv,
  own: CanonicalCv,
  from: "datasets" | "software",
  to: "datasets" | "software",
): CanonicalCv {
  const were = idsIn(own, from);
  return moveExclusions(
    cv,
    from,
    to,
    [...idsIn(cv, to)].filter((id) => were.has(id)),
  );
}

/** `merged` with what the views of `version` leave out, through the steps a sync applies to
 *  the exclusions of the document it starts from. */
function withViewsOf(merged: CanonicalCv, version: CanonicalCv): CanonicalCv {
  const own = withoutLeftovers(version);
  const theirs: CanonicalCv = {
    ...withExcluded(merged, excludedIn(own)),
    presets: merged.presets.map((p) => withExcluded(p, excludedIn(presetIn(own, p.id) ?? p))),
  };
  const moved = followMoves(
    followMoves(theirs, own, "datasets", "software"),
    own,
    "software",
    "datasets",
  );
  // Without DataCite's answer: two versions are one deposit here only if the sync said so.
  return followDepositsInViews(moved, own, []);
}

/** What one view leaves out: the owner's word where it changed, else the sync's. All three
 *  name the entries as the merged document does. `isKnown`: whether the sync has the entry
 *  there; `isStale`: whether the document has it in another section only. */
function mergeExcluded(
  base: Excluded,
  edited: Excluded,
  built: Excluded,
  isKnown: (sectionId: string, id: string) => boolean,
  isStale: (sectionId: string, id: string) => boolean,
): Excluded {
  const lists = [built, edited].map((excluded) => excluded ?? {});
  const kept = [...new Set(lists.flatMap(Object.keys))].map((key): [string, string[]] => {
    const isOut = (excluded: Excluded, id: string) => !!excluded?.[key]?.includes(id);
    const ids = new Set(lists.flatMap((excluded) => excluded[key] ?? []));
    const isLeftOut = (id: string) => {
      const now = isOut(edited, id);
      return now !== isOut(base, id) || !isKnown(key, id) ? now : isOut(built, id);
    };
    return [key, [...ids].filter((id) => !isStale(key, id) && isLeftOut(id))];
  });
  const filled = kept.filter(([, ids]) => ids.length > 0);
  return filled.length > 0 ? Object.fromEntries(filled) : undefined;
}

/**
 * `merged` (the sync's result with the owner's edits) with what its views, the current one
 * and the presets, leave out.
 *
 * A sync makes the exclusions follow the entries it moves or replaces. The lists the owner
 * had before and has now go through those same steps, as if the sync had started from each:
 * only then can the three be compared entry by entry. The sync's may differ from the first
 * by more than its own steps, as it also holds what another tab or device saved.
 *
 * The sync may also have given a preset the visibility and place of a section it made
 * (`moveSectionViewState`): those stay unless the owner changed that preset's.
 */
export function viewsAfterEdits(
  merged: CanonicalCv,
  base: CanonicalCv | null,
  edited: CanonicalCv,
  built: CanonicalCv,
  same: (a: unknown, b: unknown) => boolean,
): CanonicalCv {
  const before = base && withViewsOf(merged, base);
  const now = withViewsOf(merged, edited);
  const placesIn = (cv: CanonicalCv) =>
    new Map(cv.sections.map((s) => [s.id, new Set(s.items.map((it) => it.id))]));
  const inSync = placesIn(built);
  const inMerged = placesIn(merged);
  const listed = new Set([...inMerged.values()].flatMap((ids) => [...ids]));
  const inBuilt = new Set([...inSync.values()].flatMap((ids) => [...ids]));
  // An entry that is nowhere for now keeps its exclusion, and the sync's word on it counts.
  const isKnown = (key: string, id: string) =>
    !!inSync.get(key)?.has(id) || (!inBuilt.has(id) && !listed.has(id));
  const isStale = (key: string, id: string) => listed.has(id) && !inMerged.get(key)?.has(id);
  const settled = (from: Excluded, own: Excluded, sync: Excluded): Excluded =>
    mergeExcluded(from, own, sync, isKnown, isStale);

  const settledPreset = (p: Preset): Preset => {
    const own = presetIn(edited, p.id);
    const sync = presetIn(built, p.id);
    if (!own) return p;
    const after = excludedIn(presetIn(now, p.id));
    const from = presetIn(base, p.id);
    if (!from || !sync) return withExcluded(p, after);
    const view = withExcluded(
      p,
      settled(excludedIn(presetIn(before, p.id)), after, excludedIn(sync)),
    );
    return {
      ...view,
      ...(same(from.sectionVisibility, own.sectionVisibility) && {
        sectionVisibility: sync.sectionVisibility,
      }),
      ...(same(from.sectionOrder, own.sectionOrder) && { sectionOrder: sync.sectionOrder }),
    };
  };
  return {
    ...withExcluded(
      merged,
      before ? settled(excludedIn(before), excludedIn(now), excludedIn(built)) : excludedIn(now),
    ),
    presets: merged.presets.map(settledPreset),
  };
}
