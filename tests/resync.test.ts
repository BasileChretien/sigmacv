import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  findUnique: vi.fn(),
  recordScheduledSync: vi.fn(),
  isMailerConfigured: vi.fn(),
  syncCvForUser: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    cv: {
      findMany: mocks.findMany,
      updateMany: mocks.updateMany,
      update: mocks.update,
      findUnique: mocks.findUnique,
    },
  },
}));
vi.mock("@/lib/cv/sync", () => ({ syncCvForUser: mocks.syncCvForUser }));

vi.mock("@/lib/email/pendingDigest", () => ({ recordScheduledSync: mocks.recordScheduledSync }));
vi.mock("@/lib/email/mailer", () => ({ isMailerConfigured: mocks.isMailerConfigured }));
vi.mock("@/lib/log", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { acquireResyncLock, resyncDueCvs } from "@/lib/cv/resync";

beforeEach(() => {
  mocks.findMany.mockReset();
  mocks.updateMany.mockReset().mockResolvedValue({ count: 1 });
  mocks.update.mockReset().mockResolvedValue({});
  mocks.syncCvForUser.mockReset().mockResolvedValue({ cv: null, report: null });
  mocks.findUnique.mockReset();
  mocks.recordScheduledSync.mockReset().mockResolvedValue(undefined);
  mocks.isMailerConfigured.mockReset().mockReturnValue(true);
});

describe("acquireResyncLock", () => {
  it("is acquired only when exactly one row was updated (atomic CAS)", async () => {
    mocks.updateMany.mockResolvedValueOnce({ count: 1 });
    expect(await acquireResyncLock("x", 1000)).toBe(true);
    mocks.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await acquireResyncLock("x", 1000)).toBe(false);
  });
});

describe("resyncDueCvs", () => {
  it("syncs due CVs, skips missing ORCID, and isolates per-row failures", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "a", userId: "ua", lastSyncedAt: null, user: { orcid: "0000-A", name: "A" } },
      { id: "b", userId: "ub", lastSyncedAt: null, user: { orcid: null, name: "B" } },
      { id: "c", userId: "uc", lastSyncedAt: null, user: { orcid: "0000-C", name: "C" } },
    ]);
    mocks.syncCvForUser.mockImplementation(async ({ userId }: { userId: string }) => {
      if (userId === "uc") throw new Error("boom");
      return { cv: null, report: null };
    });

    const s = await resyncDueCvs({ paceMs: 0 });

    expect(s.scanned).toBe(3);
    expect(s.skipped).toBe(1); // b has no orcid
    expect(s.synced).toBe(1); // a
    expect(s.failed).toBe(1); // c threw
    expect(s.errors[0]).toContain("c:");
    expect(mocks.syncCvForUser).toHaveBeenCalledTimes(2);
  });

  it("counts a CV as locked (and skips sync) when the lock isn't acquired", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "a", userId: "ua", lastSyncedAt: null, user: { orcid: "0000-A", name: "A" } },
    ]);
    mocks.updateMany.mockResolvedValue({ count: 0 }); // already locked elsewhere

    const s = await resyncDueCvs({ paceMs: 0 });

    expect(s.locked).toBe(1);
    expect(s.synced).toBe(0);
    expect(mocks.syncCvForUser).not.toHaveBeenCalled();
  });

  it("returns an empty summary when nothing is due", async () => {
    mocks.findMany.mockResolvedValue([]);
    const s = await resyncDueCvs({ paceMs: 0 });
    expect(s).toMatchObject({ scanned: 0, synced: 0, skipped: 0, locked: 0, failed: 0 });
  });

  it("paces between rows and tolerates a lock-release failure", async () => {
    mocks.findMany.mockResolvedValue([
      { id: "a", userId: "ua", lastSyncedAt: null, user: { orcid: "0000-A", name: "A" } },
    ]);
    mocks.update.mockRejectedValue(new Error("release failed")); // release is best-effort
    const s = await resyncDueCvs({ paceMs: 1 }); // exercises the pacing delay
    expect(s.synced).toBe(1);
  });
});

describe("resyncDueCvs and the email updates", () => {
  const NOW = Date.parse("2026-06-11T12:00:00.000Z");
  const DAY = 24 * 60 * 60 * 1000;
  const doc = (...ids: string[]) => ({
    schemaVersion: 2,
    id: "cv1",
    owner: { orcid: "0000-0002-7483-2489", openAlexAuthorIds: [], displayName: "A" },
    display: {},
    sections: [
      {
        id: "publications",
        type: "publications",
        title: "Publications",
        visible: true,
        order: 0,
        items: ids.map((id) => ({
          id,
          source: "openalex",
          sourceId: id,
          included: true,
          notMine: false,
          order: 0,
          authoredBySelf: true,
          selfNameVariants: [],
          meta: {},
        })),
      },
    ],
    provenance: { generatedAt: "2026-06-11T00:00:00.000Z", sources: ["openalex"] },
  });
  const row = (digestOptIn: boolean) => ({
    id: "a",
    userId: "ua",
    lastSyncedAt: null,
    user: { orcid: "0000-A", name: "A", digestOptIn },
  });
  const where = () =>
    (mocks.findMany.mock.calls[0]![0] as { where: { OR: Array<Record<string, unknown>> } }).where
      .OR;

  it("also checks, weekly, the unpublished CVs whose owner an email can reach", async () => {
    mocks.findMany.mockResolvedValue([]);
    await resyncDueCvs({ now: NOW, paceMs: 0 });
    expect(where()).toEqual([
      {
        published: true,
        OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: new Date(NOW - DAY) } }],
      },
      {
        user: {
          digestOptIn: true,
          orcid: { not: null },
          OR: [
            { email: { not: null } },
            { contactEmail: { not: null }, contactEmailVerifiedAt: { not: null } },
          ],
        },
        OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: new Date(NOW - 7 * DAY) } }],
      },
    ]);
  });

  it("checks no unpublished CV while no email can be sent", async () => {
    mocks.isMailerConfigured.mockReturnValue(false);
    mocks.findMany.mockResolvedValue([]);
    await resyncDueCvs({ now: NOW, paceMs: 0 });
    expect(where()).toHaveLength(1);
  });

  it("keeps what the sync found for an opted-in owner, and only for them", async () => {
    mocks.findUnique.mockResolvedValue({ document: doc("W1") });
    mocks.syncCvForUser.mockResolvedValue({ cv: doc("W1", "W2"), report: null });
    mocks.findMany.mockResolvedValue([row(false)]);
    await resyncDueCvs({ paceMs: 0 });
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.recordScheduledSync).not.toHaveBeenCalled();
    mocks.findMany.mockResolvedValue([row(true)]);
    await resyncDueCvs({ paceMs: 0 });
    expect(mocks.recordScheduledSync).toHaveBeenCalledTimes(1);
    const [userId, before, after] = mocks.recordScheduledSync.mock.calls[0]!;
    expect(userId).toBe("ua");
    expect(before.sections[0].items).toHaveLength(1);
    expect(after.sections[0].items).toHaveLength(2);
  });

  it("announces nothing when there is no earlier document to compare with", async () => {
    mocks.findMany.mockResolvedValue([row(true)]);
    mocks.syncCvForUser.mockResolvedValue({ cv: doc("W1"), report: null });
    for (const before of [null, { document: { nonsense: true } }]) {
      mocks.findUnique.mockResolvedValue(before);
      expect((await resyncDueCvs({ paceMs: 0 })).synced).toBe(1);
    }
    expect(mocks.recordScheduledSync).not.toHaveBeenCalled();
  });

  it("never lets the email's bookkeeping cost a CV its sync", async () => {
    mocks.findMany.mockResolvedValue([row(true)]);
    mocks.syncCvForUser.mockResolvedValue({ cv: doc("W1", "W2"), report: null });
    mocks.findUnique.mockRejectedValueOnce(new Error("read"));
    expect(await resyncDueCvs({ paceMs: 0 })).toMatchObject({ synced: 1, failed: 0 });
    mocks.findUnique.mockResolvedValue({ document: doc("W1") });
    mocks.recordScheduledSync.mockRejectedValueOnce(new Error("write"));
    expect(await resyncDueCvs({ paceMs: 0 })).toMatchObject({ synced: 1, failed: 0 });
  });
});
