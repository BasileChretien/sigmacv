import { withoutLeftovers } from "./builders/depositPlace";
import { followDepositsInViews } from "./depositViews";
import { moveExclusions } from "./moveSectionViewState";
import type { CanonicalCv, CvSection } from "./schema";

type Excluded = CanonicalCv["display"]["excludedItems"];
type View = { display: CanonicalCv["display"] };

const excludedIn = (view: View | null | undefined): Excluded => view?.display.excludedItems;
const withExcluded = <T extends View>(view: T, excludedItems: Excluded): T => ({
  ...view,
  display: { ...view.display, excludedItems },
});

const idsIn = (cv: CanonicalCv, type: CvSection["type"]): Set<string> =>
  new Set(cv.sections.filter((s) => s.type === type).flatMap((s) => s.items.map((it) => it.id)));

/** What `from` leaves out among `ids`, added to `excluded`. */
function withThose(excluded: Excluded, from: Excluded, ids: ReadonlySet<string>): Excluded {
  return Object.entries(from ?? {}).reduce<Excluded>((map, [key, list]) => {
    const extra = list.filter((id) => ids.has(id) && !map?.[key]?.includes(id));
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
 * sync had started from it. So does an entry only their edits keep: the sync knows nothing
 * of it.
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
  const inSync = new Set(built.sections.flatMap((s) => s.items.map((it) => it.id)));
  const onlyTheirs = new Set(
    merged.sections.flatMap((s) => s.items.map((it) => it.id)).filter((id) => !inSync.has(id)),
  );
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
  return {
    ...withExcluded(merged, settled(base, edited, built, followed)),
    presets: merged.presets.map((p) =>
      withExcluded(
        p,
        settled(
          presetIn(base, p.id),
          presetIn(edited, p.id),
          presetIn(built, p.id),
          presetIn(followed, p.id),
        ),
      ),
    ),
  };
}
