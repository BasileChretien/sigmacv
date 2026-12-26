import { sortByOrder } from "./curation/shared";
import type { CanonicalCv, CvItem, CvSection } from "./schema";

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

const doiOf = (it: CvItem): string => (it.csl?.DOI ?? it.meta.doi ?? "").toLowerCase();

/** The entries of a document, found by id, else by DOI: OpenAlex sometimes gives a
 *  work a new id. */
function finder(cv: CanonicalCv | null): (it: CvItem) => CvItem | undefined {
  const items = (cv?.sections ?? []).flatMap((s) => s.items);
  const byId = new Map(items.map((it) => [it.id, it]));
  const works = items.filter((it) => it.csl && doiOf(it) !== "");
  const byDoi = new Map(works.map((it) => [doiOf(it), it]));
  return (it) => byId.get(it.id) ?? (it.csl ? byDoi.get(doiOf(it)) : undefined);
}

const keysOf = (rows: readonly { id: string; order: number }[]): string[] =>
  sortByOrder(rows).map((r) => r.id);

/** `built`, with what the owner changed between `base` and `edited` applied to it.
 *  `built` itself when they changed nothing. `base` is null when the sync found no
 *  document to start from: then all that `edited` holds is the owner's. */
export function mergeOwnerEdits(
  base: CanonicalCv | null,
  edited: CanonicalCv,
  built: CanonicalCv,
): CanonicalCv {
  if (same(base, edited)) return built;
  const inBase = finder(base);
  const inEdited = finder(edited);
  const baseSections = new Map((base?.sections ?? []).map((s) => [s.id, s]));
  const editedSections = new Map(edited.sections.map((s) => [s.id, s]));
  const builtIds = new Set(built.sections.flatMap((s) => s.items.map((it) => it.id)));

  const mergeItems = (section: CvSection): CvItem[] => {
    const before = baseSections.get(section.id)?.items ?? [];
    const now = editedSections.get(section.id)?.items ?? [];
    const rows = sortByOrder(section.items).flatMap((it): Placed<CvItem>[] => {
      const from = inBase(it);
      const own = inEdited(it);
      if (!own) return from ? [] : [{ key: it.id, value: it }]; // removed by the owner, or new
      const value = { ...(mergeValue(from, own, it) as CvItem), order: it.order };
      return [{ key: own.id, value }];
    });
    const taken = new Set(rows.map((r) => r.key));
    // In neither of the others: the owner added it. In `base` only: its source withdrew it.
    const added = now
      .filter((it) => !taken.has(it.id) && !builtIds.has(it.id) && !inBase(it))
      .map((it) => ({ key: it.id, value: it }));
    return arrange(rows, added, keysOf(before), keysOf(now));
  };

  const rows = sortByOrder(built.sections).flatMap((s): Placed<CvSection>[] => {
    const from = baseSections.get(s.id);
    const own = editedSections.get(s.id);
    if (!own) return from ? [] : [{ key: s.id, value: { ...s, items: mergeItems(s) } }];
    const value = mergeValue(from, own, s) as CvSection;
    return [{ key: s.id, value: { ...value, items: mergeItems(s), order: s.order } }];
  });
  const kept = new Set(rows.map((r) => r.key));
  const added = edited.sections
    .filter((s) => !kept.has(s.id) && !baseSections.has(s.id))
    .map((s) => ({ key: s.id, value: s }));

  return {
    ...(mergeValue(base, edited, built) as CanonicalCv),
    sections: arrange(rows, added, keysOf(base?.sections ?? []), keysOf(edited.sections)),
  };
}
