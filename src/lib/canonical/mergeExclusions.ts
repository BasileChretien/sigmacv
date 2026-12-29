import type { CanonicalCv, CvItem } from "./schema";

type Excluded = CanonicalCv["display"]["excludedItems"];

const idsIn = (excluded: Excluded): Set<string> => new Set(Object.values(excluded ?? {}).flat());

/** Where an entry of the owner's is in the merged CV, under the id it has there. */
type Locate = (id: string) => { id: string; sectionId: string } | undefined;

/**
 * What one view leaves out: the sync's lists, with the entries the owner left out or showed
 * again meanwhile. Entry by entry, not list by list: the sync may have moved one to another
 * section, or replaced it.
 */
function mergeOne(
  base: Excluded,
  edited: Excluded,
  built: Excluded,
  isTheirs: (id: string) => boolean,
  locate: Locate,
): Excluded {
  const before = idsIn(base);
  const now = idsIn(edited);
  // One no longer on their CV was not shown again: it is gone, or was replaced.
  const shown = [...before].filter((id) => !now.has(id) && isTheirs(id));
  const leftOut = Object.entries(edited ?? {}).flatMap(([sectionId, ids]) =>
    ids.filter((id) => !before.has(id)).map((id) => locate(id) ?? { id, sectionId }),
  );
  if (shown.length === 0 && leftOut.length === 0) return built;
  const settled = new Set([
    ...shown.flatMap((id) => [id, locate(id)?.id ?? id]),
    ...leftOut.map(({ id }) => id),
  ]);
  const lists = new Map(
    Object.entries(built ?? {}).map(([key, ids]) => [key, ids.filter((id) => !settled.has(id))]),
  );
  for (const { id, sectionId } of leftOut) {
    lists.set(sectionId, [...(lists.get(sectionId) ?? []), id]);
  }
  const rest = [...lists].filter(([, ids]) => ids.length > 0);
  return rest.length > 0 ? Object.fromEntries(rest) : undefined;
}

/**
 * `merged` with what its views (the current one and the presets) leave out merged entry by
 * entry. `origins` is the entry of the owner's that each one of the sync's stands for.
 */
export function mergeExclusions(
  merged: CanonicalCv,
  base: CanonicalCv | null,
  edited: CanonicalCv,
  built: CanonicalCv,
  origins: ReadonlyMap<string, CvItem>,
): CanonicalCv {
  const placeOf = new Map(
    merged.sections.flatMap((s) =>
      s.items.map((it) => [it.id, { id: it.id, sectionId: s.id }] as const),
    ),
  );
  const successorOf = new Map([...origins].map(([id, from]) => [from.id, id]));
  const locate: Locate = (id) => placeOf.get(id) ?? placeOf.get(successorOf.get(id) ?? "");
  const theirs = new Set(edited.sections.flatMap((s) => s.items).map((it) => it.id));
  const follow = <T extends { display: CanonicalCv["display"] }>(
    view: T,
    versions: readonly ({ display: CanonicalCv["display"] } | null | undefined)[],
  ): T => {
    const [from, own, sync] = versions.map((v) => v?.display.excludedItems);
    const excludedItems = mergeOne(from, own, sync, (id) => theirs.has(id), locate);
    return { ...view, display: { ...view.display, excludedItems } };
  };
  const presetIn = (cv: CanonicalCv | null, id: string) => cv?.presets.find((p) => p.id === id);
  return {
    ...follow(merged, [base, edited, built]),
    presets: merged.presets.map((p) =>
      follow(p, [presetIn(base, p.id), presetIn(edited, p.id), presetIn(built, p.id)]),
    ),
  };
}
