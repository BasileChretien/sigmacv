import { isHidden, type CanonicalCv, type CvItem } from "./schema";

type Excluded = CanonicalCv["display"]["excludedItems"];
type View = { display: CanonicalCv["display"] };

/** The entries of one version of the CV, and where they are. */
interface Version {
  items: ReadonlyMap<string, CvItem>;
  sectionOf: ReadonlyMap<string, string>;
}

function versionOf(cv: CanonicalCv | null): Version {
  const rows = (cv?.sections ?? []).flatMap((s) => s.items.map((it) => ({ it, sectionId: s.id })));
  return {
    items: new Map(rows.map(({ it }) => [it.id, it])),
    sectionOf: new Map(rows.map(({ it, sectionId }) => [it.id, sectionId])),
  };
}

/** Whether a view leaves an entry out: only the list of the section it is in counts. */
const isOut = (excluded: Excluded, { sectionOf }: Version, id: string): boolean =>
  !!excluded?.[sectionOf.get(id) ?? ""]?.includes(id);

interface Versions {
  base: Version;
  edited: Version;
  built: Version;
  merged: Version;
  /** The entry of the owner's each one of the sync's stands for. */
  origins: ReadonlyMap<string, CvItem>;
}

/** The entries of the owner's that `it` stands for: itself, or those it replaced. */
function ownersOf(it: CvItem, { edited, built, origins }: Versions): CvItem[] {
  const same = edited.items.get(it.id);
  if (same) return [same];
  const ids = new Set([origins.get(it.id)?.id ?? "", ...(it.meta.replaces ?? [])]);
  return [...ids].flatMap((id) => (built.items.has(id) ? [] : (edited.items.get(id) ?? [])));
}

/**
 * `view` leaving out what the owner's version of it did where they changed it, entry by
 * entry, and what the sync's did elsewhere. A list is not one value: the sync may have
 * moved an entry to another section, or replaced it. One that replaced several is on show
 * while the owner shows any.
 */
function mergeView<T extends View>(
  view: T,
  versions: Versions,
  base: View | undefined,
  edited: View | undefined,
  built: View | undefined,
): T {
  if (!edited) return view;
  const [was, now, sync] = [base, edited, built].map((v) => v?.display.excludedItems);
  const nowOut = (it: CvItem) => isOut(now, versions.edited, it.id);
  const isChanged = (it: CvItem) =>
    !base || !versions.base.items.has(it.id) || isOut(was, versions.base, it.id) !== nowOut(it);

  const raw = view.display.excludedItems;
  const { items, sectionOf } = versions.merged;
  const rows = [...items.values()].map((it) => ({ it, owners: ownersOf(it, versions) }));
  const isLeftOut = ({ it, owners }: (typeof rows)[number]): boolean => {
    if (owners.length === 0) return isOut(raw, versions.merged, it.id);
    // One the sync does not have is on the CV as the owner's.
    const isTheirs = owners.some(isChanged) || !versions.built.items.has(it.id);
    if (!isTheirs) return isOut(sync, versions.built, it.id);
    const shown = owners.filter((own) => !isHidden(own));
    return (shown.length > 0 ? shown : owners).every(nowOut);
  };
  const replaced = new Set(rows.flatMap(({ owners }) => owners.map((own) => own.id)));
  // What the lists say of anything else stays: an entry that is not on the CV for now, or
  // one that the sync still names under a section it is not in.
  const isOther = (key: string, id: string) =>
    items.has(id) ? sectionOf.get(id) !== key && !!sync?.[key]?.includes(id) : !replaced.has(id);
  const lists = new Map(
    Object.entries(raw ?? {}).map(([key, ids]) => [key, ids.filter((id) => isOther(key, id))]),
  );
  for (const { it } of rows.filter(isLeftOut)) {
    const key = sectionOf.get(it.id)!;
    lists.set(key, [...(lists.get(key) ?? []), it.id]);
  }
  const rest = [...lists].filter(([, ids]) => ids.length > 0);
  const excludedItems = rest.length > 0 ? Object.fromEntries(rest) : undefined;
  return { ...view, display: { ...view.display, excludedItems } };
}

/**
 * `merged`, whose lists were merged one by one, with what its views (the current one and
 * the presets) leave out merged entry by entry (see {@link mergeView}).
 */
export function mergeExclusions(
  merged: CanonicalCv,
  base: CanonicalCv | null,
  edited: CanonicalCv,
  built: CanonicalCv,
  origins: ReadonlyMap<string, CvItem>,
): CanonicalCv {
  const versions: Versions = {
    base: versionOf(base),
    edited: versionOf(edited),
    built: versionOf(built),
    merged: versionOf(merged),
    origins,
  };
  const presetIn = (cv: CanonicalCv | null, id: string) => cv?.presets.find((p) => p.id === id);
  return {
    ...mergeView(merged, versions, base ?? undefined, edited, built),
    presets: merged.presets.map((p) =>
      mergeView(p, versions, presetIn(base, p.id), presetIn(edited, p.id), presetIn(built, p.id)),
    ),
  };
}
