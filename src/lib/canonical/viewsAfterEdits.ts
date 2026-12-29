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

const idsIn = (cv: CanonicalCv, type: CvSection["type"]): Set<string> =>
  new Set(cv.sections.filter((s) => s.type === type).flatMap((s) => s.items.map((it) => it.id)));

type Place = `${string}/${string}`;

/** Each entry with the section it is in. */
const placesIn = (cv: CanonicalCv): Set<Place> =>
  new Set(cv.sections.flatMap((s) => s.items.map((it): Place => `${s.id}/${it.id}`)));

/** What `from` leaves out at `places`, added to `excluded`. */
function withThose(excluded: Excluded, from: Excluded, places: ReadonlySet<Place>): Excluded {
  return Object.entries(from ?? {}).reduce<Excluded>((map, [key, list]) => {
    const extra = list.filter((id) => places.has(`${key}/${id}`) && !map?.[key]?.includes(id));
    return extra.length > 0 ? { ...map, [key]: [...(map?.[key] ?? []), ...extra] } : map;
  }, excluded);
}

/** `cv` with its exclusions following what was in section `from` of `edited` and is now in `to`. */
function followMoves(
  cv: CanonicalCv,
  edited: CanonicalCv,
  from: "datasets" | "software",
  to: "datasets" | "software",
): CanonicalCv {
  const were = idsIn(edited, from);
  return moveExclusions(
    cv,
    from,
    to,
    [...idsIn(cv, to)].filter((id) => were.has(id)),
  );
}

/**
 * `merged` (the sync's result with the owner's edits) with what its views, the current one
 * and the presets, leave out. The sync never leaves anything out by itself: it only makes
 * the exclusions follow the entries it moves or replaces. So a view the owner did not change
 * takes the sync's, and one they changed takes theirs through the very same steps, as if the
 * sync had started from it. So does an entry only their edits keep where it is: the sync
 * knows nothing of it there.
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
  const presetIn = (cv: CanonicalCv | null, id: string) => cv?.presets.find((p) => p.id === id);
  const own = withoutLeftovers(edited);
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
  const followed = followDepositsInViews(moved, own, []);
  const inSync = placesIn(built);
  const onlyTheirs = new Set([...placesIn(merged)].filter((place) => !inSync.has(place)));
  const settled = (
    before: View | null | undefined,
    now: View | undefined,
    sync: View | undefined,
    after: View | undefined,
  ): Excluded => {
    const isTheirs = !!now && (!before || !sync || !same(excludedIn(before), excludedIn(now)));
    return isTheirs
      ? excludedIn(after)
      : withThose(excludedIn(sync), excludedIn(after), onlyTheirs);
  };
  const settledPreset = (p: Preset): Preset => {
    const before = presetIn(base, p.id);
    const now = presetIn(edited, p.id);
    const sync = presetIn(built, p.id);
    const view = withExcluded(p, settled(before, now, sync, presetIn(followed, p.id)));
    if (!before || !now || !sync) return view;
    const { sectionVisibility, sectionOrder } = before;
    return {
      ...view,
      ...(same(sectionVisibility, now.sectionVisibility) && {
        sectionVisibility: sync.sectionVisibility,
      }),
      ...(same(sectionOrder, now.sectionOrder) && { sectionOrder: sync.sectionOrder }),
    };
  };
  return {
    ...withExcluded(merged, settled(base, edited, built, followed)),
    presets: merged.presets.map(settledPreset),
  };
}
