import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addManualEntry, moveItemTo } from "@/lib/canonical/curate";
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

type Sources = Pick<Parameters<typeof buildCanonicalCv>[0], "works" | "dataciteOutputs">;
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
});
