import { depositDoisOf } from "@/lib/canonical/build";
import { isHidden, type CanonicalCv, type CvItem } from "@/lib/canonical/schema";
import type { DataciteOutput } from "@/lib/datacite/client";

type Excluded = CanonicalCv["display"]["excludedItems"];

/** A deposit entry of the CV, with those of the previous CV it stands for from now on. */
interface Replacement {
  id: string;
  sectionId: string;
  isNew: boolean;
  replaced: readonly { id: string; sectionId: string; isShown: boolean }[];
}

const isDeposit = (it: CvItem): boolean => it.id.startsWith("dataset:");

const depositsOf = (cv: CanonicalCv) =>
  cv.sections.flatMap((s) =>
    s.items.filter(isDeposit).map((it) => ({ it, sectionId: s.id, visible: s.visible })),
  );

function replacementsOf(
  cv: CanonicalCv,
  previous: CanonicalCv,
  datacite: readonly DataciteOutput[],
): Replacement[] {
  const now = depositsOf(cv);
  const before = depositsOf(previous);
  const nowIds = new Set(now.map(({ it }) => it.id));
  const beforeIds = new Set(before.map(({ it }) => it.id));
  const gone = before.filter(({ it }) => !nowIds.has(it.id));
  if (gone.length === 0) return [];
  const doisOf = depositDoisOf(datacite);
  return now.flatMap(({ it, sectionId }) => {
    const dois = doisOf(it);
    const replaced = gone
      .filter(
        (old) =>
          it.meta.replaces?.includes(old.it.id) || dois.has((old.it.meta.doi ?? "").toLowerCase()),
      )
      .map((old) => ({ id: old.it.id, sectionId: old.sectionId, isShown: !isHidden(old.it) }));
    return replaced.length > 0
      ? [{ id: it.id, sectionId, isNew: !beforeIds.has(it.id), replaced }]
      : [];
  });
}

/** `excluded` without `ids`; `undefined` once it leaves out nothing. */
function withoutIds(excluded: Excluded, ids: ReadonlySet<string>): Excluded {
  const rest = Object.entries(excluded ?? {})
    .map(([key, list]) => [key, list.filter((id) => !ids.has(id))] as const)
    .filter(([, list]) => list.length > 0);
  return rest.length > 0 ? Object.fromEntries(rest) : undefined;
}

/**
 * `excluded` (what one view leaves out), following the replacements. Itself if none apply.
 * An entry is left out by the list of the section it is in: one that is gone by the list in
 * `before` (the view in the previous CV), as the build may have moved it first. The ids of the entries that are
 * gone go too: one that comes back would be left out again, whatever the owner did since.
 */
function follow(
  excluded: Excluded,
  before: Excluded,
  replacements: readonly Replacement[],
  isSectionShown: (sectionId: string) => boolean,
): Excluded {
  const wasOut = (old: { id: string; sectionId: string }) =>
    !!before?.[old.sectionId]?.includes(old.id);
  const listed = new Set(Object.values(excluded ?? {}).flat());
  return replacements.reduce<Excluded>((map, { id, sectionId, isNew, replaced }) => {
    const wasShown = replaced.some(
      (old) => old.isShown && !wasOut(old) && isSectionShown(old.sectionId),
    );
    const isLeftOut = isNew
      ? !wasShown && replaced.some(wasOut)
      : !wasShown && !!excluded?.[sectionId]?.includes(id);
    const settled = [id, ...replaced.map((old) => old.id)];
    if (!isLeftOut && !settled.some((one) => listed.has(one))) return map;
    const rest = withoutIds(map, new Set(settled));
    return isLeftOut ? { ...rest, [sectionId]: [...(rest?.[sectionId] ?? []), id] } : rest;
  }, excluded);
}

/**
 * `cv` with what its views (the current one and the saved presets) leave out following the
 * deposits whose entry was replaced since `previous`: views name entries by id, and one
 * deposit may have had two. A view that showed the deposit, through either, still does,
 * and one that left out its entry does not start to show it. A view that hides a whole
 * section hides what is there now. Run it last, once it is settled
 * which entries stay (`keepItemsOfFailedSources`). `cv` itself when nothing changes.
 */
export function followDepositsInViews(
  cv: CanonicalCv,
  previous: CanonicalCv | null | undefined,
  datacite: readonly DataciteOutput[],
): CanonicalCv {
  const replacements = previous ? replacementsOf(cv, previous, datacite) : [];
  if (!previous || replacements.length === 0) return cv;
  const followed = <T extends { display: CanonicalCv["display"] }>(
    view: T,
    before: { display: CanonicalCv["display"] },
    isSectionShown: (sectionId: string) => boolean,
  ): T => {
    const excludedItems = follow(
      view.display.excludedItems,
      before.display.excludedItems,
      replacements,
      isSectionShown,
    );
    return excludedItems === view.display.excludedItems
      ? view
      : { ...view, display: { ...view.display, excludedItems } };
  };
  const hidden = new Set(previous.sections.filter((s) => !s.visible).map((s) => s.id));
  return {
    ...followed(cv, previous, (id) => !hidden.has(id)),
    presets: cv.presets.map((p) =>
      followed(
        p,
        previous.presets.find((old) => old.id === p.id) ?? p,
        (id) => p.sectionVisibility[id] ?? !hidden.has(id),
      ),
    ),
  };
}
