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

/** `excluded` (what one view leaves out), following the replacements. Itself if none apply. */
function follow(
  excluded: Excluded,
  replacements: readonly Replacement[],
  isSectionShown: (sectionId: string) => boolean,
): Excluded {
  return replacements.reduce<Excluded>((map, { id, sectionId, isNew, replaced }) => {
    const out = new Set(Object.values(map ?? {}).flat());
    const wasShown = replaced.some(
      (old) => old.isShown && !out.has(old.id) && isSectionShown(old.sectionId),
    );
    if (isNew && !wasShown && replaced.some((old) => out.has(old.id))) {
      return { ...map, [sectionId]: [...(map?.[sectionId] ?? []), id] };
    }
    if (isNew || !wasShown || !out.has(id)) return map;
    const rest = Object.entries(map ?? {})
      .map(([key, ids]) => [key, ids.filter((other) => other !== id)] as const)
      .filter(([, ids]) => ids.length > 0);
    return rest.length > 0 ? Object.fromEntries(rest) : undefined;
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
    isSectionShown: (sectionId: string) => boolean,
  ): T => {
    const excludedItems = follow(view.display.excludedItems, replacements, isSectionShown);
    return excludedItems === view.display.excludedItems
      ? view
      : { ...view, display: { ...view.display, excludedItems } };
  };
  const hidden = new Set(previous.sections.filter((s) => !s.visible).map((s) => s.id));
  return {
    ...followed(cv, (id) => !hidden.has(id)),
    presets: cv.presets.map((p) => followed(p, (id) => p.sectionVisibility[id] ?? !hidden.has(id))),
  };
}
