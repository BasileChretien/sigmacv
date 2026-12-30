import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ updateMany: vi.fn(), findUnique: vi.fn() }));
vi.mock("@/lib/db", () => ({
  prisma: { user: { updateMany: mocks.updateMany, findUnique: mocks.findUnique } },
}));

import {
  PENDING_IDS_MAX,
  clearPendingFindings,
  digestFindings,
  newItemIds,
  recordScheduledSync,
} from "@/lib/email/pendingDigest";
import { CanonicalCvSchema, type CanonicalCv } from "@/lib/canonical/schema";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { keepItemsOfFailedSources } from "@/lib/cv/keepOnFailure";

interface ItemSpec {
  id: string;
  title?: string;
  doi?: string;
  included?: boolean;
  notMine?: boolean;
  flag?: string;
  reviewedAt?: string;
}

function makeCv(items: ItemSpec[], visible = true): CanonicalCv {
  return CanonicalCvSchema.parse({
    schemaVersion: 2,
    id: "cv1",
    owner: { orcid: "0000-0002-7483-2489", openAlexAuthorIds: [], displayName: "B C" },
    display: {},
    sections: [
      {
        id: "publications",
        type: "publications",
        title: "Publications",
        visible,
        order: 0,
        items: items.map((it) => ({
          id: it.id,
          source: "openalex",
          sourceId: it.id,
          csl: { id: it.id, type: "article-journal", title: it.title, DOI: it.doi },
          included: it.included ?? true,
          notMine: it.notMine ?? false,
          reviewedAt: it.reviewedAt,
          order: 0,
          authoredBySelf: true,
          selfNameVariants: [],
          meta: it.flag ? { reviewFlag: it.flag } : {},
        })),
      },
    ],
    provenance: { generatedAt: "2026-06-11T00:00:00.000Z", sources: ["openalex"] },
  });
}

beforeEach(() => mocks.updateMany.mockReset().mockResolvedValue({ count: 1 }));

const FRESH = { known: [], pending: [] };

describe("newItemIds", () => {
  it("returns what the previous document did not have", () => {
    const prev = makeCv([{ id: "W1" }, { id: "W2" }]);
    expect(newItemIds(prev, makeCv([{ id: "W1" }, { id: "W3" }]), FRESH)).toEqual(["W3"]);
    expect(newItemIds(prev, prev, FRESH)).toEqual([]);
  });

  it("does not take a record OpenAlex merged under a new id for a new work", () => {
    const prev = makeCv([{ id: "W1", doi: "10.1/ABC" }]);
    const next = makeCv([
      { id: "W9", doi: "https://doi.org/10.1/abc" },
      { id: "W3", doi: "10.1/new" },
    ]);
    expect(newItemIds(prev, next, FRESH)).toEqual(["W3"]);
    // …unless the earlier id was still waiting to be announced.
    expect(newItemIds(prev, next, { known: [], pending: ["W1"] })).toEqual(["W9", "W3"]);
  });
});

describe("newItemIds, when a source did not answer", () => {
  type Args = Parameters<typeof buildCanonicalCv>[0];
  const base: Args = {
    id: "cv1",
    resolved: { orcid: "0000-0002-7483-2489", authorIds: ["A1"], displayName: "B C" },
    works: [],
    now: "2026-12-26T00:00:00.000Z",
  };
  const doi = "10.5281/zenodo.1";
  const title = "Measurements of something in Normandy";
  const deposit = { doi, title, type: "Dataset", year: 2024 };
  const openaireCopy = { openaireId: "oa1", doi, title, type: "dataset" as const, year: 2024 };
  const build = (args: Partial<Args>) => buildCanonicalCv({ ...base, ...args });
  const listed = (cv: CanonicalCv) => cv.sections.flatMap((s) => s.items.map((it) => it.id));

  it("does not announce the entries the sync kept, nor their return", () => {
    const before = build({ dataciteOutputs: [deposit] });
    const kept = keepItemsOfFailedSources(
      build({ dataciteOutputs: [], openaireOutputs: [openaireCopy] }),
      before,
      new Set(["datacite"] as const),
    );
    expect(listed(before)).toHaveLength(1);
    expect(listed(kept)).toEqual(listed(before));
    expect(newItemIds(before, kept, FRESH)).toEqual([]);
    expect(newItemIds(kept, before, FRESH)).toEqual([]);
  });

  it("does not take a dataset another source now lists for a new one", () => {
    const viaOpenaire = build({ openaireOutputs: [openaireCopy] });
    const viaDatacite = build({ dataciteOutputs: [deposit] });
    expect(listed(viaOpenaire)).not.toEqual(listed(viaDatacite));
    expect(newItemIds(viaOpenaire, viaDatacite, FRESH)).toEqual([]);
  });
});

describe("digestFindings", () => {
  it("separates what is on the CV from what waits for a decision", () => {
    const cv = makeCv([
      { id: "old", title: "Old" },
      { id: "a", title: "On <i>the</i> CV" },
      { id: "b", title: "Candidate", included: false, flag: "name-matched" },
      { id: "c", title: "Shown but doubtful", flag: "orcid-conflict" },
    ]);
    expect(digestFindings(cv, ["a", "b", "c", "gone"])).toEqual({
      added: ["On the CV"],
      toReview: 2,
    });
  });

  it("drops what the owner rejected or hid, or does not show", () => {
    const cv = makeCv([
      { id: "a", notMine: true, flag: "name-matched" },
      { id: "b", included: false },
    ]);
    expect(digestFindings(cv, ["a", "b"])).toEqual({ added: [], toReview: 0 });
    const hidden = makeCv([{ id: "a", title: "A" }], false);
    expect(digestFindings(hidden, ["a"])).toEqual({ added: [], toReview: 0 });
  });

  it("drops a candidate the owner has already settled", () => {
    const cv = makeCv([{ id: "a", flag: "orcid-doi", reviewedAt: "2026-06-11T00:00:00.000Z" }]);
    expect(digestFindings(cv, ["a"])).toEqual({ added: [], toReview: 0 });
  });

  it("counts an entry without a title", () => {
    expect(digestFindings(makeCv([{ id: "a" }]), ["a"]).added).toHaveLength(1);
  });
});

describe("the stored findings", () => {
  const stored = (digestKnownIds: string[], digestPendingIds: string[] = []) =>
    mocks.findUnique.mockResolvedValue({ digestKnownIds, digestPendingIds });

  it("are written only while the opt-in stands, and capped", async () => {
    stored(["old"]);
    const ids = Array.from({ length: PENDING_IDS_MAX + 5 }, (_, i) => `W${i}`);
    await recordScheduledSync("u1", makeCv([{ id: "old" }]), makeCv(ids.map((id) => ({ id }))));
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestOptIn: true },
      data: {
        digestKnownIds: ["old", ...ids],
        digestPendingIds: { push: ids.slice(0, PENDING_IDS_MAX) },
      },
    });
  });

  it("announce nothing from the first check, which has nothing to compare with", async () => {
    // Left alone for a year: what the first check brings is mostly not new.
    stored([]);
    const stale = makeCv([{ id: "W1" }]);
    const first = makeCv([{ id: "W1" }, { id: "older" }]);
    await recordScheduledSync("u1", stale, first);
    const data = mocks.updateMany.mock.calls[0]![0].data as { digestKnownIds: string[] };
    expect(data).toEqual({ digestKnownIds: ["W1", "older"] });
    mocks.updateMany.mockClear();
    // From the second check on, a new entry is news.
    stored(data.digestKnownIds);
    await recordScheduledSync("u1", first, makeCv([{ id: "W1" }, { id: "older" }, { id: "W2" }]));
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestOptIn: true },
      data: { digestKnownIds: ["W1", "older", "W2"], digestPendingIds: { push: ["W2"] } },
    });
  });

  it("do not announce entries back after their source failed for one sync", async () => {
    const full = makeCv([{ id: "W1" }, { id: "position:1" }]);
    const outage = makeCv([{ id: "W1" }]);
    stored([]);
    await recordScheduledSync("u1", full, outage);
    // Nothing found, but what the CV held is remembered.
    const data = mocks.updateMany.mock.calls[0]![0].data as { digestKnownIds: string[] };
    expect(data).toEqual({ digestKnownIds: ["W1", "position:1"] });
    mocks.updateMany.mockClear();
    stored(data.digestKnownIds);
    await recordScheduledSync("u1", outage, full);
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("are left alone when the account is gone", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await recordScheduledSync("u1", makeCv([]), makeCv([{ id: "W1" }]));
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("are cleared when the owner opens the editor", async () => {
    await clearPendingFindings("u1");
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestPendingIds: { isEmpty: false } },
      data: { digestPendingIds: [] },
    });
  });
});
