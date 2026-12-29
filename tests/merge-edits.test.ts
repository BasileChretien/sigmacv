import { describe, expect, it } from "vitest";
import {
  addManualEntry,
  addSection,
  moveItemTo,
  removeItem,
  removeSection,
  renameSection,
  reorderSections,
  setCreditRoles,
  setItemFeatured,
  setItemIncluded,
  setItemNotMine,
  updateOwner,
} from "@/lib/canonical/curate";
import { mergeOwnerEdits, withLaterEdits } from "@/lib/canonical/mergeEdits";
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

  describe("entries that share a DOI", () => {
    const csl = (id: string) => ({ id, type: "article-journal", title: "Shared", DOI: "10.1/x" });
    const typed = (id: string, order = 0) =>
      item(id, order, { source: "manual", csl: csl(id), meta: {} });
    const allIds = (cv: CanonicalCv) => cv.sections.flatMap((s) => s.items.map((it) => it.id));

    it("leaves out the one the owner deleted, and only that one", () => {
      const before = makeCv([typed("M1"), typed("M2", 1)]);
      const edited = removeItem(before, "publications", "M2");
      expect(allIds(mergeOwnerEdits(before, edited, before))).toEqual(["M1"]);
    });

    it("keeps one added beside another that was there", () => {
      const talks = (items: Item[]) => [section("conference", "conference", 1, items)];
      const before = makeCv([item("W1", 0, { csl: csl("W1") })], talks([]));
      const edited = makeCv([item("W1", 0, { csl: csl("W1") })], talks([typed("M1")]));
      expect(allIds(mergeOwnerEdits(before, edited, before))).toEqual(["W1", "M1"]);
    });

    it("keeps one added while the sync found another, each once", () => {
      const talks = (items: Item[]) => [section("conference", "conference", 1, items)];
      const before = makeCv([], talks([]));
      const edited = makeCv([], talks([typed("M1")]));
      const found = makeCv([item("W9", 0, { csl: csl("W9") })], talks([]));
      expect(allIds(mergeOwnerEdits(before, edited, found))).toEqual(["W9", "M1"]);
    });

    it("takes a work that replaces two of them for the one the owner kept", () => {
      const before = makeCv([typed("M1"), typed("M2", 1)]);
      const found = makeCv([item("W9", 0, { csl: csl("W9") })]);
      const deleted = removeItem(before, "publications", "M1");
      expect(allIds(mergeOwnerEdits(before, deleted, found))).toEqual(["W9"]);
      const hidden = setItemIncluded(before, "publications", "M1", false);
      expect(byId(mergeOwnerEdits(before, hidden, found), "W9")).toMatchObject({ included: true });
      const edited = setItemFeatured(before, "publications", "M2", true);
      expect(byId(mergeOwnerEdits(before, edited, found), "W9")).toMatchObject({ featured: true });
    });

    it("keeps a work found with the DOI of an entry the owner deleted", () => {
      const before = makeCv([typed("M1")]);
      const deleted = removeItem(before, "publications", "M1");
      const found = makeCv([item("W9", 0, { csl: csl("W9") })]);
      expect(allIds(mergeOwnerEdits(before, deleted, found))).toEqual(["W9"]);
    });

    describe("when a work replaces an entry deleted during the sync", () => {
      const found = (over: Record<string, unknown> = {}) =>
        makeCv([item("W9", 0, { csl: csl("W9"), ...over })]);

      it("shows it as new, without what the owner had set on the deleted entry", () => {
        const visible = makeCv([typed("M1")]);
        const hidden = setItemIncluded(visible, "publications", "M1", false);
        const deleted = removeItem(hidden, "publications", "M1");
        const merged = withLaterEdits(found(), [visible, hidden, deleted]);
        expect(byId(merged, "W9")).toMatchObject({ included: true, notMine: false });

        // The build copies the old entry's settings to the work it finds under its DOI.
        const carried = found({
          included: false,
          notMine: true,
          notMineAssertedAt: "2026-01-01T00:00:00.000Z",
          featured: true,
          reviewedAt: "2026-01-01T00:00:00.000Z",
          meta: { citedByCount: 9, yearOverride: 1999, venueOverride: "Typed venue" },
        });
        const fresh = byId(mergeOwnerEdits(hidden, deleted, carried), "W9")!;
        expect(fresh).toEqual(byId(found({ meta: { citedByCount: 9 } }), "W9"));
      });

      it("gives it the settings of the other entry with its DOI that the owner kept", () => {
        const both = makeCv([typed("M1"), typed("M2", 1)]);
        const before = setItemIncluded(both, "publications", "M1", false);
        const deleted = removeItem(before, "publications", "M1");
        const merged = mergeOwnerEdits(before, deleted, found({ included: false }));
        expect(allIds(merged)).toEqual(["W9"]);
        expect(byId(merged, "W9")).toMatchObject({ included: true });
      });

      it("keeps it rejected when an entry with its DOI that the owner rejected is still there", () => {
        const rejected = (id: string, order: number) =>
          item(id, order, { csl: csl(id), notMine: true });
        const before = makeCv([rejected("W5", 0), typed("M1", 1)]);
        const deleted = removeItem(before, "publications", "M1");
        const merged = mergeOwnerEdits(
          before,
          deleted,
          makeCv([rejected("W5", 0), rejected("W9", 1)]),
        );
        expect(byId(merged, "W9")).toMatchObject({ notMine: true });
      });

      it("keeps it rejected when the rejected entry has its DOI but no citation", () => {
        const { csl: _csl, ...dblp } = item("D5", 0, { source: "dblp", notMine: true });
        const talks = section("conference", "conference", 1, [
          { ...dblp, displayText: "Talk", meta: { doi: "10.1/X" } } as unknown as Item,
        ]);
        const before = makeCv([typed("M1")], [talks]);
        const deleted = removeItem(before, "publications", "M1");
        const built = makeCv([item("W9", 0, { csl: csl("W9"), notMine: true })], [talks]);
        expect(byId(mergeOwnerEdits(before, deleted, built), "W9")).toMatchObject({
          notMine: true,
        });
      });

      it("shows it when it replaces a shown entry, whatever another with its DOI says", () => {
        const all = makeCv([typed("M1"), typed("M2", 1), typed("M3", 2)]);
        const before = setItemIncluded(all, "publications", "M2", false);
        const pinned = setItemFeatured(before, "publications", "M3", true);
        const edited = removeItem(pinned, "publications", "M1");
        const merged = mergeOwnerEdits(before, edited, found({ included: false }));
        expect(byId(merged, "W9")).toMatchObject({ included: true, featured: true });
      });

      describe("CRediT roles", () => {
        const self = { creditRoles: ["software"], creditRolesSource: "self" };
        const both = makeCv([typed("M1"), typed("M2", 1)]);
        const rolesOf = (before: CanonicalCv, meta: Record<string, unknown>) => {
          const deleted = removeItem(before, "publications", "M1");
          const { creditRoles, creditRolesSource } = byId(
            mergeOwnerEdits(before, deleted, found({ meta })),
            "W9",
          )!.meta;
          return { creditRoles, creditRolesSource };
        };

        it("drops those the owner ticked on the deleted entry", () => {
          expect(rolesOf(makeCv([typed("M1")]), self)).toEqual({});
        });

        it("keeps those Crossref gave the work", () => {
          const crossref = { creditRoles: ["software"], creditRolesSource: "crossref" };
          expect(rolesOf(makeCv([typed("M1")]), crossref)).toEqual(crossref);
        });

        it("takes those of the entry the owner kept", () => {
          const kept = setCreditRoles(both, "publications", "M2", ["supervision"]);
          expect(rolesOf(kept, self)).toEqual({
            creditRoles: ["supervision"],
            creditRolesSource: "self",
          });
        });
      });

      it.each([
        ["a candidate of another source", false, { source: "openaire" }],
        ["a candidate from ORCID", false, { meta: { reviewFlag: "orcid-doi" } }],
        ["a work with an ORCID conflict", true, { meta: { reviewFlag: "orcid-conflict" } }],
      ])("shows it only when it does not start hidden: %s", (_name, included, over) => {
        const before = makeCv([typed("M1")]);
        const deleted = removeItem(before, "publications", "M1");
        const merged = mergeOwnerEdits(before, deleted, found({ included: false, ...over }));
        expect(byId(merged, "W9")).toMatchObject({ included });
      });
    });

    it("does not take an entry that only changed place for one the owner edited", () => {
      const before = makeCv([item("M0", 0, { source: "manual" }), typed("M1", 1), typed("M2", 2)]);
      const edited = setItemFeatured(
        removeItem(before, "publications", "M0"),
        "publications",
        "M2",
        true,
      );
      const found = makeCv([item("W9", 0, { csl: csl("W9") })]);
      expect(byId(mergeOwnerEdits(before, edited, found), "W9")).toMatchObject({ featured: true });
    });

    it("leaves out a work of a removed section that moved, whether or not its id changed", () => {
      const preprints = section("preprints", "preprints", 1, [item("W2", 0, { csl: csl("W2") })]);
      const before = makeCv([item("W1", 0)], [preprints]);
      const edited = removeSection(before, "preprints");
      for (const id of ["W2", "W22"]) {
        const published = makeCv([item("W1", 0), item(id, 1, { csl: csl(id) })]);
        expect(allIds(mergeOwnerEdits(before, edited, published))).toEqual(["W1"]);
      }
    });

    it("leaves out a work found for a typed entry that went with its section", () => {
      const hidden = { ...typed("M1"), included: false };
      const before = makeCv([], [section("preprints", "preprints", 1, [hidden])]);
      const edited = removeSection(before, "preprints");
      const found = makeCv([item("W9", 0, { csl: csl("W9"), included: false })]);
      expect(allIds(mergeOwnerEdits(before, edited, found))).toEqual([]);
    });

    it("leaves it out too when another sync was stored meanwhile", () => {
      const before = makeCv([], [section("preprints", "preprints", 1, [typed("M1")])]);
      const edited = removeSection(before, "preprints");
      const found = makeCv([item("W9", 0, { csl: csl("W9") })]);
      const merged = mergeOwnerEdits(before, edited, found, { syncedMeanwhile: true });
      expect(allIds(merged)).toEqual([]);
    });

    describe("when another sync that was stored meanwhile dropped a rejected entry", () => {
      const rejected = { notMine: true, included: false };
      const built = item("W9", 0, { csl: csl("W9"), ...rejected });
      const merge = (other: Item) => {
        const before = makeCv([item("W2", 0, { csl: csl("W2"), ...rejected }), other]);
        const options = { syncedMeanwhile: true };
        return mergeOwnerEdits(before, makeCv([other]), makeCv([built, other]), options);
      };

      it("keeps the work rejected beside another entry the owner shows", () => {
        const merged = merge(item("D5", 1, { csl: csl("D5"), source: "dblp" }));
        expect(byId(merged, "W9")).toMatchObject(rejected);
        expect(byId(merged, "D5")).toMatchObject({ included: true });
      });

      it("shows the work when it is the new id of an entry the owner shows", () => {
        const shown = item("W3", 1, { csl: csl("W3") });
        const before = makeCv([item("W2", 0, { csl: csl("W2"), ...rejected }), shown]);
        const merged = mergeOwnerEdits(before, makeCv([shown]), makeCv([built]), {
          syncedMeanwhile: true,
        });
        expect(merged.sections.flatMap((s) => s.items)).toMatchObject([
          { included: true, notMine: false },
        ]);
      });
    });

    describe("an entry that went with its section", () => {
      const hidden = { ...typed("M1"), included: false };
      const work = (id: string, order = 0) => item(id, order, { csl: csl(id), included: false });

      it("takes every work found for it along, even while the build still holds it", () => {
        const talks = section("conference", "conference", 1, [hidden]);
        const before = makeCv([], [talks]);
        const edited = removeSection(before, "conference");
        const found = makeCv([work("W9"), work("W10", 1)], [talks]);
        expect(allIds(mergeOwnerEdits(before, edited, found))).toEqual([]);
      });

      it("takes the work along when it has a DOI but no citation", () => {
        const { csl: _csl, ...dblp } = item("D5", 0, { source: "dblp", notMine: true });
        const talk = { ...dblp, displayText: "Talk", meta: { doi: "10.1/x" } } as unknown as Item;
        const talks = section("conference", "conference", 1, [talk]);
        const before = makeCv([], [talks]);
        const found = makeCv([item("W9", 0, { csl: csl("W9"), notMine: true })], [talks]);
        const edited = removeSection(before, "conference");
        expect(allIds(mergeOwnerEdits(before, edited, found))).toEqual([]);
      });

      it("takes the work along when the section was added again, empty", () => {
        const before = makeCv([], [section("preprints", "preprints", 1, [work("W2")])]);
        const edited = addSection(removeSection(before, "preprints"), "preprints");
        expect(allIds(mergeOwnerEdits(before, edited, makeCv([work("W22")])))).toEqual([]);
      });

      it.each([
        ["typed in", hidden],
        ["from a source", work("W2")],
      ])("leaves nothing of its settings on the work of one the owner kept: %s", (_name, gone) => {
        const before = makeCv([typed("M2")], [section("preprints", "preprints", 1, [gone])]);
        const edited = removeSection(before, "preprints");
        const merged = mergeOwnerEdits(before, edited, makeCv([work("W9")]));
        expect(allIds(merged)).toEqual(["W9"]);
        expect(byId(merged, "W9")).toMatchObject({ included: true });
      });
    });

    it("prefers an entry the owner kept to one that went with its section", () => {
      const preprints = section("preprints", "preprints", 1, [item("W2", 0, { csl: csl("W2") })]);
      const before = makeCv([typed("M1")], [preprints]);
      const edited = removeSection(before, "preprints");
      const published = makeCv([item("W22", 0, { csl: csl("W22") })]);
      expect(allIds(mergeOwnerEdits(before, edited, published))).toEqual(["W22"]);
    });

    it("keeps once a work claimed under the new id the sync gives it", () => {
      const before = makeCv([item("W2", 0, { csl: csl("W2") })]);
      const claimed = item("W22", 1, { csl: csl("W22"), included: false });
      const edited = makeCv([item("W2", 0, { csl: csl("W2") }), claimed]);
      const renamed = makeCv([item("W22", 0, { csl: csl("W22") })]);
      const merged = mergeOwnerEdits(before, edited, renamed);
      expect(allIds(merged)).toEqual(["W22"]);
      expect(byId(merged, "W22")).toMatchObject({ included: false });
    });
  });

  describe("a section only one side still has", () => {
    const preprints = (items: Item[]) => section("preprints", "preprints", 1, items);
    const sectionIds = (cv: CanonicalCv) =>
      cv.sections.map((s) => [s.id, s.items.map((i) => i.id)]);

    it("stays when the sync emptied it but the owner added an entry to it", () => {
      const before = makeCv([], [preprints([item("W2", 0)])]);
      const edited = makeCv([], [preprints([item("W2", 0), item("M1", 1, { source: "manual" })])]);
      const published = makeCv([item("W2", 0)]);
      expect(sectionIds(mergeOwnerEdits(before, edited, published))).toEqual([
        ["publications", ["W2"]],
        ["preprints", ["M1"]],
      ]);
    });

    it("goes when the sync emptied it and nothing was added", () => {
      const before = makeCv([], [preprints([item("W2", 0)])]);
      const edited = setItemIncluded(before, "preprints", "W2", false);
      const merged = mergeOwnerEdits(before, edited, makeCv([item("W2", 0)]));
      expect(sectionIds(merged)).toEqual([["publications", ["W2"]]]);
      expect(byId(merged, "W2")).toMatchObject({ included: false });
    });

    it("keeps an entry where it was when the sync moved it to a section the owner removed", () => {
      const before = makeCv([item("W1", 0), item("W2", 1)], [preprints([item("P1", 0)])]);
      const edited = removeSection(before, "preprints");
      const moved = makeCv([item("W1", 0)], [preprints([item("P1", 0), item("W2", 1)])]);
      expect(sectionIds(mergeOwnerEdits(before, edited, moved))).toEqual([
        ["publications", ["W1", "W2"]],
      ]);
    });

    it("never makes more sections than a document may hold", () => {
      const statements = (n: number) =>
        Array.from({ length: n }, (_, i) => section(`statement:${i}`, "statement", i + 1, []));
      const grants = section("grants", "grants", 59, [item("G1", 0)]);
      const merged = mergeOwnerEdits(
        makeCv([], statements(58)),
        makeCv([], statements(59)),
        makeCv([], [...statements(58), grants]),
      );
      expect(CanonicalCvSchema.safeParse(merged).success).toBe(true);
      expect(merged.sections.map((s) => s.id)).toContain("statement:58");
    });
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

describe("what a view leaves out, changed during a sync that moves entries", () => {
  type Lists = Record<string, string[]> | undefined;
  const make = (where: Record<string, Item[]>, out: Lists): CanonicalCv => {
    const cv = makeCv(
      [item("P", 0)],
      ["datasets", "software"].map((id, i) => section(id, id, i + 1, where[id] ?? [])),
    );
    const display = { ...cv.display, excludedItems: out };
    const preset = { id: "p", name: "P", display, sectionVisibility: {}, sectionOrder: [] };
    return { ...cv, display, presets: [preset] };
  };
  const X = item("X", 0);
  const Y = item("Y", 1);
  const before = { software: [X, Y] };
  const after = { datasets: [X], software: [Y] };
  const outOf = (cv: CanonicalCv) => [
    cv.display.excludedItems,
    cv.presets[0]!.display.excludedItems,
  ];

  it.each<[string, Lists, Lists, Lists, Lists]>([
    [
      "an entry they show again is shown where it went",
      { software: ["X", "Y"] },
      { software: ["Y"] },
      { software: ["Y"], datasets: ["X"] },
      { software: ["Y"] },
    ],
    [
      "an entry they leave out is left out where it went",
      undefined,
      { software: ["X"] },
      undefined,
      { datasets: ["X"] },
    ],
    [
      "one the sync moved stays out when they leave out another",
      { software: ["X"] },
      { software: ["X", "Y"] },
      { datasets: ["X"] },
      { datasets: ["X"], software: ["Y"] },
    ],
    [
      "the last one shown leaves nothing",
      { software: ["X"] },
      undefined,
      { datasets: ["X"] },
      undefined,
    ],
  ])("%s", (_, base, edited, built, expected) => {
    const merged = mergeOwnerEdits(make(before, base), make(before, edited), make(after, built));
    expect(outOf(merged)).toEqual([expected, expected]);
  });

  it("counts an exclusion only in the section the entry is in", () => {
    const [stale, both] = [{ software: ["X"] }, { software: ["X"], datasets: ["X"] }];
    const merge = (base: Lists, edited: Lists, built: Lists) =>
      mergeOwnerEdits(make(after, base), make(after, edited), make(after, built));
    const isOut = (cv: CanonicalCv) => outOf(cv).map((lists) => !!lists?.datasets?.includes("X"));
    expect(isOut(merge(stale, both, stale))).toEqual([true, true]);
    expect(isOut(merge(both, stale, both))).toEqual([false, false]);
    // One that did nothing in the owner's CV does nothing now.
    expect(isOut(merge(undefined, stale, undefined))).toEqual([false, false]);
    expect(isOut(mergeOwnerEdits(null, make(after, stale), make(after, undefined)))).toEqual([
      false,
      false,
    ]);
  });

  it("takes a preset added meanwhile as the owner made it, where the entries now are", () => {
    const base = { ...make(before, undefined), presets: [] };
    const built = { ...make(after, undefined), presets: [] };
    const edited = make(before, { software: ["X"] });
    expect(outOf(mergeOwnerEdits(base, edited, built))[1]).toEqual({ datasets: ["X"] });
    // And leaves alone one it only finds in the sync's answer.
    const fromSync = make(after, { datasets: ["X"] });
    const touched = { ...base, sections: base.sections.map((s) => ({ ...s, title: "New" })) };
    expect(outOf(mergeOwnerEdits(base, touched, fromSync))[1]).toEqual({ datasets: ["X"] });
  });

  it("keeps out an entry that stays where it was, its new section having been removed", () => {
    const renamed = { ...X, id: "X2", sourceId: "X2" };
    const edited = make({ software: [X] }, { software: ["X"] });
    const merged = mergeOwnerEdits(
      make({ software: [X] }, { software: ["X"] }),
      { ...edited, sections: edited.sections.filter((s) => s.id !== "datasets") },
      make({ datasets: [renamed] }, { datasets: ["X2"] }),
    );
    expect(merged.sections.flatMap((s) => s.items).map((it) => it.id)).toContain("X");
    expect(outOf(merged)[0]?.software).toEqual(["X"]);
  });

  it("keeps out one that stays under the same id, its new section having been removed", () => {
    const base = make({ software: [X], datasets: [Y] }, { software: ["X"] });
    const merged = mergeOwnerEdits(
      base,
      { ...base, sections: base.sections.filter((s) => s.id !== "datasets") },
      make({ datasets: [X, Y] }, { datasets: ["X"] }),
    );
    expect(outOf(merged)[0]).toEqual({ software: ["X"] });
  });

  it("keeps the visibility a preset got for a new section, unless the owner changed it", () => {
    const see = (cv: CanonicalCv, sectionVisibility: Record<string, boolean>): CanonicalCv => ({
      ...cv,
      presets: cv.presets.map((p) => ({ ...p, sectionVisibility })),
    });
    const base = see(make({ datasets: [X] }, undefined), { datasets: false });
    const built = see(make({ software: [X] }, undefined), { datasets: false, software: false });
    const another = { ...base.presets[0]!, id: "q" };
    const visibility = (edited: CanonicalCv) =>
      mergeOwnerEdits(base, edited, built).presets[0]!.sectionVisibility;
    expect(visibility({ ...base, presets: [...base.presets, another] })).toEqual({
      datasets: false,
      software: false,
    });
    expect(visibility(see(base, { datasets: true }))).toEqual({ datasets: true });
  });

  it.each<[string, Lists, Lists, Lists, Lists]>([
    [
      "left out",
      undefined,
      { publications: ["P"] },
      { datasets: ["X"] },
      { publications: ["P"], datasets: ["X"] },
    ],
    [
      "left out, in the same section",
      undefined,
      { software: ["Y"] },
      { software: ["X"] },
      { software: ["X", "Y"] },
    ],
    [
      "showed again",
      { datasets: ["X"] },
      { datasets: ["X"], publications: ["P"] },
      undefined,
      { publications: ["P"] },
    ],
  ])(
    "keeps what another tab %s, which only the sync has seen",
    (_, base, edited, built, expected) => {
      const where = built?.software ? before : after;
      const merged = mergeOwnerEdits(make(where, base), make(where, edited), make(where, built));
      const sorted = outOf(merged).map((lists) =>
        Object.fromEntries(Object.entries(lists ?? {}).map(([key, ids]) => [key, ids.toSorted()])),
      );
      expect(sorted).toEqual([expected, expected]);
    },
  );

  it("keeps what another tab left out when the owner removed the section it moved to", () => {
    const base = make({ software: [X], datasets: [Y] }, undefined);
    const merged = mergeOwnerEdits(
      base,
      { ...base, sections: base.sections.filter((s) => s.id !== "datasets") },
      make({ datasets: [X, Y] }, { datasets: ["X"] }),
    );
    expect(outOf(merged)[0]).toEqual({ software: ["X"] });
  });

  it("leaves an entry in two sections out of the one the owner chose", () => {
    const where = { datasets: [X], software: [X] };
    const merged = mergeOwnerEdits(
      make(where, undefined),
      make(where, { software: ["X"] }),
      make(where, undefined),
    );
    expect(outOf(merged)[0]).toEqual({ software: ["X"] });
  });

  it("follows a section the owner hides in a preset, for a deposit that was in it", () => {
    const deposit = (id: string, meta = {}) =>
      ({ ...X, id, sourceId: id, csl: undefined, meta }) as unknown as Item;
    const [DC, OA] = ["dataset:datacite:d", "dataset:openaire:d"];
    const see = (cv: CanonicalCv, software: boolean): CanonicalCv => ({
      ...cv,
      presets: cv.presets.map((p) => ({ ...p, sectionVisibility: { software } })),
    });
    const base = make({ software: [deposit(DC)], datasets: [deposit(OA)] }, { datasets: [OA] });
    const built = make({ datasets: [deposit("dataset:c", { replaces: [DC, OA] })] }, undefined);
    const merged = mergeOwnerEdits(see(base, true), see(base, false), see(built, true));
    expect(outOf(merged)).toEqual([undefined, { datasets: ["dataset:c"] }]);
  });

  it("keeps the exclusion of a publication that is in another section for one sync", () => {
    const out = { publications: ["P"] };
    const base = make({ datasets: [X] }, out);
    const [P] = base.sections.find((s) => s.id === "publications")!.items;
    const built: CanonicalCv = {
      ...base,
      sections: base.sections.map((s) =>
        s.id === "publications" ? { ...s, id: "preprints", type: "preprints", items: [P!] } : s,
      ),
    };
    const merged = mergeOwnerEdits(base, setItemFeatured(base, "datasets", "X", true), built);
    expect(outOf(merged)).toEqual([out, out]);
  });

  it("clears the exclusion of an entry the sync brings back", () => {
    const merged = mergeOwnerEdits(
      make({ software: [Y] }, { software: ["X"] }),
      make({ software: [Y] }, undefined),
      make({ software: [X, Y] }, { software: ["X"] }),
    );
    expect(outOf(merged)).toEqual([undefined, undefined]);
  });

  it("shows an entry that replaced two while the owner shows either", () => {
    const deposit = (id: string, meta = {}) => ({ ...X, id, sourceId: id, csl: undefined, meta });
    const two = { datasets: [deposit("dataset:a"), deposit("dataset:b")] };
    const one = { datasets: [deposit("dataset:c", { replaces: ["dataset:a", "dataset:b"] })] };
    const merge = (base: Lists, edited: Lists, built: Lists) =>
      mergeOwnerEdits(
        make(two as unknown as Record<string, Item[]>, base),
        make(two as unknown as Record<string, Item[]>, edited),
        make(one as unknown as Record<string, Item[]>, built),
      );
    const [a, ab, c] = [["dataset:a"], ["dataset:a", "dataset:b"], ["dataset:c"]];
    expect(outOf(merge(undefined, { datasets: a }, undefined))[0]).toBeUndefined();
    expect(outOf(merge({ datasets: ab }, { datasets: a }, { datasets: c }))[0]).toBeUndefined();
    expect(outOf(merge(undefined, { datasets: ab }, undefined))[0]).toEqual({ datasets: c });
  });

  it("follows an entry that another one replaced", () => {
    const other = (id: string, meta = {}) => ({ ...X, id, sourceId: id, csl: undefined, meta });
    const next = other("dataset:b", { replaces: ["dataset:a"] });
    const was = { datasets: [other("dataset:a")] } as unknown as Record<string, Item[]>;
    const now = { software: [next] } as unknown as Record<string, Item[]>;
    const left = { datasets: ["dataset:a"] };
    const moved = { software: ["dataset:b"] };
    expect(outOf(mergeOwnerEdits(make(was, left), make(was, undefined), make(now, moved)))).toEqual(
      [undefined, undefined],
    );
    expect(
      outOf(mergeOwnerEdits(make(was, undefined), make(was, left), make(now, undefined))),
    ).toEqual([moved, moved]);
  });

  describe("on a CV that lists a deposit twice, once the sync made it one", () => {
    const deposit = (id: string, over = {}) =>
      ({
        ...X,
        id,
        sourceId: id,
        csl: undefined,
        meta: { doi: "10.5/d" },
        ...over,
      }) as unknown as Item;
    const [DC, OA] = ["dataset:datacite:d", "dataset:openaire:d"];
    const twice = { software: [deposit(DC)], datasets: [deposit(OA)] };
    const once = { software: [deposit(DC)] };
    const both = { software: [DC], datasets: [OA] };

    it.each<[string, Lists, Lists, Lists, Lists]>([
      ["both left out meanwhile", { software: [DC] }, both, undefined, { software: [DC] }],
      ["only one left out meanwhile", undefined, { software: [DC] }, undefined, undefined],
      ["one shown again meanwhile", both, { software: [DC] }, { software: [DC] }, undefined],
    ])("%s", (_, base, edited, built, expected) => {
      const merged = mergeOwnerEdits(make(twice, base), make(twice, edited), make(once, built));
      expect(outOf(merged)).toEqual([expected, expected]);
    });

    it("does not count one in a hidden section as shown", () => {
      const hide = (cv: CanonicalCv): CanonicalCv => ({
        ...cv,
        sections: cv.sections.map((s) => (s.id === "software" ? { ...s, visible: false } : s)),
      });
      const next = { datasets: [deposit("dataset:c", { meta: { replaces: [DC, OA] } })] };
      const merged = mergeOwnerEdits(
        hide(make(twice, undefined)),
        hide(make(twice, { datasets: [OA] })),
        hide(make(next, undefined)),
      );
      expect(outOf(merged)[0]).toEqual({ datasets: ["dataset:c"] });
    });

    it("follows one whose source gave it a new id, beside another left out meanwhile", () => {
      const was = { datasets: [deposit(OA), Y] };
      const now = { datasets: [deposit("dataset:openaire:d2"), Y] };
      const merged = mergeOwnerEdits(
        make(was, { datasets: [OA] }),
        make(was, { datasets: [OA, "Y"] }),
        make(now, { datasets: ["dataset:openaire:d2"] }),
      );
      expect(outOf(merged)[0]?.datasets?.toSorted()).toEqual(["Y", "dataset:openaire:d2"]);
    });
  });

  it("leaves a view the owner did not change as the sync made it", () => {
    const merged = mergeOwnerEdits(
      make(before, { software: ["X"] }),
      setItemFeatured(make(before, { software: ["X"] }), "publications", "P", true),
      make(after, { datasets: ["X"] }),
    );
    expect(outOf(merged)).toEqual([{ datasets: ["X"] }, { datasets: ["X"] }]);
  });
});
