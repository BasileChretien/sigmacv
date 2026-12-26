import { describe, expect, it } from "vitest";
import {
  addManualEntry,
  addSection,
  moveItemTo,
  removeItem,
  removeSection,
  renameSection,
  reorderSections,
  setItemIncluded,
  setItemNotMine,
  updateOwner,
} from "@/lib/canonical/curate";
import { mergeOwnerEdits } from "@/lib/canonical/mergeEdits";
import {
  CANONICAL_SCHEMA_VERSION,
  CanonicalCvSchema,
  type CanonicalCv,
} from "@/lib/canonical/schema";

const item = (id: string, order: number, over: Record<string, unknown> = {}) => ({
  id,
  source: "openalex",
  sourceId: id,
  authoredBySelf: true,
  selfNameVariants: [],
  included: true,
  order,
  csl: { id, type: "article-journal", title: `Title ${id}`, DOI: `10.1/${id.toLowerCase()}` },
  meta: { citedByCount: 1 },
  ...over,
});

type Item = ReturnType<typeof item>;

const section = (id: string, type: string, order: number, items: Item[]) => ({
  id,
  type,
  title: id,
  visible: true,
  order,
  items,
});

const makeCv = (items: Item[], others: ReturnType<typeof section>[] = []): CanonicalCv =>
  CanonicalCvSchema.parse({
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    id: "cv1",
    owner: { displayName: "Jane Doe", orcid: "0000-0002-1825-0097", openAlexAuthorIds: ["A1"] },
    sections: [section("publications", "publications", 0, items), ...others],
    display: {},
    provenance: { generatedAt: "2026-01-01T00:00:00.000Z", sources: ["openalex"] },
  });

const pubs = (cv: CanonicalCv) => cv.sections.find((s) => s.id === "publications")!.items;
const ids = (cv: CanonicalCv) => pubs(cv).map((it) => it.id);
const byId = (cv: CanonicalCv, id: string) => pubs(cv).find((it) => it.id === id);

const base = makeCv([item("W1", 0), item("W2", 1), item("W3", 2)]);
/** What a sync makes of `base`: fresh counts on every work, and a new one last. */
const built = makeCv(
  ["W1", "W2", "W3", "W4"].map((id, i) => item(id, i, { meta: { citedByCount: 9 } })),
);

describe("mergeOwnerEdits", () => {
  it("returns the built document itself when nothing was edited", () => {
    expect(mergeOwnerEdits(base, structuredClone(base), built)).toBe(built);
  });

  it("keeps a hidden entry and a 'not mine', with the sync's fresh data beside them", () => {
    let edited = setItemIncluded(base, "publications", "W1", false);
    edited = setItemNotMine(edited, "publications", "W2", true);
    const merged = mergeOwnerEdits(base, edited, built);
    expect(byId(merged, "W1")).toMatchObject({ included: false, meta: { citedByCount: 9 } });
    expect(byId(merged, "W2")).toMatchObject({ notMine: true });
    expect(byId(merged, "W2")!.meta.citedByCount).toBe(9);
    expect(byId(merged, "W3")).toEqual(byId(built, "W3"));
    expect(ids(merged)).toEqual(["W1", "W2", "W3", "W4"]);
  });

  it("keeps edits to the owner and the display, and what the sync found about the owner", () => {
    const edited: CanonicalCv = {
      ...updateOwner(base, { displayName: "J. Doe" }),
      display: { ...base.display, locale: "fr-FR" },
    };
    const wikidataUri = "https://www.wikidata.org/entity/Q1";
    const found = { ...built, owner: { ...built.owner, wikidataUri } };
    const merged = mergeOwnerEdits(base, edited, found);
    expect(merged.owner).toMatchObject({ displayName: "J. Doe", wikidataUri });
    expect(merged.display.locale).toBe("fr-FR");
  });

  it("drops a value the owner cleared", () => {
    const flag = { reviewFlag: "orcid-doi" };
    const flagged = makeCv([item("W1", 0, { meta: { ...flag, citedByCount: 1 } })]);
    const fresh = makeCv([item("W1", 0, { meta: { ...flag, citedByCount: 9 } })]);
    const merged = mergeOwnerEdits(flagged, makeCv([item("W1", 0)]), fresh);
    expect(byId(merged, "W1")!.meta.reviewFlag).toBeUndefined();
    expect(byId(merged, "W1")!.meta.citedByCount).toBe(9);
  });

  it("keeps an entry added meanwhile where it was added, and leaves out a removed one", () => {
    const edited = makeCv([item("W1", 0), item("mine", 1, { source: "manual" }), item("W3", 2)]);
    const merged = mergeOwnerEdits(base, edited, built);
    expect(ids(merged)).toEqual(["W1", "mine", "W3", "W4"]);
    expect(pubs(merged).map((it) => it.order)).toEqual([0, 1, 2, 3]);
  });

  it("puts an entry added at the very top first", () => {
    const edited = makeCv([item("mine", 0), item("W1", 1), item("W2", 2), item("W3", 3)]);
    expect(ids(mergeOwnerEdits(base, edited, built))).toEqual(["mine", "W1", "W2", "W3", "W4"]);
  });

  it("keeps the owner's new order, with a new work at the end", () => {
    const edited = moveItemTo(base, "publications", "W3", 0);
    const merged = mergeOwnerEdits(base, edited, built);
    expect(ids(merged)).toEqual(["W3", "W1", "W2", "W4"]);
    expect(pubs(merged).map((it) => it.order)).toEqual([0, 1, 2, 3]);
  });

  it("does not bring back an entry its source withdrew", () => {
    const edited = setItemIncluded(base, "publications", "W2", false);
    const withdrawn = makeCv([item("W1", 0), item("W3", 1)]);
    expect(ids(mergeOwnerEdits(base, edited, withdrawn))).toEqual(["W1", "W3"]);
  });

  it("follows a work whose OpenAlex id changed, by its DOI", () => {
    const edited = setItemNotMine(base, "publications", "W2", true);
    const csl = { id: "W22", type: "article-journal", title: "Title W2", DOI: "10.1/W2" };
    const renamed = makeCv([item("W1", 0), item("W22", 1, { csl }), item("W3", 2)]);
    const merged = mergeOwnerEdits(base, edited, renamed);
    expect(ids(merged)).toEqual(["W1", "W22", "W3"]);
    expect(byId(merged, "W22")).toMatchObject({ notMine: true });
  });

  it("keeps an edit to an entry the sync moved to another section", () => {
    const edited = setItemIncluded(base, "publications", "W2", false);
    const moved = makeCv(
      [item("W1", 0), item("W3", 1)],
      [section("preprints", "preprints", 1, [item("W2", 0)])],
    );
    const merged = mergeOwnerEdits(base, edited, moved);
    expect(ids(merged)).toEqual(["W1", "W3"]);
    expect(merged.sections[1]!.items[0]).toMatchObject({ id: "W2", included: false });
  });

  describe("sections", () => {
    const others = [
      section("talks", "talks", 1, [item("T1", 0)]),
      section("awards", "awards", 2, [item("P1", 0)]),
    ];
    const before = makeCv([item("W1", 0)], others);
    const after = makeCv([item("W1", 0), item("W4", 1)], others);
    const inOrder = (cv: CanonicalCv) =>
      [...cv.sections].sort((a, b) => a.order - b.order).map((s) => s.id);

    it("keeps a new title", () => {
      const merged = mergeOwnerEdits(before, renameSection(before, "talks", "Lectures"), after);
      expect(merged.sections[1]).toMatchObject({ title: "Lectures", items: [{ id: "T1" }] });
      expect(ids(merged)).toEqual(["W1", "W4"]);
    });

    it("leaves out a removed one", () => {
      const merged = mergeOwnerEdits(before, removeSection(before, "talks"), after);
      expect(inOrder(merged)).toEqual(["publications", "awards"]);
    });

    it("keeps an added one", () => {
      const edited = addSection(before, "teaching");
      const merged = mergeOwnerEdits(before, edited, after);
      expect(inOrder(merged)).toEqual(inOrder(edited));
      expect(merged.sections).toHaveLength(4);
      expect(ids(merged)).toEqual(["W1", "W4"]);
    });

    it("keeps a new order, and adds one the sync created", () => {
      const order = ["awards", "publications", "talks"];
      const edited = reorderSections(before, order);
      expect(inOrder(mergeOwnerEdits(before, edited, after))).toEqual(order);
      const grants = section("grants", "grants", 3, [item("G1", 0)]);
      const withGrants = makeCv([item("W1", 0)], [...others, grants]);
      expect(inOrder(mergeOwnerEdits(before, edited, withGrants))).toEqual([
        "awards",
        "publications",
        "talks",
        "grants",
      ]);
      const renamed = renameSection(before, "talks", "Lectures");
      expect(inOrder(mergeOwnerEdits(before, renamed, withGrants))).toContain("grants");
    });
  });

  it("keeps an entry typed in by hand, and leaves out one deleted by hand", () => {
    const typed = addManualEntry(base, "publications", "Typed in", "manual:1");
    expect(pubs(mergeOwnerEdits(base, typed, built))).toHaveLength(5);
    const deleted = removeItem(base, "publications", "W1");
    expect(ids(mergeOwnerEdits(base, deleted, built))).toEqual(["W2", "W3", "W4"]);
  });

  it("keeps the stored document and adds what the sync found when it started from none", () => {
    const stored = setItemIncluded(base, "publications", "W1", false);
    const merged = mergeOwnerEdits(null, stored, built);
    expect(ids(merged)).toEqual(["W1", "W2", "W3", "W4"]);
    expect(byId(merged, "W1")!.included).toBe(false);
  });

  it("changes none of its inputs", () => {
    const edited = moveItemTo(base, "publications", "W3", 0);
    const copies = structuredClone([base, edited, built]);
    mergeOwnerEdits(base, edited, built);
    expect([base, edited, built]).toEqual(copies);
  });
});
