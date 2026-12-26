import { sortByOrder } from "./curation/shared";
import { MAX_CV_SECTIONS, type CanonicalCv, type CvItem, type CvSection } from "./schema";

/**
 * A sync starts from the document as it was, asks the sources for seconds, and
 * writes a whole new document. What the owner changed in the meantime is in
 * neither, so it is merged in: three versions, the one the sync started from
 * (`base`), the owner's now (`edited`) and the sync's (`built`). A value the
 * owner changed wins; every other value is the sync's.
 *
 * Pure and free of server code: the server merges what was saved during the
 * sync, the editor what is on screen and not saved yet.
 */

type Fields = Record<string, unknown>;

const isFields = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Equal as JSON: key order does not count, and an undefined key is an absent one. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => same(v, b[i]));
  }
  if (!isFields(a) || !isFields(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]));
}

/** Field by field down to the first value that is not an object. A list is one value. */
function mergeValue(base: unknown, edited: unknown, built: unknown): unknown {
  if (same(base, edited)) return built;
  if (!isFields(edited) || !isFields(built)) return edited;
  const from = isFields(base) ? base : {};
  const out: Fields = {};
  for (const key of new Set([...Object.keys(built), ...Object.keys(edited)])) {
    const value = mergeValue(from[key], edited[key], built[key]);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** An entry in the merged list, by the key its counterpart has in the owner's one. */
interface Placed<T> {
  key: string;
  value: T;
}

/** `rows` with each extra put right after the row it followed in `reference`. */
function insertAfter<T>(
  rows: readonly Placed<T>[],
  extras: readonly Placed<T>[],
  reference: readonly string[],
): Placed<T>[] {
  const extraByKey = new Map(extras.map((e) => [e.key, e]));
  let out = [...rows];
  let at = -1;
  for (const key of reference) {
    const extra = extraByKey.get(key);
    if (extra) {
      at += 1;
      out = [...out.slice(0, at), extra, ...out.slice(at)];
    } else {
      const index = out.findIndex((r) => r.key === key);
      if (index >= 0) at = index;
    }
  }
  return out;
}

/**
 * The merged list in order. `rows` come in the sync's order, `added` are the
 * owner's own. The sync's order stands unless the owner moved something, in
 * which case theirs does, with what only the sync has at the end, as in any sync.
 */
function arrange<T extends { order: number }>(
  rows: readonly Placed<T>[],
  added: readonly Placed<T>[],
  baseKeys: readonly string[],
  editedKeys: readonly string[],
): T[] {
  const inBoth = (keys: readonly string[], others: readonly string[]) => {
    const set = new Set(others);
    return keys.filter((k) => set.has(k));
  };
  const moved = !same(inBoth(baseKeys, editedKeys), inBoth(editedKeys, baseKeys));
  let out: Placed<T>[];
  if (moved) {
    const byKey = new Map([...rows, ...added].map((r) => [r.key, r]));
    const own = editedKeys.flatMap((k) => byKey.get(k) ?? []);
    const ownKeys = new Set(editedKeys);
    out = [...own, ...rows.filter((r) => !ownKeys.has(r.key))];
  } else if (added.length > 0) {
    out = insertAfter(rows, added, editedKeys);
  } else {
    return rows.map((r) => r.value);
  }
  return out.map((r, order) => ({ ...r.value, order }));
}

const doiOf = (it: CvItem): string =>
  it.csl ? (it.csl.DOI ?? it.meta.doi ?? "").toLowerCase() : "";

const itemsById = (cv: CanonicalCv | null): Map<string, CvItem> =>
  new Map((cv?.sections ?? []).flatMap((s) => s.items).map((it) => [it.id, it]));

/**
 * For each entry of `built`, by id, the entry of `base` it comes from. OpenAlex
 * sometimes gives a work a new id: an entry in neither other version then stands for
 * one with its DOI that the sync no longer has. One for one: entries may share a DOI,
 * and of those the one the owner still shows comes first, one they deleted last.
 */
function originsOf(
  base: ReadonlyMap<string, CvItem>,
  edited: ReadonlyMap<string, CvItem>,
  built: ReadonlyMap<string, CvItem>,
): Map<string, CvItem> {
  const origins = new Map<string, CvItem>();
  const rank = ({ id }: CvItem) => {
    const own = edited.get(id);
    if (!own) return 2;
    return own.included && !own.notMine ? 0 : 1;
  };
  let gone = [...base.values()]
    .filter((it) => !built.has(it.id) && doiOf(it) !== "")
    .sort((a, b) => rank(a) - rank(b));
  for (const it of built.values()) {
    const isNew = !base.has(it.id) && !edited.has(it.id);
    const from =
      base.get(it.id) ?? (isNew ? gone.find((old) => doiOf(old) === doiOf(it)) : undefined);
    if (!from) continue;
    origins.set(it.id, from);
    gone = gone.filter((old) => old !== from);
  }
  return origins;
}

const keysOf = (rows: readonly { id: string; order: number }[]): string[] =>
  sortByOrder(rows).map((r) => r.id);

/** The sections of `built` that stay: not one the owner removed, nor a new one there
 *  is no room for beside theirs. */
function keptSections(
  base: ReadonlyMap<string, CvSection>,
  edited: ReadonlyMap<string, CvSection>,
  built: CanonicalCv,
): CvSection[] {
  let room = MAX_CV_SECTIONS - edited.size;
  return sortByOrder(built.sections).filter((s) => {
    if (edited.has(s.id)) return true;
    if (base.has(s.id)) return false;
    room -= 1;
    return room >= 0;
  });
}

/** `built`, with what the owner changed between `base` and `edited` applied to it.
 *  `built` itself when they changed nothing. `base` is null when the sync found no
 *  document to start from: then all that `edited` holds is the owner's. */
export function mergeOwnerEdits(
  base: CanonicalCv | null,
  edited: CanonicalCv,
  built: CanonicalCv,
): CanonicalCv {
  if (same(base, edited)) return built;
  const baseSections = new Map((base?.sections ?? []).map((s) => [s.id, s]));
  const editedSections = new Map(edited.sections.map((s) => [s.id, s]));
  const baseItems = itemsById(base);
  const editedItems = itemsById(edited);
  const origins = originsOf(baseItems, editedItems, itemsById(built));
  const kept = keptSections(baseSections, editedSections, built);

  const ownOf = (it: CvItem) => editedItems.get(origins.get(it.id)?.id ?? it.id);
  // The owner's entries the merge gives a place through the sync's version of them.
  const placed = new Set(kept.flatMap((s) => s.items).flatMap((it) => ownOf(it)?.id ?? []));
  const stillBuilt = new Set([...origins.values()].map((it) => it.id));
  // Of the others, one in `base` that the sync does not have was withdrawn by its source.
  const isLeft = (it: CvItem) =>
    !placed.has(it.id) && (!baseItems.has(it.id) || stillBuilt.has(it.id));

  const mergeItems = (id: string, fromSync: readonly CvItem[]): CvItem[] => {
    const now = editedSections.get(id)?.items ?? [];
    const rows = sortByOrder(fromSync).flatMap((it): Placed<CvItem>[] => {
      const from = origins.get(it.id);
      const own = ownOf(it);
      if (!own) return from ? [] : [{ key: it.id, value: it }]; // removed by the owner, or new
      const value = { ...(mergeValue(from, own, it) as CvItem), order: it.order };
      return [{ key: own.id, value }];
    });
    const added = now.filter(isLeft).map((it) => ({ key: it.id, value: it }));
    return arrange(rows, added, keysOf(baseSections.get(id)?.items ?? []), keysOf(now));
  };

  const rows = kept.map((s): Placed<CvSection> => {
    const own = editedSections.get(s.id);
    const value = own ? (mergeValue(baseSections.get(s.id), own, s) as CvSection) : s;
    return { key: s.id, value: { ...value, items: mergeItems(s.id, s.items), order: s.order } };
  });
  const keptIds = new Set(kept.map((s) => s.id));
  // One the sync left out, because it emptied it, stays for what the owner added to it.
  const added = edited.sections
    .filter((s) => !keptIds.has(s.id))
    .map((s) => ({ key: s.id, value: { ...s, items: mergeItems(s.id, []) } }))
    .filter((r) => !baseSections.has(r.key) || r.value.items.length > 0);

  return {
    ...(mergeValue(base, edited, built) as CanonicalCv),
    sections: arrange(rows, added, keysOf(base?.sections ?? []), keysOf(edited.sections)),
  };
}

/** A document the editor sent to the server, with the version it was stored under. */
export interface SentCv {
  cv: CanonicalCv;
  version?: string;
}

/**
 * A sync's answer with what the owner changed after the stored document it already
 * includes, `mergedFrom`. `sent` is what the server may have held since the sync
 * started, oldest first. When none of it is that document (another tab saved, or
 * the first one is still there), all of it is applied in turn.
 */
export function withLaterEdits(
  answer: CanonicalCv,
  mergedFrom: string | null | undefined,
  sent: readonly SentCv[],
  onScreen: CanonicalCv,
): CanonicalCv {
  const seen = sent.findLastIndex((s) => s.version !== undefined && s.version === mergedFrom);
  const versions = [...sent.slice(Math.max(0, seen)).map((s) => s.cv), onScreen];
  return versions
    .slice(1)
    .reduce((cv, version, i) => mergeOwnerEdits(versions[i]!, version, cv), answer);
}
