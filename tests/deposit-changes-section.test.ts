import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addManualEntry, setItemIncluded } from "@/lib/canonical/curate";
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

    it("keeps the one the owner shows when they hid the other", () => {
      expect(sync(setItemIncluded(twice, "software", NEW, false))).toEqual([
        `software ${NEW} (hidden)`,
        `datasets ${OLD}`,
      ]);
    });
  });

  it("keeps the last dataset when no other deposit took its place", () => {
    const other = { ...datacite("Software"), doi: "10.5281/zenodo.99", relatedDois: [] };
    const ids = build({ dataciteOutputs: [other] }, first).sections.flatMap((s) =>
      s.items.map((it: CvItem) => it.id),
    );
    expect(ids).toContain(OLD);
  });
});
