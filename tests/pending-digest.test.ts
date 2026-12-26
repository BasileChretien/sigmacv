import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ updateMany: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { user: { updateMany: mocks.updateMany } } }));

import {
  PENDING_IDS_MAX,
  clearPendingFindings,
  digestFindings,
  newItemIds,
  recordPendingFindings,
} from "@/lib/email/pendingDigest";
import { CanonicalCvSchema, type CanonicalCv } from "@/lib/canonical/schema";

interface ItemSpec {
  id: string;
  title?: string;
  doi?: string;
  included?: boolean;
  notMine?: boolean;
  flag?: string;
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

describe("newItemIds", () => {
  it("returns what the previous document did not have", () => {
    const prev = makeCv([{ id: "W1" }, { id: "W2" }]);
    expect(newItemIds(prev, makeCv([{ id: "W1" }, { id: "W3" }]))).toEqual(["W3"]);
    expect(newItemIds(prev, prev)).toEqual([]);
  });

  it("does not take a record OpenAlex merged under a new id for a new work", () => {
    const prev = makeCv([{ id: "W1", doi: "10.1/ABC" }]);
    const next = makeCv([
      { id: "W9", doi: "https://doi.org/10.1/abc" },
      { id: "W3", doi: "10.1/new" },
    ]);
    expect(newItemIds(prev, next)).toEqual(["W3"]);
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

  it("counts an entry without a title", () => {
    expect(digestFindings(makeCv([{ id: "a" }]), ["a"]).added).toHaveLength(1);
  });
});

describe("the stored findings", () => {
  it("are written only while the opt-in stands, capped, and never empty", async () => {
    await recordPendingFindings("u1", []);
    expect(mocks.updateMany).not.toHaveBeenCalled();
    const ids = Array.from({ length: PENDING_IDS_MAX + 5 }, (_, i) => `W${i}`);
    await recordPendingFindings("u1", ids);
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestOptIn: true },
      data: { digestPendingIds: { push: ids.slice(0, PENDING_IDS_MAX) } },
    });
  });

  it("are cleared when the owner opens the editor", async () => {
    await clearPendingFindings("u1");
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: "u1", digestPendingIds: { isEmpty: false } },
      data: { digestPendingIds: [] },
    });
  });
});
