import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  deleteMany: vi.fn(),
  upsert: vi.fn(),
  cvFindUnique: vi.fn(),
}));
vi.mock("@/lib/db", () => ({
  prisma: { lateDataciteAnswer: mocks, cv: { findUnique: mocks.cvFindUnique } },
}));

import { lateDataciteAnswers, purgeExpiredLateAnswers } from "@/lib/cv/lateDatacite";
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
  answeredAt: new Date("2026-12-28T12:00:00Z"),
  ...over,
});
const NOW = new Date("2026-12-29T12:00:00Z");
/** `s` seconds after the sync under test began. */
const at = (s: number) => new Date(NOW.getTime() + s * 1000);

describe("the DataCite answer kept for the next sync", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers({ now: NOW });
    mocks.findUnique.mockResolvedValue(null);
    mocks.cvFindUnique.mockResolvedValue({ lastSyncedAt: at(-3600) });
  });
  afterEach(() => vi.useRealTimers());

  it("comes back whole, and stays until the sync that read it is stored", async () => {
    mocks.findUnique.mockResolvedValue(row());
    const late = lateDataciteAnswers("u1", ORCID);
    expect(await late.read()).toEqual([FULL]);
    expect(mocks.deleteMany).not.toHaveBeenCalled();
    vi.setSystemTime(at(15));
    await late.settle();
    // That one only: another search may have kept its answer since.
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", answeredAt: row().answeredAt },
    });
  });

  it("stays when it came after a sync had looked for one", async () => {
    const late = lateDataciteAnswers("u1", ORCID);
    expect(await late.read()).toBeNull();
    await late.settle();
    expect(mocks.deleteMany).not.toHaveBeenCalled();
  });

  it("goes unread when DataCite answered in time", async () => {
    await lateDataciteAnswers("u1", ORCID).settle();
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { userId: "u1", answeredAt: { lt: NOW } },
    });
  });

  it("comes back empty when DataCite listed nothing", async () => {
    mocks.findUnique.mockResolvedValue(row({ outputs: [] }));
    expect(await lateDataciteAnswers("u1", ORCID).read()).toEqual([]);
  });

  it("is null when nothing was kept", async () => {
    expect(await lateDataciteAnswers("u1", ORCID).read()).toBeNull();
  });

  it.each([
    ["older than a week", { answeredAt: new Date(NOW.getTime() - 8 * DAY) }],
    ["about another iD", { orcid: "0000-0001-5109-3700" }],
    ["of a shape this version does not know", { outputs: [{ doi: 1 }] }],
  ])("is not used when %s", async (_why, over) => {
    mocks.findUnique.mockResolvedValue(row(over));
    expect(await lateDataciteAnswers("u1", ORCID).read()).toBeNull();
  });

  it("is stored in the account's one row, dated from when it was asked", async () => {
    const late = lateDataciteAnswers("u1", ORCID);
    vi.setSystemTime(at(30));
    await late.keep([FULL]);
    const { where, create, update } = mocks.upsert.mock.calls[0]![0];
    expect(where).toEqual({ userId: "u1" });
    expect(update).toEqual({ orcid: ORCID, outputs: [FULL], answeredAt: NOW });
    expect(create).toEqual({ userId: "u1", ...update });
  });

  it("is stored after its own sync was", async () => {
    const late = lateDataciteAnswers("u1", ORCID);
    vi.setSystemTime(at(15));
    mocks.cvFindUnique.mockResolvedValue({ lastSyncedAt: at(15) });
    await late.settle();
    vi.setSystemTime(at(30));
    await late.keep([FULL]);
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("is dropped when a later sync was stored meanwhile", async () => {
    const late = lateDataciteAnswers("u1", ORCID);
    vi.setSystemTime(at(15));
    await late.settle();
    mocks.cvFindUnique.mockResolvedValue({ lastSyncedAt: at(25) });
    vi.setSystemTime(at(30));
    await late.keep([FULL]);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("does not replace the answer to a later search", async () => {
    const late = lateDataciteAnswers("u1", ORCID);
    mocks.findUnique.mockResolvedValue({ answeredAt: at(10) });
    vi.setSystemTime(at(30));
    await late.keep([FULL]);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("never fails a sync", async () => {
    mocks.deleteMany.mockRejectedValue(new Error("db down"));
    const late = lateDataciteAnswers("u1", ORCID);
    await expect(late.settle()).resolves.toBeUndefined();
    mocks.findUnique.mockRejectedValue(new Error("db down"));
    expect(await late.read()).toBeNull();
    await expect(late.keep([FULL])).resolves.toBeUndefined();
    await expect(late.settle()).resolves.toBeUndefined();
  });

  it("goes after a week, whether or not its owner syncs again", async () => {
    mocks.deleteMany.mockResolvedValue({ count: 2 });
    expect(await purgeExpiredLateAnswers(NOW)).toBe(2);
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { answeredAt: { lt: new Date(NOW.getTime() - 7 * DAY) } },
    });
    mocks.deleteMany.mockRejectedValue(new Error("db down"));
    expect(await purgeExpiredLateAnswers(NOW)).toBe(0);
  });
});
