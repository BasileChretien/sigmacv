import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addManualEntry, moveItemTo, setItemIncluded } from "@/lib/canonical/curate";
import type { CanonicalCv, CvSectionType } from "@/lib/canonical/schema";
import type { DataciteOutput } from "@/lib/datacite/client";
import type { OpenAlexWork } from "@/lib/openalex/types";

const resolved = {
  orcid: "0000-0002-7483-2489",
  authorIds: ["A5001069481"],
  displayName: "Basile Chrétien",
};

function work(id: string, type: string): OpenAlexWork {
  return {
    id: `https://openalex.org/${id}`,
    doi: `https://doi.org/10.1/${id.toLowerCase()}`,
    title: `Work ${id}`,
    display_name: `Work ${id}`,
    publication_year: 2026,
    type,
    authorships: [
      {
        author_position: "first",
        author: { id: "https://openalex.org/A5001069481", display_name: "Basile Chrétien" },
        raw_author_name: "Basile Chrétien",
      },
    ],
    primary_location: { source: { type: "journal", display_name: "J" } },
  } as unknown as OpenAlexWork;
}

const deposit = (n: number, type: string): DataciteOutput => ({
  doi: `10.5281/zenodo.${n}`,
  title: `Deposit ${n}`,
  type,
  year: 2025,
  publisher: "Zenodo",
});

type Sources = Pick<
  Parameters<typeof buildCanonicalCv>[0],
  "works" | "dataciteOutputs" | "openaireOutputs"
>;
const build = (sources: Sources, previous?: CanonicalCv) =>
  buildCanonicalCv({ id: "cv", resolved, now: "2026-12-28T00:00:00.000Z", previous, ...sources });
const idsOf = (cv: CanonicalCv, type: CvSectionType) =>
  [...cv.sections.find((s) => s.type === type)!.items]
    .sort((a, b) => a.order - b.order)
    .map((it) => it.id);
const reversed = (cv: CanonicalCv, type: CvSectionType) =>
  idsOf(cv, type).reduce((doc, id) => moveItemTo(doc, type, id, 0), cv);

describe("the order the owner gave a section, over later syncs", () => {
  const cases: [CvSectionType, Sources][] = [
    ["software", { works: [], dataciteOutputs: [deposit(1, "Software"), deposit(2, "Software")] }],
    ["datasets", { works: [], dataciteOutputs: [deposit(1, "Dataset"), deposit(2, "Dataset")] }],
    [
      "publications",
      { works: ["W1", "W2", "W3"].map((id) => work(id, "article")), dataciteOutputs: [] },
    ],
  ];

  it.each(cases)("keeps a typed entry where it was moved: %s", (type, sources) => {
    const typed = addManualEntry(build(sources), type, "Typed", "m1");
    for (const place of [0, 1]) {
      const moved = moveItemTo(typed, type, "m1", place);
      const again = build(sources, build(sources, moved));
      expect(idsOf(again, type)).toEqual(idsOf(moved, type));
    }
  });

  it("keeps a typed publication in place beside works of other sections", () => {
    const works = ["W1", "W2", "W3"].map((id) => work(id, "article"));
    const preprints = ["W4", "W5", "W6"].map((id) => work(id, "preprint"));
    const sources = { works: [...preprints, ...works], dataciteOutputs: [] };
    const typed = addManualEntry(build(sources), "publications", "Typed", "m1");
    const again = build(sources, build(sources, typed));
    expect(idsOf(again, "publications")).toEqual(idsOf(typed, "publications"));
  });

  it("keeps a dataset known as a work above a deposit", () => {
    const sources = { works: [work("W1", "dataset")], dataciteOutputs: [deposit(1, "Dataset")] };
    const moved = reversed(build(sources), "datasets");
    expect(idsOf(moved, "datasets")[0]).toMatch(/W1/);
    expect(idsOf(build(sources, moved), "datasets")).toEqual(idsOf(moved, "datasets"));
  });

  it("keeps the place of a work OpenAlex gives a new id", () => {
    const works = ["W1", "W2"].map((id) => work(id, "article"));
    const moved = reversed(build({ works, dataciteOutputs: [] }), "publications");
    const renamed = [works[0]!, { ...works[1]!, id: "https://openalex.org/W22" }];
    const again = build({ works: renamed, dataciteOutputs: [] }, moved);
    expect(idsOf(again, "publications")).toEqual(
      idsOf(moved, "publications").map((id) => id.replace("W2", "W22")),
    );
  });

  it("adds a new deposit without moving the others", () => {
    const before = [deposit(1, "Software"), deposit(2, "Software")];
    const typed = addManualEntry(
      build({ works: [], dataciteOutputs: before }),
      "software",
      "Typed",
      "m1",
    );
    const moved = moveItemTo(typed, "software", "m1", 0);
    const again = build({ works: [], dataciteOutputs: [deposit(3, "Software"), ...before] }, moved);
    const known = idsOf(moved, "software");
    const after = idsOf(again, "software");
    expect(after).toHaveLength(4);
    expect(after.filter((id) => known.includes(id))).toEqual(known);
  });

  describe("when DataCite's entry replaces OpenAIRE's, under another DOI", () => {
    const VERSION = "10.5281/zenodo.11";
    const CONCEPT = "10.5281/zenodo.10";
    const product = (openaireId: string, doi: string) => ({
      openaireId,
      doi,
      title: "Deposit 10",
      type: "dataset" as const,
      year: 2025,
    });
    const taken = { ...deposit(10, "Dataset"), relatedDois: [VERSION] };
    const [v1, concept] = ["dataset:openaire:v1", "dataset:openaire:c"];
    const place = (cv: CanonicalCv, ids: string[]) =>
      [...ids].reverse().reduce((doc, id) => moveItemTo(doc, "datasets", id, 0), cv);

    it("keeps it below a typed entry", () => {
      const first = build({
        works: [],
        dataciteOutputs: [],
        openaireOutputs: [product("v1", VERSION)],
      });
      const typed = place(addManualEntry(first, "datasets", "Typed", "m1"), ["m1", v1]);
      const again = build({ works: [], dataciteOutputs: [taken] }, typed);
      expect(idsOf(again, "datasets")).toEqual(["m1", expect.stringMatching(/datacite.*10$/)]);
    });

    it.each([VERSION, CONCEPT])(
      "gives it the place of the shown entry, not a hidden one: %s",
      (doi) => {
        const first = build({
          works: [],
          dataciteOutputs: [deposit(2, "Dataset")],
          openaireOutputs: [product("v1", doi), product("c", CONCEPT)],
        });
        const other = idsOf(first, "datasets").find((id) => id.includes("datacite"))!;
        const moved = place(first, [v1!, other, concept!]);
        expect(idsOf(moved, "datasets")).toEqual([v1, other, concept]);
        const before = setItemIncluded(moved, "datasets", concept!, false);
        const again = build({ works: [], dataciteOutputs: [deposit(2, "Dataset"), taken] }, before);
        expect(idsOf(again, "datasets")).toEqual([expect.stringMatching(/datacite.*10$/), other]);
      },
    );

    describe("listed by OpenAIRE as a dataset and as software", () => {
      const software = [deposit(2, "Software"), deposit(3, "Software")];
      const takenAsSoftware = { ...taken, type: "Software" };
      const listedTwice = build({
        works: [],
        dataciteOutputs: software,
        openaireOutputs: [
          product("v1", VERSION),
          { ...product("s", CONCEPT), type: "software" as const },
        ],
      });
      const twin = "dataset:openaire:s";
      const takenOver = expect.stringMatching(/datacite.*10$/);
      const others = idsOf(listedTwice, "software").filter((id) => id !== twin);
      const sync = (previous: CanonicalCv) =>
        idsOf(
          build({ works: [], dataciteOutputs: [...software, takenAsSoftware] }, previous),
          "software",
        );

      it("keeps the place it had in the section it stays in", () => {
        expect(idsOf(listedTwice, "software")).toEqual([...others, twin]);
        expect(sync(listedTwice)).toEqual([...others, takenOver]);
      });

      it("does not take the place of a hidden double there", () => {
        // Placed as a new entry would be, which is not last here.
        const hidden = setItemIncluded(listedTwice, "software", twin, false);
        expect(sync(hidden)).toEqual([others[0], takenOver, others[1]]);
      });

      it("keeps that place when the owner hid both", () => {
        const hidden = setItemIncluded(
          setItemIncluded(listedTwice, "software", twin, false),
          "datasets",
          v1!,
          false,
        );
        expect(sync(hidden)).toEqual([...others, takenOver]);
      });
    });
  });
});
