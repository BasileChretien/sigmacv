import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { keepItemsOfFailedSources, type KeptSource } from "@/lib/cv/keepOnFailure";
import { mergeOwnerEdits } from "@/lib/canonical/mergeEdits";
import { projectCvForPublic, projectCvForPreview } from "@/lib/cv/publicProjection";
import type { CanonicalCv, CvItem } from "@/lib/canonical/schema";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

type Args = Parameters<typeof buildCanonicalCv>[0];

const BASE: Args = {
  id: "cv_1",
  resolved: { orcid: "0000-0002-1825-0097", authorIds: ["A1"], displayName: "Josiah Carberry" },
  works: [],
  now: "2026-12-26T00:00:00.000Z",
};
const DEPOSIT = {
  doi: "10.5281/zenodo.1",
  title: "Cracked pottery measurements",
  type: "Dataset",
  year: 2024,
};
const OTHER = {
  openaireId: "oa1",
  title: "Other data",
  type: "dataset" as const,
  doi: "10.9/other",
  year: 2023,
};
const JOB = { putCode: "7", organization: "Brown University", startYear: 2020 };

const build = (args: Partial<Args>) => buildCanonicalCv({ ...BASE, ...args });
const items = (cv: CanonicalCv, type: string) =>
  cv.sections.filter((s) => s.type === type).flatMap((s) => s.items);
const ids = (cv: CanonicalCv, type: string) => items(cv, type).map((it) => it.id);
const failed = (...sources: KeptSource[]) => new Set(sources);
/** `cv` with `change` applied to the item `id`. */
const edit = (cv: CanonicalCv, id: string, change: Partial<CvItem>): CanonicalCv => ({
  ...cv,
  sections: cv.sections.map((s) => ({
    ...s,
    items: s.items.map((it) => (it.id === id ? { ...it, ...change } : it)),
  })),
});
const DEPOSIT_ID = "dataset:datacite:10-5281-zenodo-1";

/** An OpenAlex work, as the build would receive the deposit's copy. */
function openAlexCopy(over: Partial<OpenAlexWork>): OpenAlexWork {
  const work = (worksFixture as unknown as OpenAlexWork[])[0]!;
  return { ...work, id: "https://openalex.org/W999", ...over };
}

describe("keepItemsOfFailedSources", () => {
  const previous = build({ dataciteOutputs: [DEPOSIT], openaireOutputs: [OTHER] });

  it("keeps a CV's DataCite datasets when DataCite did not answer", () => {
    const rebuilt = build({ previous, openaireOutputs: [OTHER] });
    expect(ids(rebuilt, "datasets")).not.toContain(DEPOSIT_ID); // the loss this prevents
    const kept = keepItemsOfFailedSources(rebuilt, previous, failed("datacite"));
    expect(ids(kept, "datasets")).toEqual(ids(previous, "datasets"));
    expect(items(kept, "datasets").map((it) => it.order)).toEqual([0, 1]);
    expect(kept.provenance.sources).toContain("datacite");
  });

  it("lets a dataset go when DataCite answered without it", () => {
    const rebuilt = build({ previous, openaireOutputs: [OTHER] });
    expect(keepItemsOfFailedSources(rebuilt, previous, failed())).toBe(rebuilt);
    const otherFailed = keepItemsOfFailedSources(rebuilt, previous, failed("dblp"));
    expect(ids(otherFailed, "datasets")).not.toContain(DEPOSIT_ID);
  });

  it("changes nothing on a first build, or when the source had brought nothing", () => {
    const first = build({ openaireOutputs: [OTHER] });
    expect(keepItemsOfFailedSources(first, null, failed("datacite"))).toBe(first);
    expect(keepItemsOfFailedSources(first, first, failed("datacite"))).toBe(first);
  });

  it("keeps an emptied Publications section, with what the owner chose for it", () => {
    const dataset = build({ dataciteOutputs: [DEPOSIT] });
    const before = {
      ...dataset,
      sections: dataset.sections.map((s) =>
        s.type === "publications" ? { ...s, visible: false } : s,
      ),
    };
    const works = [openAlexCopy({ doi: `https://doi.org/${DEPOSIT.doi}` })];
    const rebuilt = build({ previous: before, works, now: "2026-12-27T00:00:00.000Z" });
    expect(ids(rebuilt, "publications")).toHaveLength(1);
    const kept = keepItemsOfFailedSources(rebuilt, before, failed("datacite"));
    expect(kept.sections.find((s) => s.type === "publications")).toMatchObject({
      visible: false,
      items: [],
    });
  });

  it("keeps the owner's choices on a kept item", () => {
    const curated = edit(previous, DEPOSIT_ID, { included: false, notMine: true });
    const rebuilt = build({ previous: curated, openaireOutputs: [OTHER] });
    const kept = keepItemsOfFailedSources(rebuilt, curated, failed("datacite"));
    expect(items(kept, "datasets").find((it) => it.id === DEPOSIT_ID)).toMatchObject({
      included: false,
      notMine: true,
    });
  });

  it("does not list the OpenAIRE copy of a kept deposit beside it", () => {
    const copy = { ...OTHER, openaireId: "oa2", doi: DEPOSIT.doi };
    const rebuilt = build({ previous, openaireOutputs: [OTHER, copy] });
    expect(ids(rebuilt, "datasets")).toContain("dataset:openaire:oa2");
    const kept = keepItemsOfFailedSources(rebuilt, previous, failed("datacite"));
    expect(ids(kept, "datasets")).toEqual(ids(previous, "datasets"));
  });

  it("does not list OpenAlex's copy under a sibling DOI, but keeps an article of that title", () => {
    const dataset = openAlexCopy({
      doi: "https://doi.org/10.5281/zenodo.2",
      title: DEPOSIT.title,
      display_name: DEPOSIT.title,
      type: "dataset",
    } as Partial<OpenAlexWork>);
    const article = openAlexCopy({
      id: "https://openalex.org/W998",
      doi: "https://doi.org/10.1/article",
      title: DEPOSIT.title,
      display_name: DEPOSIT.title,
    } as Partial<OpenAlexWork>);
    const rebuilt = build({ previous, openaireOutputs: [OTHER], works: [dataset, article] });
    const count = (cv: CanonicalCv, id: string) =>
      cv.sections.flatMap((s) => s.items).filter((it) => it.id.endsWith(id)).length;
    expect([count(rebuilt, "W999"), count(rebuilt, "W998")]).toEqual([1, 1]);
    const kept = keepItemsOfFailedSources(rebuilt, previous, failed("datacite"));
    expect([count(kept, "W999"), count(kept, "W998")]).toEqual([0, 1]);
  });

  it.each([
    ["Zenodo's version DOI", "10.5281/zenodo.2", "Zenodo"],
    ["no DOI and another publisher name", undefined, "Zenodo (CERN)"],
    ["the DOI of one file of the deposit", `${DEPOSIT.doi}/file1`, "Zenodo"],
  ])("does not list the OpenAIRE copy that carries %s", (_case, doi, publisher) => {
    const title = doi?.endsWith("file1") ? "measurements.csv" : DEPOSIT.title;
    const copy = { ...OTHER, openaireId: "oa2", title, doi, publisher };
    const rebuilt = build({ previous, openaireOutputs: [OTHER, copy] });
    expect(ids(rebuilt, "datasets")).toContain("dataset:openaire:oa2");
    const kept = keepItemsOfFailedSources(rebuilt, previous, failed("datacite"));
    expect(ids(kept, "datasets")).toEqual(ids(previous, "datasets"));
  });

  describe("a new version or namesake of a kept software deposit, under a sibling DOI", () => {
    /** The other sources' items left beside the kept deposit `title` when they bring `copy`. */
    function leftBeside(title: string, copy: string): string[] {
      const deposit = { ...DEPOSIT, title, type: "Software", publisher: "Zenodo" };
      const creators = [{ name: "Carberry, Josiah" }];
      const before = build({ dataciteOutputs: [{ ...deposit, creators }] });
      const work = openAlexCopy({
        doi: "https://doi.org/10.5281/zenodo.2",
        title: copy,
        display_name: copy,
        type: "software",
      } as Partial<OpenAlexWork>);
      const output = { ...OTHER, openaireId: "oa2", title: copy, type: "software" as const };
      const kept = (over: Partial<Args>) =>
        keepItemsOfFailedSources(build({ previous: before, ...over }), before, failed("datacite"))
          .sections.flatMap((s) => s.items)
          .map((it) => it.id);
      const both = [
        ...kept({ works: [work] }),
        ...kept({ openaireOutputs: [{ ...output, publisher: "Zenodo" }] }),
      ];
      expect(both.filter((id) => id === DEPOSIT_ID)).toHaveLength(2);
      return both.filter((id) => id !== DEPOSIT_ID);
    }

    it.each([
      ["a short title", "SigmaCV", "SigmaCV"],
      ["GitHub's version titles", "owner/repo: v2.0", "owner/repo: v1.0"],
      ["a longer one", "owner/a-long-repository: v2.0.1", "owner/a-long-repository: v1.0"],
      ["a version on one side only", "SigmaCV", "SigmaCV v0.4.0"],
      ["a version without a dot", "owner/repo: v2", "owner/repo: v1 - first release"],
    ])("does not list it: %s", (_case, title, copy) => {
      expect(leftBeside(title, copy)).toEqual([]);
    });

    it.each([
      ["a title that only starts alike", "SigmaCV", "Sigma"],
      ["a title inside a longer one", "Data on pots", "Data"],
      ["another repository", "owner/repo: v2.0", "owner/repo2: v2.0"],
      ["notes of another date", "Field notes 12.03.2024", "Field notes 15.06.2025"],
      ["another area, not a version", "Macaque V1 recordings", "Macaque V4 recordings"],
      ["another numbered table", "Table 1.1 - Age", "Table 2.1 - Income"],
    ])("still lists %s", (_case, title, copy) => {
      expect(leftBeside(title, copy)).toHaveLength(2);
    });
  });

  it.each([
    ["its DOI", DEPOSIT.doi],
    ["a version DOI of it", "10.5281/zenodo.2"],
  ])("keeps the owner's word on an OpenAIRE entry DataCite lists later, under %s", (_case, doi) => {
    // DataCite did not answer when the deposit first came in, so OpenAIRE's entry did.
    const copy = { ...OTHER, openaireId: "oa2", title: DEPOSIT.title, doi };
    const first = build({ openaireOutputs: [OTHER, copy] });
    const judged = edit(first, "dataset:openaire:oa2", { included: false, notMine: true });
    const next = build({
      previous: judged,
      openaireOutputs: [OTHER, copy],
      dataciteOutputs: [{ ...DEPOSIT, relatedDois: ["10.5281/zenodo.2"] }],
    });
    expect(ids(next, "datasets")).not.toContain("dataset:openaire:oa2");
    const deposit = items(next, "datasets").find((it) => it.id === DEPOSIT_ID);
    expect(deposit).toMatchObject({ included: false, notMine: true });
  });

  describe("while OpenAIRE answers with part of its list only, sync after sync", () => {
    /** Whether a new OpenAlex dataset `title` is listed, given OpenAIRE's `held` entry. */
    function listsNew(title: string, held: string, answered: boolean): boolean {
      const entry = { ...OTHER, title: held, publisher: "Zenodo" };
      const before = build({ openaireOutputs: [entry] });
      const work = openAlexCopy({
        doi: "https://doi.org/10.5281/zenodo.77",
        title,
        display_name: title,
        type: "dataset",
      } as Partial<OpenAlexWork>);
      const openaireOutputs = answered ? [entry] : [];
      const rebuilt = build({ previous: before, openaireOutputs, works: [work] });
      const kept = keepItemsOfFailedSources(rebuilt, before, failed("openaire"));
      expect(kept.sections.flatMap((s) => s.items).map((it) => it.id)).toContain(
        "dataset:openaire:oa1",
      );
      return kept.sections.some((s) => s.items.some((it) => it.id === "W999"));
    }

    it.each([
      ["in the part received", true],
      ["in the part cut off", false],
    ])("lists a new dataset of a like short title: the old one is %s", (_case, answered) => {
      expect(listsNew("Macaque V4 recordings", "Macaque V1 recordings", answered)).toBe(true);
      expect(listsNew("Data", "Data", answered)).toBe(true);
    });

    it("lists a new dataset of the same long title when the old one was received", () => {
      const title = "Cracked pottery measurements";
      expect(listsNew(title, title, true)).toBe(true);
    });
  });

  it("reads a hostile title in no time", () => {
    const title = `${" v1.1".repeat(900)}\nx`;
    const copy = { ...OTHER, openaireId: "oa2", title };
    const rebuilt = build({ previous, openaireOutputs: [OTHER, copy] });
    const start = performance.now();
    keepItemsOfFailedSources(rebuilt, previous, failed("datacite"));
    expect(performance.now() - start).toBeLessThan(500);
  });

  describe("when OpenAIRE had listed several DOIs of one deposit", () => {
    const [CONCEPT, V1, V2] = ["10.5281/zenodo.1", "10.5281/zenodo.2", "10.5281/zenodo.3"];
    const product = (openaireId: string, doi: string) => ({ ...OTHER, openaireId, doi });
    const record = (doi: string, year: number) => ({
      ...DEPOSIT,
      doi,
      year,
      relatedDois: [CONCEPT],
    });
    const hidden = { included: false };
    const notMine = { included: false, notMine: true };

    /** The DataCite entry that replaces OpenAIRE's, whose items took the `decisions`. */
    function replacing(
      listed: { id: string; doi: string; decision?: Partial<CvItem> }[],
      records: ReturnType<typeof record>[],
    ) {
      const openaireOutputs = listed.map(({ id, doi }) => product(id, doi));
      const previous = listed.reduce(
        (cv, { id, decision }) => edit(cv, `dataset:openaire:${id}`, decision ?? {}),
        build({ openaireOutputs }),
      );
      const all = items(build({ previous, openaireOutputs, dataciteOutputs: records }), "datasets");
      expect(all).toHaveLength(1);
      return all[0];
    }

    it.each([
      ["the concept and the version", [record(CONCEPT, 2024), record(V1, 2024)]],
      ["two versions and no concept", [record(V1, 2023), record(V2, 2024)]],
    ])("follows the decision on a version DataCite's list folds away: %s", (_case, records) => {
      const listed = [{ id: "v1", doi: V1, decision: notMine }];
      expect(replacing(listed, records)).toMatchObject(notMine);
    });

    it("keeps the deposit shown when the owner hid one of its entries and showed the other", () => {
      const records = [record(CONCEPT, 2024), record(V1, 2024)];
      const concept = { id: "c", doi: CONCEPT, decision: hidden };
      for (const doi of [V1, CONCEPT]) {
        const shown = { id: "other", doi };
        expect(replacing([concept, shown], records)).toMatchObject({ included: true });
        expect(replacing([shown, concept], records)).toMatchObject({ included: true });
      }
    });

    it("prefers a not-mine to a plain hide when none is shown", () => {
      const listed = [
        { id: "c", doi: CONCEPT, decision: hidden },
        { id: "v1", doi: V1, decision: notMine },
      ];
      expect(replacing(listed, [record(CONCEPT, 2024), record(V1, 2024)])).toMatchObject(notMine);
    });

    it("notes the replaced entries for that sync only, and never in public", () => {
      const openaireOutputs = [product("c", CONCEPT)];
      const dataciteOutputs = [record(CONCEPT, 2024)];
      const previous = build({ openaireOutputs });
      const replacing = build({ previous, openaireOutputs, dataciteOutputs });
      const noted = (cv: CanonicalCv) => items(cv, "datasets").map((it) => it.meta.replaces);
      expect(noted(replacing)).toEqual([["dataset:openaire:c"]]);
      expect(noted(projectCvForPublic(replacing))).toEqual([undefined]);
      expect(noted(projectCvForPreview(replacing))).toEqual([undefined]);
      const next = build({ previous: replacing, openaireOutputs, dataciteOutputs });
      expect(noted(next)).toEqual([undefined]);
    });

    describe("and the owner changes one while the sync that replaces it runs", () => {
      const records = [record(CONCEPT, 2024), record(V1, 2024)];
      const shown = { included: true, notMine: false };
      const bothHidden = { c: hidden, v1: hidden };

      /** The entry stored, given what was decided before that sync and during it. */
      function stored(
        before: Record<string, Partial<CvItem>>,
        during: Record<string, Partial<CvItem>>,
      ) {
        const decide = (cv: CanonicalCv, decisions: Record<string, Partial<CvItem>>) =>
          Object.entries(decisions).reduce(
            (acc, [id, decision]) => edit(acc, `dataset:openaire:${id}`, decision),
            cv,
          );
        const openaireOutputs = Object.keys(before).map((id) =>
          product(id, id === "c" ? CONCEPT : V1),
        );
        const base = decide(build({ openaireOutputs }), before);
        const built = build({ previous: base, openaireOutputs, dataciteOutputs: records });
        const all = items(mergeOwnerEdits(base, decide(base, during), built), "datasets");
        expect(all).toHaveLength(1);
        expect(all[0]!.id).toMatch(/^dataset:datacite:/);
        return all[0];
      }

      it.each([
        ["show it again", { c: hidden }, { c: shown }, shown],
        ["hide it", { c: shown }, { c: hidden }, hidden],
        ["mark it not mine", { c: shown }, { c: notMine }, notMine],
        ["hide it, listed under a version DOI", { v1: shown }, { v1: hidden }, hidden],
        ["show it, listed under a version DOI", { v1: hidden }, { v1: shown }, shown],
        ["hide the one still shown", { c: hidden, v1: shown }, { v1: hidden }, hidden],
        ["show one of two hidden", bothHidden, { v1: shown }, shown],
        ["show the hidden one beside a not-mine", { c: hidden, v1: notMine }, { c: shown }, shown],
        [
          "hide the one still shown and move the other",
          { c: hidden, v1: shown },
          { c: { order: 1 }, v1: { ...hidden, order: 0 } },
          hidden,
        ],
        ["hide a double of one shown", { c: shown, v1: shown }, { v1: hidden }, shown],
      ])("keeps the last word when they %s", (_case, before, during, expected) => {
        expect(stored(before, during)).toMatchObject(expected);
      });
    });
  });

  it("puts several kept items back in the owner's order, and new ones last", () => {
    const second = { ...DEPOSIT, doi: "10.5281/zenodo.50", title: "Kiln temperature logs" };
    const third = { ...DEPOSIT, doi: "10.5281/zenodo.60", title: "Glaze recipes, tested" };
    const all = build({ dataciteOutputs: [DEPOSIT, second, third], openaireOutputs: [OTHER] });
    // The owner moved the OpenAIRE dataset to third place.
    const rank = [ids(all, "datasets")[0]!, ids(all, "datasets")[1]!, "dataset:openaire:oa1"];
    const arranged: CanonicalCv = {
      ...all,
      sections: all.sections.map((s) =>
        s.type !== "datasets"
          ? s
          : {
              ...s,
              items: [...s.items]
                .sort((a, b) => (rank.indexOf(a.id) + 1 || 9) - (rank.indexOf(b.id) + 1 || 9))
                .map((it, order) => ({ ...it, order })),
            },
      ),
    };
    const fresh = { ...OTHER, openaireId: "oa9", title: "Something new entirely", doi: "10.9/new" };
    const rebuilt = build({ previous: arranged, openaireOutputs: [OTHER, fresh] });
    const kept = keepItemsOfFailedSources(rebuilt, arranged, failed("datacite"));
    expect(ids(kept, "datasets")).toEqual([...ids(arranged, "datasets"), "dataset:openaire:oa9"]);
  });

  it("keeps a publication whose OpenAlex id changed, with what the owner decided", () => {
    const paper = { key: "conf/x/1", title: "A talk", doi: "10.1/talk" };
    const work = (n: string) =>
      openAlexCopy({ id: `https://openalex.org/${n}`, doi: "https://doi.org/10.1/talk" });
    const before = build({ dblpConferencePapers: [paper], works: [work("W1")] });
    const oldId = ids(before, "publications")[0]!;
    const decided = edit(before, oldId, { included: false, notMine: true });
    const rebuilt = build({ previous: decided, works: [work("W2")] });
    const kept = keepItemsOfFailedSources(rebuilt, decided, failed("dblp"));
    expect(items(kept, "publications")).toMatchObject([{ notMine: true, included: false }]);
    expect(ids(kept, "publications")[0]).not.toBe(oldId);
  });

  it("keeps ORCID positions on a CV that also has one typed in by hand", () => {
    const withJob = build({ employments: [JOB] });
    const manual: CvItem = {
      ...items(withJob, "positions")[0]!,
      id: "manual:1",
      source: "manual",
      displayText: "Visiting fellow",
      order: 1,
    };
    const before: CanonicalCv = {
      ...withJob,
      sections: withJob.sections.map((s) =>
        s.type === "positions" ? { ...s, items: [...s.items, manual] } : s,
      ),
    };
    // OpenAlex's guess at the same employer appears once ORCID is silent.
    const rebuilt = build({
      previous: before,
      resolved: { ...BASE.resolved, affiliations: [{ institution: "Brown University" }] } as never,
    });
    expect(ids(rebuilt, "positions").sort()).toEqual([
      "manual:1",
      "position:openalex:brown-university",
    ]);
    const kept = keepItemsOfFailedSources(rebuilt, before, failed("orcid.positions"));
    expect(ids(kept, "positions")).toEqual(["position:orcid:7", "manual:1"]);
  });

  it("does not list Crossref's copy of a kept ORCID grant", () => {
    const funding = { putCode: "3", title: "Pottery", organization: "NSF", awardId: "AB-12" };
    const before = build({ fundings: [funding] });
    const rebuilt = build({
      previous: before,
      crossrefGrants: [{ doi: "10.35802/1", award: "ab-12", title: "Pottery" }],
    });
    const kept = keepItemsOfFailedSources(rebuilt, before, failed("orcid.fundings"));
    expect(ids(kept, "grants")).toEqual(["grant:orcid:3"]);
  });

  it("every prefix is one the build really gives its items", () => {
    const all = build({
      dataciteOutputs: [DEPOSIT],
      openaireOutputs: [OTHER],
      dblpConferencePapers: [{ key: "conf/x/1", title: "A talk" }],
      crossrefGrants: [{ doi: "10.35802/9", title: "Grant" }],
      crossrefPeerReviews: [{ doi: "10.7/review" }],
      employments: [JOB],
      education: [JOB],
      distinctions: [JOB],
      invitedPositions: [JOB],
      service: [JOB],
      peerReviews: [{ organization: "Journal", count: 2 }],
      fundings: [{ putCode: "3", title: "Pottery" }],
      patents: [{ source: "orcid", title: "Kiln", applicants: [], inventors: [], sourceId: "5" }],
    });
    const everySource = failed(
      "datacite",
      "openaire",
      "dblp",
      "crossref.grants",
      "crossref.reviews",
      "orcid.positions",
      "orcid.education",
      "orcid.distinctions",
      "orcid.invited",
      "orcid.service",
      "orcid.peerReviews",
      "orcid.fundings",
      "orcid.patents",
    );
    // Sections emptied but present: each source's items can only come from this step.
    const emptied = { ...all, sections: all.sections.map((s) => ({ ...s, items: [] })) };
    const kept = keepItemsOfFailedSources(emptied, all, everySource);
    const idsOf = (cv: CanonicalCv) => cv.sections.flatMap((s) => s.items.map((it) => it.id));
    expect(idsOf(kept)).toEqual(idsOf(all));
    expect(idsOf(all)).toHaveLength(everySource.size);
  });
});
