import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addManualEntry, setItemIncluded, setItemNotMine } from "@/lib/canonical/curate";
import { parseCanonicalCv, type CanonicalCv } from "@/lib/canonical/schema";
import { followDepositsInViews } from "@/lib/canonical/depositViews";
import { keepItemsOfFailedSources, type KeptSource } from "@/lib/cv/keepOnFailure";
import type { DataciteOutput } from "@/lib/datacite/client";
import type { OpenaireOutput } from "@/lib/openaire/client";
import type { OpenAlexWork } from "@/lib/openalex/types";

const CONCEPT = "10.5281/zenodo.10";
const VERSION = "10.5281/zenodo.11";
const NEWER = "10.5281/zenodo.12";
const OA = "dataset:openaire:v1";
const DC = "dataset:datacite:10-5281-zenodo-10";

const openaire = (type: "dataset" | "software", doi = VERSION): OpenaireOutput => ({
  openaireId: "v1",
  doi,
  title: "Deposit 10",
  type,
  year: 2025,
});
const datacite = (type: string, doi = CONCEPT, relatedDois = [VERSION]): DataciteOutput => ({
  doi,
  title: "Deposit 10",
  type,
  year: 2025,
  publisher: "Zenodo",
  relatedDois,
});

interface Answers {
  works?: OpenAlexWork[];
  dataciteOutputs?: DataciteOutput[];
  openaireOutputs?: OpenaireOutput[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** One sync, a day after the previous one, as `buildFromOrcid` runs it. */
function sync(answers: Answers, previous?: CanonicalCv, silent: KeptSource[] = []): CanonicalCv {
  const last = Date.parse(previous?.provenance.lastSyncedAt ?? "2026-01-01T00:00:00.000Z");
  const built = buildCanonicalCv({
    id: "cv",
    resolved: { orcid: "0000-0002-7483-2489", authorIds: ["A1"], displayName: "Basile Chrétien" },
    works: [],
    now: new Date(last + DAY_MS).toISOString(),
    previous,
    dataciteAnswered: !silent.includes("datacite"),
    ...answers,
  });
  const datacite = answers.dataciteOutputs ?? [];
  const kept = keepItemsOfFailedSources(built, previous, new Set(silent), datacite);
  return followDepositsInViews(kept, previous, datacite);
}

const isDepositSection = (type: string) => type === "datasets" || type === "software";
const listed = (cv: CanonicalCv) =>
  cv.sections
    .filter((s) => isDepositSection(s.type))
    .flatMap((s) => s.items.map((it) => `${s.type} ${it.id}${it.included ? "" : " (hidden)"}`));
const withVisible = (cv: CanonicalCv, type: string, visible: boolean): CanonicalCv => ({
  ...cv,
  sections: cv.sections.map((s) => (s.type === type ? { ...s, visible } : s)),
});
const section = (cv: CanonicalCv, type: string) => cv.sections.find((s) => s.type === type)!;
/** A CV with one more, unrelated, software deposit, so that it has both sections. */
const OTHER = datacite("Software", "10.5281/zenodo.99", []);
const OTHER_ID = "dataset:datacite:10-5281-zenodo-99";

describe("a deposit is listed once", () => {
  it("when DataCite is silent and OpenAIRE lists its only entry under the other type", () => {
    const first = sync({ dataciteOutputs: [datacite("Dataset")] });
    const answer = { openaireOutputs: [openaire("software", CONCEPT)] };
    const again = sync(answer, first, ["datacite"]);
    expect(listed(again)).toEqual([`datasets ${DC}`]);
    // Nor is the section that held only the copy left behind, empty.
    expect(again.sections.some((s) => s.type === "software")).toBe(false);
    expect(listed(sync(answer, again, ["datacite"]))).toEqual([`datasets ${DC}`]);
  });

  it.each([
    ["under another version's DOI", VERSION, true],
    ["when the owner hid it", CONCEPT, false],
  ])("when DataCite is silent and OpenAIRE's copy comes %s", (_, doi, isShown) => {
    const first = sync({ dataciteOutputs: [datacite("Dataset")] });
    const again = sync(
      { openaireOutputs: [openaire("software", doi)] },
      setItemIncluded(first, "datasets", DC, isShown),
      ["datacite"],
    );
    expect(listed(again)).toEqual([`datasets ${DC}${isShown ? "" : " (hidden)"}`]);
  });

  it.each([
    ["alone in its section", []],
    ["beside another dataset", [{ ...OTHER, type: "Dataset" }]],
  ])("when DataCite lists it no more and OpenAIRE does, %s", (_, others) => {
    const first = sync({ dataciteOutputs: [datacite("Dataset"), ...others] });
    const answer = { dataciteOutputs: others, openaireOutputs: [openaire("dataset", CONCEPT)] };
    const again = sync(answer, first);
    const entries = [`datasets ${OA}`, ...others.map(() => `datasets ${OTHER_ID}`)].sort();
    expect(listed(again).sort()).toEqual(entries);
    expect(listed(sync(answer, again)).sort()).toEqual(entries);
  });

  describe("when DataCite, having answered, lists it no more and OpenAIRE does", () => {
    const first = sync({ dataciteOutputs: [datacite("Dataset")] });
    const asSoftware = { openaireOutputs: [openaire("software", CONCEPT)] };
    const asDataset = { openaireOutputs: [openaire("dataset", CONCEPT)] };

    it("under the other type, the last of its section", () => {
      const again = sync(asSoftware, first);
      expect(listed(again)).toEqual([`software ${OA}`]);
      expect(listed(sync(asSoftware, again))).toEqual([`software ${OA}`]);
      // And back, once DataCite lists it again.
      expect(listed(sync({ dataciteOutputs: [datacite("Dataset")] }, again))).toEqual([
        `datasets ${DC}`,
      ]);
    });

    it("on a CV that already lists it twice", () => {
      const now = sync(asSoftware);
      const both = { ...now, sections: [...now.sections, section(first, "datasets")] };
      expect(listed(sync(asSoftware, both))).toEqual([`software ${OA}`]);
    });

    it.each([
      ["the same type", asDataset, "datasets"],
      ["the other type", asSoftware, "software"],
    ])("with what the owner decided about it, under %s", (_, answer, type) => {
      const hidden = sync(answer, setItemIncluded(first, "datasets", DC, false));
      expect(listed(hidden)).toEqual([`${type} ${OA} (hidden)`]);
      const notMine = sync(answer, setItemNotMine(first, "datasets", DC, true));
      expect(section(notMine, type).items).toMatchObject([{ id: OA, notMine: true }]);
    });
  });

  describe("when DataCite's own entry changes both its DOI and its type", () => {
    const first = sync({ dataciteOutputs: [datacite("Dataset", VERSION, [CONCEPT])] });
    const answer = {
      dataciteOutputs: [
        datacite("Software", VERSION, [CONCEPT]),
        { ...datacite("Software", NEWER, [CONCEPT]), year: 2026 },
      ],
    };
    const old = "dataset:datacite:10-5281-zenodo-11";
    const next = "dataset:datacite:10-5281-zenodo-12";

    it("alone in its section", () => {
      expect(listed(first)).toEqual([`datasets ${old}`]);
      expect(listed(sync(answer, first))).toEqual([`software ${next}`]);
    });

    it("on a CV that already lists it twice", () => {
      const now = sync(answer);
      const both = { ...now, sections: [...now.sections, section(first, "datasets")] };
      expect(listed(both)).toHaveLength(2);
      expect(listed(sync(answer, both))).toEqual([`software ${next}`]);
    });

    it("with what the owner decided about it", () => {
      expect(listed(sync(answer, setItemIncluded(first, "datasets", old, false)))).toEqual([
        `software ${next} (hidden)`,
      ]);
      const notMine = sync(answer, setItemNotMine(first, "datasets", old, true));
      expect(section(notMine, "software").items[0]).toMatchObject({ id: next, notMine: true });
    });
  });

  describe("on a CV that already lists it twice", () => {
    const shown = sync({ dataciteOutputs: [datacite("Software")] });
    const old = sync({ openaireOutputs: [openaire("dataset")] });
    const twice = { ...shown, sections: [...shown.sections, section(old, "datasets")] };
    const answer = { dataciteOutputs: [datacite("Software")] };

    it.each([
      ["alone in its section", twice],
      ["beside a typed entry", addManualEntry(twice, "datasets", "Typed", "m1")],
    ])("while OpenAIRE is silent, %s", (_, previous) => {
      const again = listed(sync(answer, previous, ["openaire"]));
      expect(again.filter((e) => !e.endsWith("m1"))).toEqual([`software ${DC}`]);
    });

    it.each([
      ["whose section is hidden", (cv: CanonicalCv) => withVisible(cv, "software", false)],
      ["that the owner hid", (cv: CanonicalCv) => setItemIncluded(cv, "software", DC, false)],
      [
        "left out of the view",
        (cv: CanonicalCv) => ({
          ...cv,
          display: { ...cv.display, excludedItems: { software: [DC] } },
        }),
      ],
    ])("but keeps the one on show, beside another dataset, over one %s", (_, without) => {
      const other = { ...OTHER, type: "Dataset" };
      const datasets = section(sync({ dataciteOutputs: [other] }), "datasets");
      const items = [...section(old, "datasets").items, ...datasets.items].map((it, order) => ({
        ...it,
        order,
      }));
      const previous = without({
        ...shown,
        sections: [...shown.sections, { ...datasets, items }],
      });
      const both = { dataciteOutputs: [datacite("Software"), other] };
      const again = sync({ ...both, openaireOutputs: [openaire("dataset")] }, previous);
      expect(listed(again).filter((e) => e.startsWith("datasets"))).toEqual([
        `datasets ${OA}`,
        `datasets ${OTHER_ID}`,
      ]);
      expect(listed(sync(both, again))).toEqual(listed(again));
    });

    it("while DataCite is silent, under the same DOI", () => {
      const copy = sync({ openaireOutputs: [openaire("dataset", CONCEPT)] });
      const previous = { ...shown, sections: [...shown.sections, section(copy, "datasets")] };
      const again = sync({ openaireOutputs: [openaire("dataset", CONCEPT)] }, previous, [
        "datacite",
      ]);
      expect(listed(again)).toEqual([`software ${DC}`]);
      expect(again.sections.some((s) => s.type === "datasets")).toBe(false);
    });

    it("but keeps the one on show while OpenAIRE is silent, if the other is not", () => {
      const hidden = setItemIncluded(twice, "software", DC, false);
      expect(listed(sync(answer, hidden, ["openaire"]))).toContain(`datasets ${OA}`);
      const sectionHidden = withVisible(twice, "software", false);
      expect(listed(sync(answer, sectionHidden, ["openaire"]))).toContain(`datasets ${OA}`);
    });
  });
});

describe("a deposit on show stays on show when the section of its new type is hidden", () => {
  const start = (first: Answers) =>
    withVisible(
      sync({ ...first, dataciteOutputs: [OTHER, ...(first.dataciteOutputs ?? [])] }),
      "software",
      false,
    );
  const answer = { dataciteOutputs: [OTHER, datacite("Software")] };

  it.each([
    ["DataCite changes its type", start({ dataciteOutputs: [datacite("Dataset")] })],
    ["DataCite takes it over from OpenAIRE", start({ openaireOutputs: [openaire("dataset")] })],
  ])("when %s", (_, previous) => {
    const again = sync(answer, previous);
    expect(listed(again)).toEqual([`datasets ${DC}`, `software ${OTHER_ID}`]);
    // Read back from the database, and at the next sync.
    expect(listed(parseCanonicalCv(JSON.parse(JSON.stringify(again))))).toEqual(listed(again));
    expect(listed(sync(answer, again))).toEqual(listed(again));
    // Once the owner shows the section, it goes where it belongs.
    expect(listed(sync(answer, withVisible(again, "software", true)))).toHaveLength(2);
    expect(
      section(sync(answer, withVisible(again, "software", true)), "software").items,
    ).toHaveLength(2);
  });

  it("but not one the owner hid, nor one that is new", () => {
    const hidden = setItemIncluded(
      start({ dataciteOutputs: [datacite("Dataset")] }),
      "datasets",
      DC,
      false,
    );
    expect(listed(sync(answer, hidden))).toContain(`software ${DC} (hidden)`);
    expect(listed(sync(answer, start({})))).toContain(`software ${DC}`);
  });

  it("nor one whose section was hidden too", () => {
    const previous = withVisible(
      start({ dataciteOutputs: [datacite("Dataset")] }),
      "datasets",
      false,
    );
    expect(listed(sync(answer, previous))).toContain(`software ${DC}`);
  });

  it("nor one shown only in the hidden section, its other entry being hidden", () => {
    const copy = { ...openaire("software"), openaireId: "v2" };
    const both = sync({ openaireOutputs: [openaire("dataset"), copy] });
    const previous = withVisible(setItemIncluded(both, "datasets", OA, false), "software", false);
    const again = sync({ dataciteOutputs: [datacite("Software")] }, previous);
    expect(listed(again)).toEqual([`software ${DC}`]);
  });

  it("the other way round, from Software to a hidden Datasets", () => {
    const other = { ...OTHER, type: "Dataset" };
    const first = sync({ dataciteOutputs: [other, datacite("Software")] });
    const again = sync(
      { dataciteOutputs: [other, datacite("Dataset")] },
      withVisible(first, "datasets", false),
    );
    expect(listed(again)).toEqual([`datasets ${OTHER_ID}`, `software ${DC}`]);
  });
});

describe("the views of a CV follow a deposit whose entry is replaced", () => {
  const shown = sync({ dataciteOutputs: [datacite("Software")] });
  const old = sync({ openaireOutputs: [openaire("dataset")] });
  const twice = { ...shown, sections: [...shown.sections, section(old, "datasets")] };
  const answer = { dataciteOutputs: [datacite("Software")] };
  const withPreset = (
    cv: CanonicalCv,
    excludedItems: Record<string, string[]>,
    sectionVisibility: Record<string, boolean> = {},
  ): CanonicalCv => ({
    ...cv,
    presets: [
      {
        id: "p",
        name: "Grant",
        display: { ...cv.display, excludedItems },
        sectionVisibility,
        sectionOrder: [],
      },
    ],
  });
  const excluded = (cv: CanonicalCv) => cv.presets[0]!.display.excludedItems;

  it("shows the entry left in a preset that showed only the other", () => {
    const again = sync(answer, withPreset(twice, { software: [DC, "x"], datasets: ["y"] }));
    expect(listed(again)).toEqual([`software ${DC}`]);
    expect(excluded(again)).toEqual({ software: ["x"], datasets: ["y"] });
    expect(excluded(sync(answer, withPreset(twice, { software: [DC] })))).toBeUndefined();
  });

  it("leaves it out of a preset that showed neither", () => {
    const neither = { software: [DC], datasets: [OA] };
    expect(excluded(sync(answer, withPreset(twice, neither)))?.software).toEqual([DC]);
    const hiddenThere = withPreset(twice, { software: [DC] }, { datasets: false });
    expect(excluded(sync(answer, hiddenThere))?.software).toEqual([DC]);
    // A preset saved before the section existed shows it as the CV does.
    const older = withPreset(withVisible(twice, "datasets", false), { software: [DC] });
    expect(excluded(sync(answer, older))?.software).toEqual([DC]);
  });

  it("leaves a new entry out of the views the one it replaces was left out of", () => {
    const display = { ...old.display, excludedItems: { datasets: [OA] } };
    const again = sync(answer, withPreset({ ...old, display }, { datasets: [OA] }));
    expect(listed(again)).toEqual([`software ${DC}`]);
    expect(again.display.excludedItems?.software).toEqual([DC]);
    expect(excluded(again)?.software).toEqual([DC]);
  });

  it.each([
    ["Software", "dataset", { software: [DC], datasets: [OA] }],
    ["Datasets", "software", { datasets: [DC], software: [OA] }],
  ] as const)("keeps it out where the double changes section too, from %s", (_, type, out) => {
    // DataCite is silent, and OpenAIRE's entry joins DataCite's section, then gives way to it.
    const other = type === "dataset" ? "software" : "dataset";
    const main = sync({
      dataciteOutputs: [datacite(other === "software" ? "Software" : "Dataset")],
    });
    const copy = sync({ openaireOutputs: [openaire(type, CONCEPT)] });
    const both = {
      ...main,
      sections: [...main.sections, section(copy, type === "dataset" ? "datasets" : "software")],
    };
    const answer = { openaireOutputs: [openaire(other, CONCEPT)] };
    const lists = Object.fromEntries(Object.entries(out).map(([key, ids]) => [key, [...ids]]));
    const again = sync(answer, withPreset(both, lists), ["datacite"]);
    const place = other === "software" ? "software" : "datasets";
    expect(listed(again)).toEqual([`${place} ${DC}`]);
    expect(excluded(again)).toEqual({ [place]: [DC] });
  });

  it("changes nothing where no entry was replaced", () => {
    const previous = withPreset(shown, { software: [DC] });
    expect(followDepositsInViews(previous, previous, [])).toBe(previous);
    expect(followDepositsInViews(twice, undefined, [])).toBe(twice);
    expect(excluded(sync(answer, previous))).toEqual({ software: [DC] });
    // A view that already shows the entry left keeps it.
    expect(excluded(sync(answer, withPreset(twice, { datasets: [OA] })))?.software).toBeUndefined();
  });
});

describe("the points of the third review", () => {
  const other = { ...OTHER, type: "Dataset" };

  it("a kept entry that once replaced another keeps its place", () => {
    const oa = sync({ openaireOutputs: [openaire("dataset")] });
    const taken = section(sync({ dataciteOutputs: [datacite("Dataset")] }, oa), "datasets").items;
    expect(taken[0]!.meta.replaces).toEqual([OA]);
    const cv = sync({ dataciteOutputs: [other] });
    const items = [...taken, ...section(cv, "datasets").items].map((it, order) => ({
      ...it,
      order,
    }));
    const replaced = {
      ...cv,
      sections: cv.sections.map((s) => (s.type === "datasets" ? { ...s, items } : s)),
    };
    const software = sync({ dataciteOutputs: [datacite("Software", "10.5281/zenodo.98", [])] });
    const previous = withVisible(
      { ...replaced, sections: [...replaced.sections, section(software, "software")] },
      "software",
      false,
    );
    const answers = {
      dataciteOutputs: [other],
      openaireOutputs: [openaire("software", CONCEPT)],
    };
    const again = sync(answers, previous, ["datacite"]);
    expect(listed(again).filter((e) => e.startsWith("datasets"))).toEqual([
      `datasets ${DC}`,
      `datasets ${OTHER_ID}`,
    ]);
  });

  it("an entry left out of the views under Software stays out once it is a dataset", () => {
    const first = sync({ dataciteOutputs: [datacite("Software"), OTHER] });
    const display = { ...first.display, excludedItems: { software: [DC, OTHER_ID] } };
    const preset = { id: "p", name: "P", display, sectionVisibility: { software: false } };
    const previous = { ...first, display, presets: [{ ...preset, sectionOrder: [] }] };
    const again = sync({ dataciteOutputs: [datacite("Dataset"), OTHER] }, previous);
    expect(again.display.excludedItems).toEqual({ software: [OTHER_ID], datasets: [DC] });
    expect(again.presets[0]!.display.excludedItems).toEqual(again.display.excludedItems);
    // The preset hid Software: that says nothing of the other datasets.
    expect(again.presets[0]!.sectionVisibility).toEqual({ software: false });
  });

  it("an exclusion left over in the other section does not count", () => {
    const now = sync({ dataciteOutputs: [datacite("Dataset"), OTHER] });
    const copy = sync({ openaireOutputs: [openaire("software")] });
    const previous = {
      ...now,
      display: { ...now.display, excludedItems: { software: [DC] } },
      sections: now.sections.map((s) =>
        s.type === "software"
          ? { ...s, items: [...s.items, ...section(copy, "software").items] }
          : s,
      ),
    };
    const again = sync({ dataciteOutputs: [datacite("Dataset"), OTHER] }, previous, ["openaire"]);
    expect(listed(again)).toEqual([`datasets ${DC}`, `software ${OTHER_ID}`]);
  });

  describe("when OpenAIRE's entry replaces DataCite's under the other type", () => {
    const first = sync({ dataciteOutputs: [datacite("Dataset")] });
    const without = (cv: CanonicalCv, excludedItems: Record<string, string[]>): CanonicalCv => ({
      ...cv,
      display: { ...cv.display, excludedItems },
    });
    const answer = { openaireOutputs: [openaire("software", CONCEPT)] };

    it("an exclusion left over in the other section does not hide it", () => {
      const again = sync(answer, without(first, { software: [DC, "x"] }));
      expect(listed(again)).toEqual([`software ${OA}`]);
      expect(again.display.excludedItems).toEqual({ software: ["x"] });
    });

    it("the exclusion of the entry replaced goes with it, so showing the deposit lasts", () => {
      const out = sync(answer, without(first, { datasets: [DC] }));
      expect(out.display.excludedItems).toEqual({ software: [OA] });
      const shownAgain = { ...out, display: { ...out.display, excludedItems: undefined } };
      const back = sync({ dataciteOutputs: [datacite("Dataset")] }, shownAgain);
      expect(listed(back)).toEqual([`datasets ${DC}`]);
      expect(back.display.excludedItems).toBeUndefined();
    });
  });

  it("a new version does not take over the hide of an older one still listed", () => {
    const older = { ...datacite("Dataset", VERSION, []), year: 2024 };
    const first = sync({ dataciteOutputs: [older] });
    const id = "dataset:datacite:10-5281-zenodo-11";
    const hidden = setItemIncluded(first, "datasets", id, false);
    // DataCite gives the two before the one that links them: they stay two entries.
    const newer = datacite("Dataset", NEWER, []);
    const link = { ...datacite("Dataset", "10.5281/zenodo.13", [NEWER, VERSION]), year: 2026 };
    const again = sync({ dataciteOutputs: [newer, older, link] }, hidden);
    expect(listed(again)).toContain(`datasets ${id} (hidden)`);
    expect(listed(again).filter((e) => !e.endsWith("(hidden)"))).toHaveLength(1);
  });
});

describe("what the reviews of the corrections left", () => {
  const other = { ...OTHER, type: "Dataset" };

  it("an exclusion left over in Software does not apply once the entry goes back there", () => {
    const first = sync({ dataciteOutputs: [datacite("Dataset"), OTHER] });
    const display = { ...first.display, excludedItems: { software: [DC, OTHER_ID] } };
    const preset = { id: "p", name: "P", display, sectionVisibility: {}, sectionOrder: [] };
    const again = sync(
      { dataciteOutputs: [datacite("Software"), OTHER] },
      { ...first, display, presets: [preset] },
    );
    expect(listed(again).sort()).toEqual([`software ${DC}`, `software ${OTHER_ID}`]);
    expect(again.display.excludedItems).toEqual({ software: [OTHER_ID] });
    expect(again.presets[0]!.display.excludedItems).toEqual({ software: [OTHER_ID] });
  });

  describe("when OpenAIRE is silent as DataCite first leaves a deposit out", () => {
    const first = sync({ dataciteOutputs: [datacite("Dataset"), other] });
    const only = { dataciteOutputs: [other] };
    const both = { ...only, openaireOutputs: [openaire("dataset", CONCEPT)] };

    it.each([
      ["hidden", setItemIncluded(first, "datasets", DC, false), { included: false }],
      ["not theirs", setItemNotMine(first, "datasets", DC, true), { notMine: true }],
    ])("one the owner marked %s stays so", (_, previous, decision) => {
      const waiting = sync(only, previous, ["openaire"]);
      expect(section(waiting, "datasets").items.find((it) => it.id === DC)).toMatchObject(decision);
      const again = section(sync(both, waiting), "datasets").items;
      expect(again).toHaveLength(2);
      expect(again.find((it) => it.id === OA)).toMatchObject(decision);
      // Listed by neither, it goes.
      expect(listed(sync(only, waiting))).toEqual([`datasets ${OTHER_ID}`]);
    });

    it("one left out of the view stays out", () => {
      const display = { ...first.display, excludedItems: { datasets: [DC] } };
      const again = sync(both, sync(only, { ...first, display }, ["openaire"]));
      expect(again.display.excludedItems).toEqual({ datasets: [OA] });
    });

    it("one DataCite now lists under another version does not wait", () => {
      const version = "dataset:datacite:10-5281-zenodo-11";
      const cv = sync({
        dataciteOutputs: [datacite("Dataset", CONCEPT, []), datacite("Dataset", VERSION, [])],
      });
      const previous = setItemIncluded(cv, "datasets", version, false);
      expect(listed(previous)).toHaveLength(2);
      const again = sync({ dataciteOutputs: [datacite("Dataset")] }, previous, ["openaire"]);
      expect(listed(again)).toEqual([`datasets ${DC}`]);
    });

    it("one DataCite now lists as a file of another does not wait", () => {
      const hidden = setItemIncluded(first, "datasets", DC, false);
      const answer = { dataciteOutputs: [{ ...other, fileDois: [CONCEPT] }] };
      expect(listed(sync(answer, hidden, ["openaire"]))).toEqual([`datasets ${OTHER_ID}`]);
    });

    it("nor one whose DOI extends a listed one's, as a Dataverse file's does", () => {
      const file = "10.7910/dvn/x/file";
      const cv = sync({ dataciteOutputs: [datacite("Dataset", file, []), other] });
      const id = section(cv, "datasets").items.find((it) => it.meta.doi === file)!.id;
      const answer = { dataciteOutputs: [datacite("Dataset", "10.7910/dvn/x", []), other] };
      const again = sync(answer, setItemIncluded(cv, "datasets", id, false), ["openaire"]);
      expect(listed(again).filter((line) => line.includes(id))).toEqual([]);
    });

    it("one still waits when the CV was not updated for months", () => {
      const hidden = setItemIncluded(first, "datasets", DC, false);
      const provenance = { ...hidden.provenance, lastSyncedAt: "2026-06-01T00:00:00.000Z" };
      let cv: CanonicalCv = { ...hidden, provenance };
      for (let i = 0; i < 3; i += 1) cv = sync(only, cv, ["openaire"]);
      expect(listed(cv)).toContain(`datasets ${DC} (hidden)`);
    });

    it("one on show goes, as when both answer", () => {
      expect(listed(sync(only, first, ["openaire"]))).toEqual([`datasets ${OTHER_ID}`]);
    });

    it("a work with its title is still listed, and not one with its DOI", () => {
      const title = "Kiln temperatures of the northern workshops";
      const deposit = { ...datacite("Dataset"), title: `Data from: ${title}` };
      const cv = sync({ dataciteOutputs: [deposit, other] });
      const work = (id: string, doi: string, type: string) => ({
        id: `https://openalex.org/${id}`,
        display_name: title,
        title,
        type,
        doi: `https://doi.org/${doi}`,
        publication_year: 2025,
        authorships: [{ author: { id: "https://openalex.org/A1", display_name: "B" } }],
      });
      const works = [work("W1", "10.1/preprint", "preprint"), work("W2", CONCEPT, "dataset")];
      const again = sync(
        { ...only, works: works as unknown as OpenAlexWork[] },
        setItemIncluded(cv, "datasets", DC, false),
        ["openaire"],
      );
      const dois = again.sections.flatMap((s) => s.items).flatMap((it) => it.csl?.DOI ?? []);
      expect(dois).toEqual(["10.1/preprint"]);
    });

    it("a new DataCite deposit with a like title is still listed", () => {
      const hidden = setItemIncluded(first, "datasets", DC, false);
      const like = datacite("Dataset", "10.5281/zenodo.50", []);
      const again = sync({ dataciteOutputs: [other, like] }, hidden, ["openaire"]);
      expect(listed(again)).toContain("datasets dataset:datacite:10-5281-zenodo-50");
    });
  });
});
