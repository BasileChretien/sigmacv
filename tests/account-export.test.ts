import { beforeEach, describe, expect, it, vi } from "vitest";

Object.assign(process.env, {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "x".repeat(20),
  ORCID_CLIENT_ID: "APP-1",
  ORCID_CLIENT_SECRET: "secret",
  OPENALEX_MAILTO: "ci@example.org",
  AUTH_URL: "https://sigmacv.test",
});

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindUnique: vi.fn(),
  accountFindMany: vi.fn(),
  sessionFindMany: vi.fn(),
  cvFindUnique: vi.fn(),
  eventFindMany: vi.fn(),
  eventCount: vi.fn(),
  snapshotFindMany: vi.fn(),
  consentRecordFindMany: vi.fn(),
  lateAnswerFindUnique: vi.fn(),
  enforceRateLimit: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: mocks.userFindUnique },
    account: { findMany: mocks.accountFindMany },
    session: { findMany: mocks.sessionFindMany },
    cv: { findUnique: mocks.cvFindUnique },
    researchEvent: { findMany: mocks.eventFindMany, count: mocks.eventCount },
    cvSnapshot: { findMany: mocks.snapshotFindMany },
    researchConsentRecord: { findMany: mocks.consentRecordFindMany },
    lateDataciteAnswer: { findUnique: mocks.lateAnswerFindUnique },
  },
}));
vi.mock("@/lib/rateLimitStore", () => ({ enforceRateLimit: mocks.enforceRateLimit }));

import { GET } from "@/app/api/account/export/route";
import { buildCanonicalCv } from "@/lib/canonical/build";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

const CV_ROW = {
  id: "cv1",
  userId: "u1",
  document: { schemaVersion: 2, owner: { displayName: "A Researcher" } },
  schemaVersion: 2,
  lastSyncedAt: new Date("2026-09-01T00:00:00Z"),
  lastSyncReport: { added: 1 },
  published: true,
  publicSlug: "a-researcher-abc123",
  publicIndexable: false,
  listUnderAffiliation: true,
  currentRorId: "04chrp450",
  showOnInstitutionPage: true,
  consentedRorIds: ["04chrp450", "02kpeqv85"],
  shareReconciliationRows: true,
  visibleCurrentRorIds: ["04chrp450"],
  institutionAggregates: { v: 1, worksTotal: 3, byYear: {}, byType: { publications: 3 } },
  resyncLockedAt: null,
  publicChangedAt: new Date("2026-08-30T00:00:00Z"),
  oaiFingerprint: "f".repeat(64),
  oaiExposure: { ids: ["oai:sigmacv.org:a-researcher-abc123"], set: null },
  createdAt: new Date("2026-06-01T00:00:00Z"),
  updatedAt: new Date("2026-09-01T00:00:00Z"),
};

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  mocks.auth.mockResolvedValue({ user: { id: "u1" } });
  mocks.enforceRateLimit.mockResolvedValue({ ok: true });
  mocks.userFindUnique.mockImplementation(async ({ select }: { select: Record<string, true> }) =>
    Object.fromEntries(Object.keys(select).map((k) => [k, `<${k}>`])),
  );
  mocks.accountFindMany.mockResolvedValue([]);
  mocks.sessionFindMany.mockResolvedValue([]);
  mocks.cvFindUnique.mockResolvedValue(CV_ROW);
  mocks.eventFindMany.mockResolvedValue([]);
  mocks.eventCount.mockResolvedValue(0);
  mocks.snapshotFindMany.mockResolvedValue([]);
  mocks.consentRecordFindMany.mockResolvedValue([]);
});

describe("GET /api/account/export (GDPR / APPI data export)", () => {
  it("requires a session", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it("includes the research-consent audit trail (what was agreed, when, which version)", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: Record<string, unknown> };
    for (const key of [
      "emailVerified",
      "researchConsent",
      "researchConsentAt",
      "researchConsentVersion",
      "digestOptIn",
      "digestSentAt",
      "digestPendingIds",
      "digestKnownIds",
      "contactEmail",
      "contactEmailVerifiedAt",
      "image",
      "createdAt",
      "updatedAt",
    ]) {
      expect(body.user, key).toHaveProperty(key);
    }
  });

  it("includes the DataCite answer waiting for the next sync", async () => {
    const answer = { orcid: "0000-0002-1825-0097", outputs: [{ doi: "10.5281/zenodo.1" }] };
    mocks.lateAnswerFindUnique.mockResolvedValue(answer);
    const body = (await (await GET()).json()) as { lateDataciteAnswer: unknown };
    expect(body.lateDataciteAnswer).toEqual(answer);
    expect(mocks.lateAnswerFindUnique.mock.calls[0]![0]).toMatchObject({ where: { userId: "u1" } });
  });

  it("includes the electronic consent record of study 2026-0310, minimal and oldest first", async () => {
    const records = [
      {
        id: "r1",
        action: "grant",
        at: new Date("2026-10-22T07:00:00Z"),
        version: 2,
        locale: "ja-JP",
        agreeRequired: true,
        secondaryUse: true,
      },
      {
        id: "r2",
        action: "withdraw",
        at: new Date("2026-10-23T07:00:00Z"),
        version: 2,
        locale: "en-US",
        agreeRequired: null,
        secondaryUse: null,
      },
    ];
    mocks.consentRecordFindMany.mockResolvedValue(records);
    const body = (await (await GET()).json()) as { researchConsentRecords: unknown[] };
    expect(body.researchConsentRecords).toEqual(
      records.map((r) => ({ ...r, at: r.at.toISOString() })),
    );
    const query = mocks.consentRecordFindMany.mock.calls[0]![0] as {
      where: unknown;
      orderBy: unknown;
      select: Record<string, true>;
    };
    expect(query.where).toEqual({ userId: "u1" });
    expect(query.orderBy).toEqual({ at: "asc" });
    // The record names no one: no user id, name, email or ORCID iD in it.
    expect(Object.keys(query.select).sort()).toEqual(
      ["action", "agreeRequired", "at", "id", "locale", "secondaryUse", "version"].sort(),
    );
  });

  it("includes the CV row's public state, not only the document", async () => {
    const body = (await (await GET()).json()) as {
      cv: unknown;
      cvRecord: Record<string, unknown> | null;
    };
    // The curated document stays where existing consumers expect it…
    expect(body.cv).toEqual(CV_ROW.document);
    // …and the row metadata a user is entitled to see ships alongside it.
    expect(body.cvRecord).toMatchObject({
      published: true,
      publicSlug: "a-researcher-abc123",
      publicIndexable: false,
      // The affiliation-listing consent and the ROR key it lists under.
      listUnderAffiliation: true,
      currentRorId: "04chrp450",
      // The institution-page consent and the ROR ids it is pinned to (lapsed ones included).
      showOnInstitutionPage: true,
      consentedRorIds: ["04chrp450", "02kpeqv85"],
      // The second institution opt-in (the reconciliation rows).
      shareReconciliationRows: true,
      // The visible current affiliations the page's reader checks the consent
      // against (derived from the owner's own document, like the aggregate).
      visibleCurrentRorIds: ["04chrp450"],
      // The counts-only aggregate the institution page sums: derived from the
      // owner's own document, so it is the owner's data too.
      institutionAggregates: { v: 1, worksTotal: 3, byYear: {}, byType: { publications: 3 } },
      // When what its OAI-PMH records say last changed.
      publicChangedAt: CV_ROW.publicChangedAt.toISOString(),
      schemaVersion: 2,
      lastSyncedAt: CV_ROW.lastSyncedAt.toISOString(),
      lastSyncReport: { added: 1 },
      createdAt: CV_ROW.createdAt.toISOString(),
      updatedAt: CV_ROW.updatedAt.toISOString(),
    });
    // Internal job bookkeeping and the document itself are not duplicated there.
    expect(body.cvRecord).not.toHaveProperty("resyncLockedAt");
    expect(body.cvRecord).not.toHaveProperty("oaiFingerprint");
    expect(body.cvRecord).not.toHaveProperty("oaiExposure");
    expect(body.cvRecord).not.toHaveProperty("document");
  });

  it("round-trips the stored document verbatim — owner-only fields such as meta.funders included", async () => {
    // The public surfaces strip the per-work funder ids (see work-funders.test.ts);
    // the owner's data export is the owner's own document, so it keeps them.
    const document = buildCanonicalCv({
      id: "cv1",
      resolved: {
        orcid: "0000-0002-7483-2489",
        authorIds: ["A5001069481", "A5136414971"],
        displayName: "Basile Chrétien",
      },
      works: worksFixture as unknown as OpenAlexWork[],
      now: "2026-09-08T00:00:00.000Z",
    });
    const own = document.sections
      .flatMap((s) => s.items)
      .find((it) => it.sourceId === "https://openalex.org/W4300000001")!;
    expect(own.meta.funders).toHaveLength(2);
    mocks.cvFindUnique.mockResolvedValue({ ...CV_ROW, document });
    const body = (await (await GET()).json()) as { cv: typeof document };
    expect(body.cv).toEqual(JSON.parse(JSON.stringify(document)));
    const exported = body.cv.sections
      .flatMap((s) => s.items)
      .find((it) => it.sourceId === own.sourceId)!;
    expect(exported.meta.funders).toEqual(own.meta.funders);
  });

  it("reports a null CV record for an account that never synced", async () => {
    mocks.cvFindUnique.mockResolvedValue(null);
    const body = (await (await GET()).json()) as { cv: unknown; cvRecord: unknown };
    expect(body.cv).toBeNull();
    expect(body.cvRecord).toBeNull();
  });

  it("includes every frozen CV version (the frozen document, label, visibility, token, DOI)", async () => {
    const SNAP = {
      id: "snap1",
      version: 1,
      label: "Tenure review",
      createdAt: new Date("2026-09-04T10:00:00Z"),
      token: "abcdefghijklmnopqrstuvwx",
      isPublic: true,
      doi: "10.12345/abcd",
      doiState: "minted",
      canonical: { schemaVersion: 2, owner: { displayName: "A Researcher" } },
    };
    mocks.snapshotFindMany.mockResolvedValue([SNAP]);
    const body = (await (await GET()).json()) as { snapshots: Array<Record<string, unknown>> };
    expect(body.snapshots).toEqual([{ ...SNAP, createdAt: SNAP.createdAt.toISOString() }]);
    // Scoped to this user's CV row, oldest version first.
    // The assessment-grade columns are the user's data too (ledger derived from
    // their record, the hash, the reader-view choice) — all exported.
    expect(mocks.snapshotFindMany.mock.calls[0]![0].select).toMatchObject({
      ledger: true,
      contentHash: true,
      readerMode: true,
      canonical: true,
    });
    expect(mocks.snapshotFindMany.mock.calls[0]![0]).toMatchObject({
      where: { cvId: "cv1" },
      orderBy: { version: "asc" },
    });
  });

  it("exports an empty snapshot list for an account without a CV (no query made)", async () => {
    mocks.cvFindUnique.mockResolvedValue(null);
    const body = (await (await GET()).json()) as { snapshots: unknown[] };
    expect(body.snapshots).toEqual([]);
    expect(mocks.snapshotFindMany).not.toHaveBeenCalled();
  });

  it("never exports OAuth tokens or session token values", async () => {
    await GET();
    const accountSelect = mocks.accountFindMany.mock.calls[0]?.[0]?.select ?? {};
    const sessionSelect = mocks.sessionFindMany.mock.calls[0]?.[0]?.select ?? {};
    for (const k of ["access_token", "refresh_token", "id_token"]) {
      expect(accountSelect).not.toHaveProperty(k);
    }
    expect(sessionSelect).not.toHaveProperty("sessionToken");
  });

  it("leaves Open Policy Finder records out of the downloaded document — licensed for the editor only", async () => {
    mocks.cvFindUnique.mockResolvedValue({
      ...CV_ROW,
      document: {
        schemaVersion: 2,
        owner: { displayName: "A Researcher" },
        sections: [
          {
            id: "pubs",
            items: [
              {
                id: "W1",
                meta: {
                  selfArchiving: { source: "open-policy-finder", conditions: ["Secret-ish"] },
                  selfArchivingCheckedAt: "2026-09-18",
                },
              },
              { id: "W2", meta: { selfArchiving: { source: "oa.works" } } },
            ],
          },
        ],
      },
    });
    const body = (await (await GET()).json()) as {
      cv: { sections: Array<{ items: Array<{ id: string; meta: Record<string, unknown> }> }> };
    };
    const [w1, w2] = body.cv.sections[0]!.items;
    expect(w1!.meta).toEqual({});
    expect(w2!.meta.selfArchiving).toEqual({ source: "oa.works" });
  });

  it("leaves Open Policy Finder records out of the downloaded frozen versions too", async () => {
    mocks.snapshotFindMany.mockResolvedValue([
      {
        id: "snap1",
        version: 1,
        createdAt: new Date("2026-09-18T10:00:00Z"),
        canonical: {
          schemaVersion: 2,
          sections: [
            {
              id: "pubs",
              items: [{ id: "W1", meta: { selfArchiving: { source: "open-policy-finder" } } }],
            },
          ],
        },
      },
    ]);
    const body = (await (await GET()).json()) as {
      snapshots: Array<{ canonical: { sections: Array<{ items: Array<{ meta: object }> }> } }>;
    };
    expect(body.snapshots[0]!.canonical.sections[0]!.items[0]!.meta).toEqual({});
  });
});
