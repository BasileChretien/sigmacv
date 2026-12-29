import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn(), deleteMany: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { lateDataciteAnswer: mocks } }));

import { lateDataciteAnswers } from "@/lib/cv/lateDatacite";
import type { DataciteOutput } from "@/lib/datacite/client";

const ORCID = "0000-0002-1825-0097";
const DAY = 24 * 60 * 60 * 1000;
const FULL: DataciteOutput = {
  doi: "10.5281/zenodo.1",
  title: "Kiln log",
  type: "Software",
  year: 2024,
  publisher: "Zenodo",
  relatedDois: ["10.5281/zenodo.2"],
  linkedDois: ["10.1/paper"],
  creators: [{ name: "Carberry, Josiah", orcid: ORCID }, { name: "Doe, J." }],
  repositoryUrl: "https://github.com/u/r",
  version: "1.2.0",
  license: "MIT",
  fileDois: ["10.5281/zenodo.1/a"],
};
const row = (over: object = {}) => ({
  userId: "u1",
  orcid: ORCID,
  outputs: [FULL],
  answeredAt: new Date(Date.now() - DAY),
  ...over,
});
const late = lateDataciteAnswers("u1", ORCID);

describe("the DataCite answer kept for the next sync", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("comes back whole, once", async () => {
    const kept = row();
    mocks.findUnique.mockResolvedValue(kept);
    expect(await late.take()).toEqual([FULL]);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", answeredAt: kept.answeredAt },
    });
  });

  it("comes back empty when DataCite listed nothing", async () => {
    mocks.findUnique.mockResolvedValue(row({ outputs: [] }));
    expect(await late.take()).toEqual([]);
  });

  it("is null when nothing was kept", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await late.take()).toBeNull();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["older than a week", { answeredAt: new Date(Date.now() - 8 * DAY) }],
    ["about another iD", { orcid: "0000-0001-5109-3700" }],
    ["of a shape this version does not know", { outputs: [{ doi: 1 }] }],
  ])("is deleted and not used when %s", async (_why, over) => {
    mocks.findUnique.mockResolvedValue(row(over));
    expect(await late.take()).toBeNull();
    expect(mocks.deleteMany).toHaveBeenCalledTimes(1);
  });

  it("is stored in the account's one row", async () => {
    await late.keep([FULL]);
    const { where, create, update } = mocks.upsert.mock.calls[0]![0];
    expect(where).toEqual({ userId: "u1" });
    expect(update).toMatchObject({ orcid: ORCID, outputs: [FULL] });
    expect(create).toEqual({ userId: "u1", ...update });
  });

  it("never fails a sync", async () => {
    mocks.findUnique.mockRejectedValue(new Error("db down"));
    mocks.upsert.mockRejectedValue(new Error("no such account"));
    expect(await late.take()).toBeNull();
    await expect(late.keep([FULL])).resolves.toBeUndefined();
  });
});
