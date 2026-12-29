import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addManualEntry, setItemIncluded, setItemNotMine } from "@/lib/canonical/curate";
import type { CanonicalCv, CvItem } from "@/lib/canonical/schema";
import { keepItemsOfFailedSources } from "@/lib/cv/keepOnFailure";
import type { DataciteOutput } from "@/lib/datacite/client";
import type { OpenaireOutput } from "@/lib/openaire/client";

const VERSION = "10.5281/zenodo.11";
const CONCEPT = "10.5281/zenodo.10";
const OLD = "dataset:openaire:v1";
const NEW = "dataset:datacite:10-5281-zenodo-10";

const openaire: OpenaireOutput = {
  openaireId: "v1",
  doi: VERSION,
  title: "Deposit 10",
  type: "dataset",
  year: 2025,
};
const datacite = (type: string): DataciteOutput => ({
  doi: CONCEPT,
  title: "Deposit 10",
  type,
  year: 2025,
  publisher: "Zenodo",
  relatedDois: [VERSION],
});

const build = (
  sources: { dataciteOutputs?: DataciteOutput[]; openaireOutputs?: OpenaireOutput[] },
  previous?: CanonicalCv,
) =>
  buildCanonicalCv({
    id: "cv",
    resolved: { orcid: "0000-0002-7483-2489", authorIds: ["A1"], displayName: "Basile Chrétien" },
    works: [],
    now: "2026-12-28T00:00:00.000Z",
    previous,
    ...sources,
  });
/** The deposits and typed entries of a CV, as "section id", with "(hidden)" where it is so. */
const listed = (cv: CanonicalCv) =>
  cv.sections
    .filter((s) => s.type === "datasets" || s.type === "software")
    .flatMap((s) => s.items.map((it) => `${s.type} ${it.id}${it.included ? "" : " (hidden)"}`));

describe("a deposit that was the only entry of its section moves to another", () => {
  const first = build({ openaireOutputs: [openaire] });

  it.each([
    ["answers", [openaire]],
    ["lists it no more", []],
  ])("is listed once when DataCite takes it over as software and OpenAIRE %s", (_, answer) => {
    expect(listed(first)).toEqual([`datasets ${OLD}`]);
    const again = build(
      { dataciteOutputs: [datacite("Software")], openaireOutputs: answer },
      first,
    );
    expect(listed(again)).toEqual([`software ${NEW}`]);
  });

  it.each([
    ["alone in its section", first],
    ["under the same DOI", build({ openaireOutputs: [{ ...openaire, doi: CONCEPT }] })],
    ["beside a typed entry", addManualEntry(first, "datasets", "Typed", "m1")],
  ])("is listed once when OpenAIRE does not answer meanwhile, %s", (_, previous) => {
    const rebuilt = build({ dataciteOutputs: [datacite("Software")] }, previous);
    const kept = keepItemsOfFailedSources(rebuilt, previous, new Set(["openaire" as const]));
    expect(listed(kept).filter((entry) => !entry.endsWith("m1"))).toEqual([`software ${NEW}`]);
  });

  it("is listed once when a source changes its type", () => {
    const before = build({ dataciteOutputs: [datacite("Software")] });
    const again = build({ dataciteOutputs: [datacite("Dataset")] }, before);
    expect(listed(again)).toEqual([`datasets ${NEW}`]);
  });

  it("stays hidden when the owner hid it", () => {
    const hidden = setItemIncluded(first, "datasets", OLD, false);
    const again = build({ dataciteOutputs: [datacite("Software")] }, hidden);
    expect(listed(again)).toEqual([`software ${NEW} (hidden)`]);
  });

  it("leaves a typed entry of the section it left", () => {
    const typed = addManualEntry(first, "datasets", "Typed", "m1");
    const again = build({ dataciteOutputs: [datacite("Software")] }, typed);
    expect(listed(again).sort()).toEqual(["datasets m1", `software ${NEW}`]);
  });

  describe("on a CV that already lists it twice", () => {
    const software = build({ dataciteOutputs: [datacite("Software")] });
    const twice: CanonicalCv = {
      ...software,
      sections: [...software.sections, first.sections.find((s) => s.type === "datasets")!],
    };
    const sync = (cv: CanonicalCv) =>
      listed(build({ dataciteOutputs: [datacite("Software")] }, cv));

    it("lists it once again", () => {
      expect(listed(twice)).toEqual([`software ${NEW}`, `datasets ${OLD}`]);
      expect(sync(twice)).toEqual([`software ${NEW}`]);
    });

    it("lists it once again when the entry carries another version's DOI", () => {
      const version = (doi: string, year: number) => ({
        ...datacite("Software"),
        doi,
        year,
        relatedDois: [CONCEPT],
      });
      const versions = [version(VERSION, 2024), version("10.5281/zenodo.12", 2025)];
      const newest = build({ dataciteOutputs: versions });
      const both = { ...newest, sections: [...newest.sections, ...twice.sections.slice(-1)] };
      expect(listed(both)).toHaveLength(2);
      expect(listed(build({ dataciteOutputs: versions }, both))).toEqual([
        "software dataset:datacite:10-5281-zenodo-12",
      ]);
    });

    it("keeps the entry on show when the other's section is hidden", () => {
      const sections = twice.sections.map((s) =>
        s.type === "software" ? { ...s, visible: false } : s,
      );
      expect(sync({ ...twice, sections })).toContain(`datasets ${OLD}`);
    });

    it("keeps the entry on show when the other is left out of the view", () => {
      const software = twice.sections.find((s) => s.type === "software")!;
      const display = { ...twice.display, excludedItems: { [software.id]: [NEW] } };
      expect(sync({ ...twice, display })).toContain(`datasets ${OLD}`);
    });

    it("keeps the entry on show when the other, left out of the view, changes section", () => {
      const datasets = build({ dataciteOutputs: [datacite("Dataset")] }).sections.find(
        (s) => s.type === "datasets",
      )!;
      const old = first.sections.find((s) => s.type === "datasets")!.items;
      const previous: CanonicalCv = {
        ...first,
        display: { ...first.display, excludedItems: { [datasets.id]: [NEW] } },
        sections: [{ ...datasets, items: [...datasets.items, ...old] }],
      };
      expect(sync(previous)).toContain(`datasets ${OLD}`);
    });

    it('keeps an entry marked "not mine"', () => {
      const again = build(
        { dataciteOutputs: [datacite("Software")] },
        setItemNotMine(twice, "datasets", OLD, true),
      );
      const old = again.sections.flatMap((s) => s.items).find((it) => it.id === OLD);
      expect(old).toMatchObject({ notMine: true });
    });

    it("keeps the one the owner shows when they hid the other", () => {
      expect(sync(setItemIncluded(twice, "software", NEW, false)).sort()).toEqual([
        `datasets ${OLD}`,
        `software ${NEW} (hidden)`,
      ]);
    });
  });

  it("is listed once when OpenAIRE gives it a new id along with the new type", () => {
    const moved: OpenaireOutput = { ...openaire, openaireId: "v2", type: "software" };
    expect(listed(build({ openaireOutputs: [moved] }, first))).toEqual([
      "software dataset:openaire:v2",
    ]);
  });

  describe("beside another deposit, while OpenAIRE does not answer", () => {
    const OTHER = "dataset:openaire:b";
    const replace = (title: string) => {
      const other = { ...openaire, openaireId: "b", doi: "10.5281/zenodo.50", title, year: 2020 };
      const previous = build({ openaireOutputs: [openaire, other] });
      const rebuilt = build({ dataciteOutputs: [datacite("Dataset")] }, previous);
      return listed(keepItemsOfFailedSources(rebuilt, previous, new Set(["openaire" as const])));
    };

    it("keeps its place", () => {
      expect(replace("Another one")).toEqual([`datasets ${NEW}`, `datasets ${OTHER}`]);
    });
  });

  it.each([
    ["another section, hidden", "Software", false],
    ["the same section, hidden", "Dataset", false],
    ["the same section, on show too", "Dataset", true],
  ])(
    "puts back the one the owner shows when neither source answers, beside the other in %s",
    (_, type, isShown) => {
      // The entry stored by the sync that replaced the other still names it.
      const replacing = build({ dataciteOutputs: [datacite(type)] }, first);
      const old = first.sections.find((s) => s.type === "datasets")!;
      const inPlace = replacing.sections.find((s) => s.type === "datasets");
      const both: CanonicalCv = {
        ...replacing,
        sections: [
          ...replacing.sections.filter((s) => s !== inPlace),
          { ...old, items: [...(inPlace?.items ?? []), ...old.items] },
        ],
      };
      const section = type === "Software" ? "software" : "datasets";
      const curated = setItemIncluded(both, section, NEW, isShown);
      const previous = addManualEntry(curated, "datasets", "Typed", "m1");
      const failed = new Set(["datacite", "openaire"] as const);
      const kept = keepItemsOfFailedSources(build({}, previous), previous, failed);
      expect(listed(kept)).toContain(`datasets ${OLD}`);
      expect(listed(kept)).toContain(`${section} ${NEW}${isShown ? "" : " (hidden)"}`);
    },
  );

  it("keeps the last dataset when no other deposit took its place", () => {
    const other = { ...datacite("Software"), doi: "10.5281/zenodo.99", relatedDois: [] };
    const ids = build({ dataciteOutputs: [other] }, first).sections.flatMap((s) =>
      s.items.map((it: CvItem) => it.id),
    );
    expect(ids).toContain(OLD);
  });
});
