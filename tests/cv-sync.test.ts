import { beforeEach, describe, expect, it, vi } from "vitest";

// syncCvForUser reads OPENALEX_MAILTO (for Crossref's polite pool). Provide the
// minimal valid env so getEnv() doesn't throw; ORCID/DataCite/enrich are mocked
// below so no real network is attempted.
Object.assign(process.env, {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  AUTH_SECRET: "x".repeat(20),
  ORCID_CLIENT_ID: "APP-1",
  ORCID_CLIENT_SECRET: "secret",
  OPENALEX_MAILTO: "ci@example.org",
});

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  count: vi.fn(),
  groupBy: vi.fn(),
  upsert: vi.fn(),
  updateMany: vi.fn(),
  update: vi.fn(),
  institutionUpsert: vi.fn(),
  recordWorkFunders: vi.fn(),
  institutionFindMany: vi.fn(),
  fetchWorks: vi.fn(),
  resolveAuthor: vi.fn(),
  fetchEditorial: vi.fn(),
  fetchEditorialCandidates: vi.fn(),
  logCvSave: vi.fn(),
  canonicalizeInstitutions: vi.fn(),
  enrichCvWithCrossref: vi.fn(),
  enrichCvWithAbstracts: vi.fn(),
  enrichCvWithIcite: vi.fn(),
  enrichCvWithRetractions: vi.fn(),
  enrichCvWithCreditRoles: vi.fn(),
  enrichCvWithDataLinks: vi.fn(),
  askEuropePmc: vi.fn(),
  askOpenCitations: vi.fn(),
  enrichCvWithForrtReplications: vi.fn(),
  enrichCvWithOpenCitations: vi.fn(),
  enrichCvWithSoftwareHeritage: vi.fn(),
  enrichCvWithSciety: vi.fn(),
  fetchPeerReviews: vi.fn(),
  fetchCrossrefByOrcid: vi.fn(),
  fetchJournalNames: vi.fn(),
  fetchDatacite: vi.fn(),
  fetchOpenaire: vi.fn(),
  fetchDblp: vi.fn(),
  fetchWikidata: vi.fn(),
  fetchUkri: vi.fn(),
  fetchNih: vi.fn(),
  fetchNsf: vi.fn(),
  fetchClinicalTrials: vi.fn(),
  fetchCtis: vi.fn(),
  fetchIctrp: vi.fn(),
  fetchEpo: vi.fn(),
  fetchOrcidWorks: vi.fn(),
  fetchOrcidPatents: vi.fn(),
  discoverOrcid: vi.fn(),
  fetchOrcidWorkTypes: vi.fn(),
  applyOaiDeletions: vi.fn(),
  readSetFloor: vi.fn(),
  applySetCrossings: vi.fn(),
  settleLateAnswer: vi.fn(),
}));

// The kept DataCite answer's reads and writes are lateDatacite.ts's (its own tests).
vi.mock("@/lib/cv/lateDatacite", () => ({
  lateDataciteAnswers: () => ({ read: vi.fn(), keep: vi.fn(), settle: mocks.settleLateAnswer }),
}));
// What a write stops serving is recorded by oaiDeletions.ts (its own tests);
// here, only what each write hands it.
vi.mock("@/lib/cv/oaiDeletions", () => ({ applyOaiDeletions: mocks.applyOaiDeletions }));
// The set floor's counts and crossings are oaiSetFloor.ts's (its own tests);
// here, what each write asks it and how its answer shapes the write.
vi.mock("@/lib/cv/oaiSetFloor", () => ({
  readSetFloor: mocks.readSetFloor,
  applySetCrossings: mocks.applySetCrossings,
}));
const OPEN_FLOOR = {
  openBefore: true,
  openAfter: true,
  opens: null,
  closes: null,
  servedBeforeIn: null,
};

vi.mock("@/lib/db", () => ({
  prisma: {
    cv: {
      // A row read back carries the columns the fixtures predate at their
      // database defaults, as Postgres fills them (the embedding consent).
      findUnique: async (...args: unknown[]) => {
        const row = await mocks.findUnique(...args);
        return row && typeof row === "object"
          ? { allowEmbedding: false, embedOrigins: [], ...row }
          : row;
      },
      findMany: mocks.findMany,
      count: mocks.count,
      groupBy: mocks.groupBy,
      upsert: mocks.upsert,
      update: mocks.update,
      updateMany: mocks.updateMany,
    },
    institution: {
      upsert: mocks.institutionUpsert,
      findMany: mocks.institutionFindMany,
    },
  },
}));
vi.mock("@/lib/openalex/client", () => ({
  fetchWorksByAuthorIds: mocks.fetchWorks,
  fetchJournalNamesByIssn: mocks.fetchJournalNames,
}));
vi.mock("@/lib/openalex/resolveAuthor", () => ({ resolveAuthorByOrcid: mocks.resolveAuthor }));
vi.mock("@/lib/openalex/funders", () => ({ recordWorkFunders: mocks.recordWorkFunders }));
vi.mock("@/lib/oep/client", () => ({
  fetchEditorialRoles: mocks.fetchEditorial,
  fetchEditorialRoleCandidates: mocks.fetchEditorialCandidates,
}));
vi.mock("@/lib/research/log", () => ({ logCvSave: mocks.logCvSave }));
// ORCID + DataCite clients have their own tests; stub them to [] so this
// orchestration test makes no network calls.
vi.mock("@/lib/orcid/client", () => ({
  fetchOrcidPositions: vi.fn(async () => []),
  fetchOrcidFundings: vi.fn(async () => []),
  fetchOrcidInvitedPositions: vi.fn(async () => []),
  fetchOrcidEducation: vi.fn(async () => []),
  fetchOrcidDistinctions: vi.fn(async () => []),
  fetchOrcidService: vi.fn(async () => []),
  fetchOrcidWorks: mocks.fetchOrcidWorks,
  fetchOrcidPatents: mocks.fetchOrcidPatents,
  fetchOrcidPeerReviews: mocks.fetchPeerReviews,
  fetchOrcidWorkTypes: mocks.fetchOrcidWorkTypes,
}));
vi.mock("@/lib/datacite/client", () => ({ fetchDataciteOutputs: mocks.fetchDatacite }));
// New external-source clients have their own tests; stub them here so this
// orchestration test makes no network calls. Controllable via the hoisted mocks.
vi.mock("@/lib/openaire/client", () => ({ fetchOpenaireOutputs: mocks.fetchOpenaire }));
vi.mock("@/lib/dblp/client", () => ({ fetchDblpConferencePapers: mocks.fetchDblp }));
vi.mock("@/lib/crossref/client", () => ({
  fetchCrossrefByOrcid: mocks.fetchCrossrefByOrcid,
}));
const annotateDuplicates = vi.hoisted(() => vi.fn());
vi.mock("@/lib/cv/duplicateRelations", async (original) => {
  const real = await original<typeof import("@/lib/cv/duplicateRelations")>();
  annotateDuplicates.mockImplementation(real.annotateDuplicatesWithRelations);
  return { annotateDuplicatesWithRelations: annotateDuplicates };
});
const crossrefLoad = vi.hoisted(() => vi.fn(async (_dois: readonly string[]) => new Map()));
vi.mock("@/lib/crossref/works", async (original) => ({
  ...(await original<object>()),
  createCrossrefLookup: () => ({ load: crossrefLoad }),
}));
vi.mock("@/lib/wikidata/client", () => ({ fetchWikidataIdentity: mocks.fetchWikidata }));
vi.mock("@/lib/ukri/client", () => ({ fetchUkriGrants: mocks.fetchUkri }));
vi.mock("@/lib/nih/client", () => ({ fetchNihGrants: mocks.fetchNih }));
vi.mock("@/lib/nsf/client", () => ({ fetchNsfGrants: mocks.fetchNsf }));
vi.mock("@/lib/clinicaltrials/client", () => ({ fetchClinicalTrials: mocks.fetchClinicalTrials }));
vi.mock("@/lib/ctis/client", () => ({ fetchCtisTrials: mocks.fetchCtis }));
vi.mock("@/lib/ictrp/client", () => ({ fetchIctrpTrials: mocks.fetchIctrp }));
vi.mock("@/lib/epo/client", () => ({ fetchEpoPatents: mocks.fetchEpo }));
// ORCID-DOI discovery has its own tests (orcid-discovery.test.ts); stub it here so
// this orchestration test makes no network calls. Controllable via the hoisted mock.
vi.mock("@/lib/cv/orcidDiscovery", () => ({ discoverOrcidOnlyWorks: mocks.discoverOrcid }));
// Enrichment (ROR + Crossref) is covered by enrich.test.ts; keep it a no-op here.
vi.mock("@/lib/canonical/enrich", () => ({
  canonicalizeInstitutions: mocks.canonicalizeInstitutions,
  crossrefTargetDois: () => ["10.1/target"],
  enrichCvWithCrossref: mocks.enrichCvWithCrossref,
  enrichCvWithAbstracts: mocks.enrichCvWithAbstracts,
  enrichCvWithIcite: mocks.enrichCvWithIcite,
  enrichCvWithRetractions: mocks.enrichCvWithRetractions,
  enrichCvWithCreditRoles: mocks.enrichCvWithCreditRoles,
  enrichCvWithSupervision: async (cv: unknown) => cv,
  enrichCvWithDataLinks: mocks.enrichCvWithDataLinks,
  createEuropePmcLookup: () => ({ ask: mocks.askEuropePmc }),
  openCitationsDois: () => ["10.1/target"],
  createOpenCitationsCounts: () => ({ ask: mocks.askOpenCitations }),
  enrichCvWithForrtReplications: mocks.enrichCvWithForrtReplications,
  enrichCvWithOpenCitations: mocks.enrichCvWithOpenCitations,
  enrichCvWithSoftwareHeritage: mocks.enrichCvWithSoftwareHeritage,
  enrichCvWithSciety: mocks.enrichCvWithSciety,
  withRorProvenance: (cv: unknown) => cv,
}));
// The owner sync's OA.Works pass has its own tests (self-archiving-pass.test.ts).
// Here it is a pass-through spy, so a test can see that the owner sync — and only
// the owner sync — runs it before the write. Not part of `mocks`, so beforeEach's
// reset keeps its implementation.
const selfArchivingPass = vi.hoisted(() => vi.fn(async (cv: unknown, _mailto: string) => cv));
vi.mock("@/lib/archiving/selfArchivingPass", () => ({
  enrichCvWithSelfArchiving: selfArchivingPass,
}));
// Likewise the repository pass (deposit-repositories-pass.test.ts): a pass-through spy.
const depositRepositoriesPass = vi.hoisted(() => vi.fn(async (cv: unknown) => cv));
vi.mock("@/lib/archiving/depositRepositoriesPass", () => ({
  enrichCvWithDepositRepositories: depositRepositoriesPass,
}));
// And the repository-copies pass (repository-copies-pass.test.ts): a pass-through spy.
const repositoryCopiesPass = vi.hoisted(() => vi.fn(async (cv: unknown, _mailto: string) => cv));
vi.mock("@/lib/archiving/repositoryCopiesPass", () => ({
  enrichCvWithRepositoryCopies: repositoryCopiesPass,
}));
const guidelineCitationsPass = vi.hoisted(() => vi.fn(async (cv: unknown, _mailto: string) => cv));
vi.mock("@/lib/pubmed/guidelineCitationsPass", () => ({
  enrichCvWithGuidelineCitations: guidelineCitationsPass,
}));

import { buildCanonicalCv } from "@/lib/canonical/build";
import {
  CvNotFoundError,
  CvTooLargeError,
  EDITOR_SYNC_STALE_MS,
  buildCvFromOrcid,
  type SourceProgress,
  capCvItems,
  cvItemCount,
  getCvForUser,
  getLastSyncReport,
  getLastSyncedAt,
  isStaleSince,
  getPublicCv,
  getPublicCvForPage,
  getPublicCvRecord,
  getPublishState,
  listAffiliationSets,
  listIndexablePublicSlugs,
  listPublicCvRecords,
  saveCvForUser,
  setPublishState,
  syncCvForUser,
} from "@/lib/cv/sync";
import { setItemIncluded, updateDisplay } from "@/lib/canonical/curate";
import { harvestExposure, harvestRecord, harvestWrite } from "@/lib/cv/oaiState";
import {
  NOT_SERVED_FINGERPRINT,
  encodeResumptionToken,
  oaiFingerprint,
  parseResumptionToken,
} from "@/lib/oai/oai";
import { cvSlug } from "@/lib/render/slug";
import { InstitutionConsentError, visibleCurrentRorIds } from "@/lib/cv/institutionConsent";
import { EmbedOriginError } from "@/lib/cv/embedConsent";
import { getCachedEmbed, setCachedEmbed } from "@/lib/cv/embedCache";
import { computeCvAggregates } from "@/lib/institutions/cvAggregates";
import { Prisma } from "@/generated/prisma/client";
import {
  __resetPublicPageCache,
  getCachedInstitutionPage,
  setCachedInstitutionPage,
} from "@/lib/cv/publicPageCache";
import { fetchOrcidPositions } from "@/lib/orcid/client";
import type { CrossrefByOrcid } from "@/lib/crossref/client";
import type { CanonicalCv, CvItem } from "@/lib/canonical/schema";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

/** Crossref answered, and holds nothing against the iD. */
const NO_CROSSREF_LISTS: CrossrefByOrcid = { grants: [], reviews: [] };
const works = worksFixture as unknown as OpenAlexWork[];
const RESOLVED = {
  orcid: "0000-0002-7483-2489",
  authorIds: ["A5001069481"],
  displayName: "Basile Chrétien",
};
// Sentinel raw ORCID /works payload the build fetches once and threads into the
// work-types, patents, and discovery consumers (asserted below).
const ORCID_WORKS = { group: [{ marker: "shared-orcid-works" }] };
import {
  __resetOrcidPreviewCache,
  getCachedOrcidPreview,
  setCachedOrcidPreview,
} from "@/lib/cv/orcidPreviewCache";

const DOC = buildCanonicalCv({
  id: "cv_1",
  resolved: RESOLVED,
  works,
  now: "2026-06-02T00:00:00.000Z",
});
// The same CV with a ROR-resolved current position (the OAI affiliation-set key).
const AFFILIATED_DOC = buildCanonicalCv({
  id: "cv_1",
  resolved: RESOLVED,
  works,
  employments: [
    { putCode: "cur", organization: "Nagoya University", startYear: 2024, rorId: "04chrp450" },
  ],
  now: "2026-06-02T00:00:00.000Z",
});

/** Member counts of the listed sets, as the set floor's grouped query returns them. */
function setMembers(counts: Record<string, number>) {
  mocks.groupBy.mockImplementation(async (q: { where: { currentRorId?: { in?: string[] } } }) =>
    Object.entries(counts)
      .filter(([id]) => !q.where.currentRorId?.in || q.where.currentRorId.in.includes(id))
      .map(([currentRorId, n]) => ({ currentRorId, _count: { _all: n } })),
  );
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
  // Nagoya's set is open unless a test says otherwise.
  setMembers({ "04chrp450": 12 });
  mocks.readSetFloor.mockResolvedValue(OPEN_FLOOR);
  mocks.update.mockResolvedValue({});
  mocks.upsert.mockResolvedValue({});
  mocks.updateMany.mockResolvedValue({ count: 1 });
  mocks.logCvSave.mockResolvedValue(undefined);
  mocks.fetchEditorial.mockResolvedValue([]);
  mocks.fetchEditorialCandidates.mockResolvedValue([]);
  // Enrichment is a pass-through here (its own behaviour is in enrich.test.ts).
  mocks.canonicalizeInstitutions.mockImplementation(async (input) => ({
    result: input,
    used: false,
    orgs: [],
  }));
  mocks.institutionUpsert.mockResolvedValue({});
  mocks.institutionFindMany.mockResolvedValue([]);
  mocks.recordWorkFunders.mockResolvedValue(undefined);
  mocks.enrichCvWithCrossref.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithAbstracts.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithIcite.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithRetractions.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithCreditRoles.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithDataLinks.mockImplementation(async (cv) => cv);
  mocks.askOpenCitations.mockImplementation(async () => new Map());
  mocks.askEuropePmc.mockImplementation(async () => ({ examined: [], answers: [] }));
  mocks.enrichCvWithForrtReplications.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithOpenCitations.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithSoftwareHeritage.mockImplementation(async (cv) => cv);
  mocks.enrichCvWithSciety.mockImplementation(async (cv) => cv);
  mocks.fetchPeerReviews.mockResolvedValue([]);
  mocks.fetchCrossrefByOrcid.mockResolvedValue(NO_CROSSREF_LISTS);
  mocks.fetchJournalNames.mockResolvedValue(new Map<string, string>());
  mocks.fetchDatacite.mockResolvedValue([]);
  mocks.fetchOpenaire.mockResolvedValue([]);
  mocks.fetchDblp.mockResolvedValue([]);
  mocks.fetchWikidata.mockResolvedValue(null);
  mocks.fetchUkri.mockResolvedValue([]);
  mocks.fetchNih.mockResolvedValue([]);
  mocks.fetchNsf.mockResolvedValue([]);
  mocks.fetchClinicalTrials.mockResolvedValue([]);
  mocks.fetchCtis.mockResolvedValue([]);
  mocks.fetchIctrp.mockResolvedValue([]);
  mocks.fetchEpo.mockResolvedValue([]);
  mocks.fetchOrcidWorks.mockResolvedValue(ORCID_WORKS);
  mocks.fetchOrcidPatents.mockResolvedValue([]);
  mocks.discoverOrcid.mockResolvedValue([]);
  mocks.fetchOrcidWorkTypes.mockResolvedValue({});
});

describe("getCvForUser", () => {
  it("returns the parsed CV", async () => {
    mocks.findUnique.mockResolvedValue({ document: DOC });
    const cv = await getCvForUser("u1");
    expect(cv?.owner.orcid).toBe("0000-0002-7483-2489");
  });
  it("returns null when absent", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await getCvForUser("u1")).toBeNull();
  });
  it("returns null (and logs) for a corrupt document", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.findUnique.mockResolvedValue({ document: { nope: true } });
    expect(await getCvForUser("u1")).toBeNull();
  });
});

describe("isStaleSince / getLastSyncedAt", () => {
  const NOW_MS = Date.parse("2026-06-16T12:00:00.000Z");

  it("treats a never-synced CV as stale", () => {
    expect(isStaleSince(null, NOW_MS)).toBe(true);
  });

  it("is fresh within the window, stale past it, fresh exactly at the edge", () => {
    expect(isStaleSince(new Date(NOW_MS - (EDITOR_SYNC_STALE_MS - 1000)), NOW_MS)).toBe(false);
    expect(isStaleSince(new Date(NOW_MS - (EDITOR_SYNC_STALE_MS + 1000)), NOW_MS)).toBe(true);
    expect(isStaleSince(new Date(NOW_MS - EDITOR_SYNC_STALE_MS), NOW_MS)).toBe(false);
  });

  it("getLastSyncedAt returns the row's timestamp, or null when absent", async () => {
    const ts = new Date(NOW_MS);
    mocks.findUnique.mockResolvedValue({ lastSyncedAt: ts });
    expect(await getLastSyncedAt("u1")).toBe(ts);

    mocks.findUnique.mockResolvedValue({ lastSyncedAt: null });
    expect(await getLastSyncedAt("u1")).toBeNull();

    mocks.findUnique.mockResolvedValue(null);
    expect(await getLastSyncedAt("u1")).toBeNull();
  });
});

describe("buildCvFromOrcid onProgress", () => {
  beforeEach(() => mocks.fetchCrossrefByOrcid.mockClear());
  it("emits a live tick per source as it settles (array sources only)", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const events: SourceProgress[] = [];
    await buildCvFromOrcid({ orcid: RESOLVED.orcid, onProgress: (e) => events.push(e) });
    // The heavy array source ticks with its length; other array sources tick too
    // (even empty ones report 0), so the stream can show them as "no matches".
    expect(events.find((e) => e.source === "openalex.works")?.count).toBe(works.length);
    expect(events.some((e) => e.source === "datacite")).toBe(true);
    expect(events.some((e) => e.source === "nih")).toBe(true);
    expect(events.find((e) => e.source === "crossref.reviews")?.count).toBe(0);
    expect(events.find((e) => e.source === "crossref.grants")?.count).toBe(0);
    expect(mocks.fetchCrossrefByOrcid).toHaveBeenCalledTimes(1);
    // Non-array prerequisites / owner identity never surface as sources.
    expect(events.some((e) => e.source === "openalex.resolveAuthor")).toBe(false);
    expect(events.some((e) => e.source === "wikidata")).toBe(false);
    expect(events.some((e) => e.source === "orcid.workTypes")).toBe(false);
  });
});

describe("buildCvFromOrcid ordering (what makes a large preview fast)", () => {
  it("starts the name-matched registries without waiting for the slowest first source", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    let release: (v: never[]) => void = () => {};
    mocks.fetchOpenaire.mockReturnValue(new Promise((resolve) => (release = resolve)));
    const building = buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await vi.waitFor(() => expect(mocks.fetchNih).toHaveBeenCalled());
    release([]);
    expect((await building).cv.sections.length).toBeGreaterThan(0);
  });

  it("loads every Crossref record in one call, while the passes that need none run", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    let release: () => void = () => {};
    crossrefLoad.mockClear();
    crossrefLoad.mockReturnValueOnce(
      new Promise((resolve) => (release = () => resolve(new Map()))),
    );
    const building = buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await vi.waitFor(() => expect(mocks.enrichCvWithSciety).toHaveBeenCalled());
    expect(crossrefLoad.mock.calls[0]![0]).toContain("10.1/target");
    expect(mocks.enrichCvWithCrossref).not.toHaveBeenCalled();
    release();
    await building;
    // Every Crossref pass reads from that same lookup.
    const lookup = mocks.enrichCvWithCrossref.mock.calls[0]![1];
    expect(mocks.enrichCvWithAbstracts.mock.calls[0]![1]).toBe(lookup);
    expect(mocks.enrichCvWithDataLinks.mock.calls[0]![1]).toBe(lookup);
    expect(mocks.enrichCvWithRetractions.mock.calls[0]![1]).toBe(lookup);
    expect(mocks.enrichCvWithCreditRoles.mock.calls[0]![2]).toBe(lookup);
  });

  it("gives the Crossref passes the previous CV, whose details they keep without an answer", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { cv: previous } = await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await buildCvFromOrcid({ orcid: RESOLVED.orcid, previous });
    expect(mocks.enrichCvWithCrossref.mock.calls.at(-1)![2]).toBe(previous);
    expect(annotateDuplicates.mock.calls.at(-1)![2]).toBe(previous);
  });

  it("asks for the works' records while Crossref's own lists are still out", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    let release: (v: CrossrefByOrcid) => void = () => {};
    mocks.fetchCrossrefByOrcid.mockReturnValue(new Promise((resolve) => (release = resolve)));
    crossrefLoad.mockClear();
    const building = buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await vi.waitFor(() => expect(crossrefLoad).toHaveBeenCalledTimes(1));
    expect(crossrefLoad.mock.calls[0]![0]).toContain("10.1/target");
    // The citation counts are asked for as well, through the ones the document then reads.
    expect(mocks.askOpenCitations).toHaveBeenCalledWith(["10.1/target"]);
    expect(mocks.enrichCvWithForrtReplications).not.toHaveBeenCalled();
    release(NO_CROSSREF_LISTS);
    await building;
    expect(mocks.enrichCvWithOpenCitations.mock.calls[0]![2]).toEqual({
      ask: mocks.askOpenCitations,
    });
  });

  it("asks Europe PMC for data links without waiting for the Crossref records", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    let release: () => void = () => {};
    crossrefLoad.mockReturnValueOnce(
      new Promise((resolve) => (release = () => resolve(new Map()))),
    );
    mocks.askEuropePmc.mockClear();
    const building = buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await vi.waitFor(() => expect(mocks.askEuropePmc).toHaveBeenCalledTimes(2));
    expect(mocks.enrichCvWithDataLinks).not.toHaveBeenCalled();
    release();
    await building;
  });

  it("asks Europe PMC as soon as the works are known, then about the document, one after the other", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    let releaseList: (v: CrossrefByOrcid) => void = () => {};
    mocks.fetchCrossrefByOrcid.mockReturnValue(new Promise((resolve) => (releaseList = resolve)));
    const none = { examined: [], answers: [] };
    let finishEarly: () => void = () => {};
    mocks.askEuropePmc.mockClear();
    mocks.askEuropePmc.mockReturnValueOnce(
      new Promise((resolve) => (finishEarly = () => resolve(none))),
    );
    mocks.enrichCvWithDataLinks.mockClear();
    mocks.enrichCvWithSciety.mockClear();
    const building = buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await vi.waitFor(() => expect(mocks.askEuropePmc).toHaveBeenCalledTimes(1));
    expect(mocks.enrichCvWithForrtReplications).not.toHaveBeenCalled();
    releaseList(NO_CROSSREF_LISTS);
    await vi.waitFor(() => expect(mocks.enrichCvWithSciety).toHaveBeenCalled());
    expect(mocks.askEuropePmc).toHaveBeenCalledTimes(1);
    finishEarly();
    await building;
    // The pass reads the answers given for the document, whose positions they carry.
    const read = await mocks.enrichCvWithDataLinks.mock.calls[0]![3];
    expect(mocks.askEuropePmc).toHaveBeenCalledTimes(2);
    expect(read).toBe(await mocks.askEuropePmc.mock.results[1]!.value);
  });

  it("reads the works' records without waiting for Wikidata, and still stores its answer", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    // The CV prints its sources in this order, so a late answer must not move Wikidata.
    mocks.enrichCvWithSciety.mockImplementation(async (cv: CanonicalCv) => ({
      ...cv,
      provenance: { ...cv.provenance, sources: [...cv.provenance.sources, "sciety"] },
    }));
    const uri = "http://www.wikidata.org/entity/Q1";
    let release: () => void = () => {};
    mocks.fetchWikidata.mockReturnValue(
      new Promise((resolve) => {
        release = () => resolve({ wikidataUri: uri, sameAs: [uri], awards: [] });
      }),
    );
    mocks.enrichCvWithIcite.mockClear();
    const building = buildCvFromOrcid({ orcid: RESOLVED.orcid });
    await vi.waitFor(() => expect(mocks.enrichCvWithIcite).toHaveBeenCalled());
    release();
    const { cv } = await building;
    expect(cv.owner.wikidataUri).toBe(uri);
    expect(cv.provenance.sources.slice(-2)).toEqual(["wikidata", "sciety"]);
  });

  it("fails as before, and only once, when the works cannot be read", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockRejectedValue(new Error("OpenAlex down"));
    await expect(buildCvFromOrcid({ orcid: RESOLVED.orcid })).rejects.toThrow("OpenAlex down");
  });

  it("waits long for DataCite until the CV holds an entry from it, then for what comes late", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const deposit = { doi: "10.5281/zenodo.7", title: "Kiln log", type: "Dataset", year: 2024 };
    const waits: unknown[] = [];
    mocks.fetchDatacite.mockImplementation(async (_orcid, _onFailure, options) => {
      waits.push(options);
      return waits.length > 1 ? [deposit] : [];
    });
    const late = { read: vi.fn(async () => null), keep: vi.fn(async () => undefined) };
    const input = { orcid: RESOLVED.orcid, id: "cv_1", lateDatacite: late };
    const first = (await buildCvFromOrcid(input)).cv;
    const second = (await buildCvFromOrcid({ ...input, previous: first })).cv;
    await buildCvFromOrcid({ ...input, previous: second });
    // The second build still waits long: the first may have found nothing for want of an answer.
    expect(waits).toEqual([{ late: undefined }, { late: undefined }, { late }]);
  });

  it("keeps what a source had brought when it does not answer", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const other = { openaireId: "oa1", title: "Other", type: "dataset", doi: "10.9/o", year: 2023 };
    mocks.fetchOpenaire.mockResolvedValue([other]);
    const deposit = { doi: "10.5281/zenodo.1", title: "Data", type: "Dataset", year: 2024 };
    mocks.fetchDatacite.mockResolvedValue([deposit]);
    const { cv: previous } = await buildCvFromOrcid({ orcid: RESOLVED.orcid, id: "cv_1" });
    mocks.fetchDatacite.mockImplementation(async (_orcid: string, onFailure: () => void) => {
      onFailure();
      return [];
    });
    const { cv, report } = await buildCvFromOrcid({ orcid: RESOLVED.orcid, id: "cv_1", previous });
    const datasets = (doc: CanonicalCv) =>
      doc.sections.filter((s) => s.type === "datasets").flatMap((s) => s.items.map((it) => it.id));
    expect(datasets(previous)).toHaveLength(2);
    expect(datasets(cv)).toEqual(datasets(previous));
    expect(report.removedTotal).toBe(0);
  });

  it("keeps a hidden deposit hidden once DataCite answers without it and OpenAIRE has it", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const deposit = { doi: "10.5281/zenodo.1", title: "Data", type: "Dataset", year: 2024 };
    mocks.fetchDatacite.mockResolvedValue([deposit]);
    mocks.fetchOpenaire.mockResolvedValue([]);
    const { cv: first } = await buildCvFromOrcid({ orcid: RESOLVED.orcid, id: "cv_1" });
    const previous = {
      ...first,
      sections: first.sections.map((s) =>
        s.type === "datasets"
          ? { ...s, items: s.items.map((it) => ({ ...it, included: false })) }
          : s,
      ),
    };
    mocks.fetchDatacite.mockResolvedValue([]);
    mocks.fetchOpenaire.mockResolvedValue([{ ...deposit, openaireId: "oa1", type: "software" }]);
    const { cv } = await buildCvFromOrcid({ orcid: RESOLVED.orcid, id: "cv_1", previous });
    const deposits = cv.sections
      .flatMap((s) => s.items)
      .filter((it) => it.id.startsWith("dataset:"))
      .map(({ id, included }) => ({ id, included }));
    expect(deposits).toEqual([{ id: "dataset:openaire:oa1", included: false }]);
  });

  describe("while DataCite is slow", () => {
    const DEPOSIT = { doi: "10.5281/zenodo.1", title: "Data", type: "Dataset", year: 2024 };

    /** A build whose DataCite answer is held until `release`. */
    function heldBuild() {
      mocks.resolveAuthor.mockResolvedValue(RESOLVED);
      mocks.fetchWorks.mockResolvedValue(works);
      let release: () => void = () => {};
      mocks.fetchDatacite.mockImplementation(
        () => new Promise((resolve) => (release = () => resolve([DEPOSIT]))),
      );
      crossrefLoad.mockClear();
      const building = buildCvFromOrcid({ orcid: RESOLVED.orcid, id: "cv_1" });
      return { building, release: () => release() };
    }

    it("asks Crossref about the works already known, without waiting for it", async () => {
      const { building, release } = heldBuild();
      await vi.waitFor(() => expect(crossrefLoad).toHaveBeenCalledTimes(1));
      expect(crossrefLoad.mock.calls[0]![0]).toContain("10.1/target");
      expect(mocks.enrichCvWithForrtReplications).not.toHaveBeenCalled();
      release();
      await building;
    });

    it("never runs two Crossref loads at once", async () => {
      const { building, release } = heldBuild();
      let finishEarly: () => void = () => {};
      crossrefLoad.mockImplementationOnce(
        () => new Promise((resolve) => (finishEarly = () => resolve(new Map()))),
      );
      await vi.waitFor(() => expect(crossrefLoad).toHaveBeenCalledTimes(1));
      release();
      await vi.waitFor(() => expect(mocks.enrichCvWithSciety).toHaveBeenCalled());
      expect(crossrefLoad).toHaveBeenCalledTimes(1);
      finishEarly();
      await building;
      expect(crossrefLoad).toHaveBeenCalledTimes(2);
    });

    it("builds the same CV as when DataCite answers first", async () => {
      const { building, release } = heldBuild();
      await vi.waitFor(() => expect(crossrefLoad).toHaveBeenCalled());
      release();
      const late = await building;
      mocks.fetchDatacite.mockResolvedValue([DEPOSIT]);
      const early = await buildCvFromOrcid({ orcid: RESOLVED.orcid, id: "cv_1" });
      expect(late.cv.sections.some((s) => s.type === "datasets")).toBe(true);
      expect(late.cv.sections).toEqual(
        JSON.parse(
          JSON.stringify(early.cv.sections).replaceAll(early.report.syncedAt, late.report.syncedAt),
        ),
      );
    });
  });
});

describe("syncCvForUser", () => {
  it("resolves, pulls works + editorial, builds, and upserts", async () => {
    mocks.findUnique.mockResolvedValue(null); // no existing row
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(cv.sections[0]!.type).toBe("publications");
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
    expect(mocks.fetchEditorial).toHaveBeenCalled();
  });

  it("lets go of the kept DataCite answer once the CV is stored, and not before", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    mocks.upsert.mockRejectedValueOnce(new Error("db down"));
    const sync = () => syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    await expect(sync()).rejects.toThrow("db down");
    expect(mocks.settleLateAnswer).not.toHaveBeenCalled();
    await sync();
    expect(mocks.settleLateAnswer).toHaveBeenCalledTimes(1);
    // Right after the write: what follows it can take a while.
    expect(mocks.settleLateAnswer.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.applyOaiDeletions.mock.invocationCallOrder[0]!,
    );
  });

  it("stores the per-work funder ids (meta.funders) in the persisted document — create and update", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    const ownFunders = (doc: CanonicalCv) =>
      doc.sections
        .flatMap((s) => s.items)
        .find((it) => it.sourceId === "https://openalex.org/W4300000001")?.meta.funders;
    // The fixture's own work acknowledges two funders; both reach the stored
    // document (only the PUBLIC surfaces strip them — see work-funders.test.ts).
    expect(ownFunders(cv)).toHaveLength(2);
    const arg = mocks.upsert.mock.calls[0]![0] as {
      create: { document: CanonicalCv };
      update: { document: CanonicalCv };
    };
    expect(ownFunders(arg.create.document)).toEqual(ownFunders(cv));
    expect(ownFunders(arg.update.document)).toEqual(ownFunders(cv));
  });

  it("runs the self-archiving pass on the owner sync, and persists what it returns — the preview build never runs it", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    selfArchivingPass.mockClear();
    selfArchivingPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: "marked by the rights pass",
    }));
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(selfArchivingPass).toHaveBeenCalledTimes(1);
    expect(selfArchivingPass.mock.calls[0]![1]).toBe(process.env.OPENALEX_MAILTO);
    expect(cv.notes).toBe("marked by the rights pass");
    const arg = mocks.upsert.mock.calls[0]![0] as {
      create: { document: CanonicalCv };
      update: { document: CanonicalCv };
    };
    expect(arg.create.document.notes).toBe("marked by the rights pass");
    expect(arg.update.document.notes).toBe("marked by the rights pass");

    selfArchivingPass.mockClear();
    await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(selfArchivingPass).not.toHaveBeenCalled();
  });

  it("runs the repository pass after the rights pass on the owner sync, and persists what it returns — the preview build never runs it", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    selfArchivingPass.mockClear();
    depositRepositoriesPass.mockClear();
    selfArchivingPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: "rights",
    }));
    depositRepositoriesPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: (doc as CanonicalCv).notes + " then repositories",
    }));
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(depositRepositoriesPass).toHaveBeenCalledTimes(1);
    expect(cv.notes).toBe("rights then repositories");
    const arg = mocks.upsert.mock.calls[0]![0] as {
      create: { document: CanonicalCv };
      update: { document: CanonicalCv };
    };
    expect(arg.create.document.notes).toBe("rights then repositories");
    expect(arg.update.document.notes).toBe("rights then repositories");

    depositRepositoriesPass.mockClear();
    await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(depositRepositoriesPass).not.toHaveBeenCalled();
  });

  it("runs the repository-copies pass after the repository pass on the owner sync, with the mailto — the preview build never runs it", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    depositRepositoriesPass.mockClear();
    repositoryCopiesPass.mockClear();
    depositRepositoriesPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: "repositories",
    }));
    repositoryCopiesPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: (doc as CanonicalCv).notes + " then copies",
    }));
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(repositoryCopiesPass).toHaveBeenCalledTimes(1);
    expect(repositoryCopiesPass.mock.calls[0]![1]).toBe(process.env.OPENALEX_MAILTO);
    expect(cv.notes).toBe("repositories then copies");
    const arg = mocks.upsert.mock.calls[0]![0] as { update: { document: CanonicalCv } };
    expect(arg.update.document.notes).toBe("repositories then copies");

    repositoryCopiesPass.mockClear();
    await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(repositoryCopiesPass).not.toHaveBeenCalled();
  });

  it("runs the guideline-citations pass after the copies pass on the owner sync, with the mailto — the preview build never runs it", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    repositoryCopiesPass.mockClear();
    guidelineCitationsPass.mockClear();
    repositoryCopiesPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: "copies",
    }));
    guidelineCitationsPass.mockImplementationOnce(async (doc: unknown) => ({
      ...(doc as CanonicalCv),
      notes: (doc as CanonicalCv).notes + " then guidelines",
    }));
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(guidelineCitationsPass).toHaveBeenCalledTimes(1);
    expect(guidelineCitationsPass.mock.calls[0]![1]).toBe(process.env.OPENALEX_MAILTO);
    expect(cv.notes).toBe("copies then guidelines");
    const arg = mocks.upsert.mock.calls[0]![0] as { update: { document: CanonicalCv } };
    expect(arg.update.document.notes).toBe("copies then guidelines");

    guidelineCitationsPass.mockClear();
    await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(guidelineCitationsPass).not.toHaveBeenCalled();
  });

  it("denormalises the current affiliation's ROR id on sync (and the resync that reuses it)", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    vi.mocked(fetchOrcidPositions).mockResolvedValueOnce([
      { putCode: "cur", organization: "Nagoya University", startYear: 2024, rorId: "04chrp450" },
    ]);
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    const arg = mocks.upsert.mock.calls[0]![0] as {
      create: { currentRorId: string | null };
      update: { currentRorId: string | null };
    };
    expect(arg.create.currentRorId).toBe("04chrp450");
    expect(arg.update.currentRorId).toBe("04chrp450");

    // No ROR-resolved position → the key is written as null (never left stale).
    mocks.upsert.mockClear();
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    const bare = mocks.upsert.mock.calls[0]![0] as { update: { currentRorId: string | null } };
    expect(bare.update.currentRorId).toBeNull();
  });

  it("writes the counts-only institution aggregate beside the ROR key on sync (create and update)", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    const expected = computeCvAggregates(cv);
    expect(expected.worksTotal).toBeGreaterThan(0);
    const arg = mocks.upsert.mock.calls[0]![0] as {
      create: { institutionAggregates: unknown; visibleCurrentRorIds: string[] };
      update: { institutionAggregates: unknown; visibleCurrentRorIds: string[] };
    };
    expect(arg.create.institutionAggregates).toEqual(expected);
    expect(arg.update.institutionAggregates).toEqual(expected);
    // And the visible current affiliations the institution-page reader checks
    // the pinned consent against, from the same document on the same write.
    expect(arg.create.visibleCurrentRorIds).toEqual(visibleCurrentRorIds(cv));
    expect(arg.update.visibleCurrentRorIds).toEqual(visibleCurrentRorIds(cv));
  });

  it("writes the visible current ROR ids beside the OAI key on sync: the first of them, or [] with none", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue([]);
    vi.mocked(fetchOrcidPositions).mockResolvedValueOnce([
      { putCode: "e1", organization: "Nagoya University", startYear: 2024, rorId: "04chrp450" },
      { putCode: "e2", organization: "CHU de Caen", startYear: 2023, rorId: "05m32f987" },
    ]);
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    const arg = mocks.upsert.mock.calls[0]![0] as {
      update: { currentRorId: string | null; visibleCurrentRorIds: string[] };
    };
    expect(arg.update.visibleCurrentRorIds).toEqual(["04chrp450", "05m32f987"]);
    expect(arg.update.currentRorId).toBe("04chrp450");

    // No position at all → [] (never left stale), like the null key.
    mocks.upsert.mockClear();
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    const bare = mocks.upsert.mock.calls[0]![0] as { update: { visibleCurrentRorIds: string[] } };
    expect(bare.update.visibleCurrentRorIds).toEqual([]);
  });

  it("records ROR's own name for every confident institution match (fail-soft)", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    mocks.canonicalizeInstitutions.mockImplementation(async (input) => ({
      result: input,
      used: true,
      orgs: [
        { id: "https://ror.org/04chrp450", name: "Nagoya University", countryCode: "JP" },
        { id: "https://ror.org/051kpcy16", name: "Caen University Hospital" },
      ],
    }));
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.institutionUpsert).toHaveBeenCalledTimes(2);
    expect(mocks.institutionUpsert.mock.calls[0]![0]).toMatchObject({
      where: { rorId: "04chrp450" },
      create: { rorId: "04chrp450", name: "Nagoya University", country: "JP", source: "ror" },
    });
    expect(mocks.institutionUpsert.mock.calls[1]![0].where).toEqual({ rorId: "051kpcy16" });

    // The write is fail-soft: a database error there never fails the sync.
    mocks.institutionUpsert.mockRejectedValue(new Error("db down"));
    mocks.upsert.mockClear();
    await expect(syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid })).resolves.toBeDefined();
    expect(mocks.upsert).toHaveBeenCalledTimes(1);
  });

  it("keeps the OpenAlex funder crosswalk warm for the built document, AFTER the write (the owner's document never waits on it)", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const order: string[] = [];
    mocks.recordWorkFunders.mockImplementation(async () => {
      order.push("funders");
    });
    mocks.upsert.mockImplementation(async () => {
      order.push("write");
      return {};
    });
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.recordWorkFunders).toHaveBeenCalledTimes(1);
    const [doc, now] = mocks.recordWorkFunders.mock.calls[0]!;
    expect(doc).toBe(cv);
    expect(now).toBeInstanceOf(Date);
    expect(order).toEqual(["write", "funders"]);
  });

  it("reports the first sync as initial (no per-item flood) and persists the report", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { report } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(report.initial).toBe(true);
    expect(report.addedTotal).toBeGreaterThan(0);
    expect(report.added).toEqual([]);
    expect(report.sourceCounts?.openalex).toBe(works.length);
    expect(report.timingsMs?.["openalex.works"]).toBeTypeOf("number");
    const upsertArg = mocks.upsert.mock.calls[0]![0] as {
      create: { lastSyncReport?: unknown };
      update: { lastSyncReport?: unknown };
    };
    expect(upsertArg.create.lastSyncReport).toEqual(report);
    expect(upsertArg.update.lastSyncReport).toEqual(report);
  });

  it("reports what a re-sync changed relative to the stored document", async () => {
    // Previous document was built WITHOUT the first work → the re-sync adds it.
    const prevDoc = buildCanonicalCv({
      id: "cv_1",
      resolved: RESOLVED,
      works: works.slice(1),
      now: "2026-06-02T00:00:00.000Z",
    });
    mocks.findUnique.mockResolvedValue({ id: "cv_1", document: prevDoc });
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { report } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(report.initial).toBe(false);
    expect(report.addedTotal).toBe(1);
    expect(report.removedTotal).toBe(0);
    expect(report.added).toHaveLength(1);
    expect(report.added[0]!.title.length).toBeGreaterThan(0);
  });

  it("getLastSyncReport returns the stored report and degrades a corrupt one to null", async () => {
    const stored = {
      syncedAt: "2026-06-11T00:00:00.000Z",
      initial: false,
      addedTotal: 2,
      removedTotal: 0,
      added: [],
      reviewCandidates: 1,
    };
    mocks.findUnique.mockResolvedValue({ lastSyncReport: stored });
    expect(await getLastSyncReport("u1")).toEqual(stored);
    mocks.findUnique.mockResolvedValue({ lastSyncReport: { garbage: true } });
    expect(await getLastSyncReport("u1")).toBeNull();
    mocks.findUnique.mockResolvedValue(null);
    expect(await getLastSyncReport("u1")).toBeNull();
  });

  it("labels peer reviews by resolved journal name, not the publisher", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue([]);
    mocks.fetchPeerReviews.mockResolvedValue([
      { issn: "1471-2415", organization: "Springer Nature", count: 2 },
    ]);
    mocks.fetchJournalNames.mockResolvedValue(new Map([["1471-2415", "BMC Ophthalmology"]]));
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.fetchJournalNames).toHaveBeenCalledWith(["1471-2415"]);
    const pr = cv.sections.find((s) => s.type === "peer-review");
    expect(pr?.items[0]?.displayText).toBe("BMC Ophthalmology — 2 reviews");
  });

  it("keeps the publisher fallback for a peer review with no ISSN, without mutating the source", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue([]);
    const groups = [
      { issn: "1471-2415", organization: "Springer Nature", count: 2 },
      { organization: "Some Society", count: 1 }, // no ISSN → the no-issn remap branch
    ];
    mocks.fetchPeerReviews.mockResolvedValue(groups);
    mocks.fetchJournalNames.mockResolvedValue(new Map([["1471-2415", "BMC Ophthalmology"]]));
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.fetchJournalNames).toHaveBeenCalledWith(["1471-2415"]);
    const texts =
      cv.sections.find((s) => s.type === "peer-review")?.items.map((i) => i.displayText) ?? [];
    expect(texts.some((t) => t?.includes("BMC Ophthalmology"))).toBe(true); // ISSN resolved
    expect(texts.some((t) => t?.includes("Some Society"))).toBe(true); // publisher fallback kept
    // The ORCID client's array was remapped immutably — the original is untouched.
    expect((groups[0] as { journal?: string }).journal).toBeUndefined();
  });

  it("feeds ORCID-discovered works in as hidden review candidates", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue([]);
    mocks.discoverOrcid.mockResolvedValue([
      {
        id: "https://openalex.org/W9000001",
        doi: "https://doi.org/10.9/orphan",
        title: "An ORCID-listed paper OpenAlex missed",
        display_name: "An ORCID-listed paper OpenAlex missed",
        publication_year: 2022,
        type: "article",
        authorships: [],
        primary_location: { source: { display_name: "J. Orphans", type: "journal" } },
      },
    ]);
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    // Discovery was queried with the freshly-pulled works + the (absent) previous
    // CV + the shared, once-fetched ORCID /works payload.
    expect(mocks.discoverOrcid).toHaveBeenCalledWith({
      orcid: RESOLVED.orcid,
      openAlexWorks: [],
      previous: null,
      orcidWorks: ORCID_WORKS,
    });
    const pubs = cv.sections.find((s) => s.type === "publications");
    const cand = pubs?.items.find((i) => i.id === "W9000001");
    expect(cand?.included).toBe(false);
    expect(cand?.meta.reviewFlag).toBe("orcid-doi");
  });

  it("threads ORCID work types into the build to route a poster out of Preprints", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    // A venue-less work (isPreprint → true) the user lists; ORCID types it a poster.
    mocks.fetchWorks.mockResolvedValue([
      {
        id: "https://openalex.org/WPOSTER",
        doi: "https://doi.org/10.7/poster",
        title: "A conference poster",
        display_name: "A conference poster",
        publication_year: 2024,
        type: "article",
        authorships: [
          {
            author_position: "first",
            author: { id: "https://openalex.org/A5001069481", display_name: "Basile Chrétien" },
            raw_author_name: "Basile Chrétien",
          },
        ],
        primary_location: null,
      },
    ]);
    mocks.fetchOrcidWorkTypes.mockResolvedValue({ "10.7/poster": "conference-poster" });
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    // /works is fetched ONCE and the shared payload is threaded into work-types.
    expect(mocks.fetchOrcidWorks).toHaveBeenCalledTimes(1);
    expect(mocks.fetchOrcidWorkTypes).toHaveBeenCalledWith(RESOLVED.orcid, ORCID_WORKS);
    const other = cv.sections.find((s) => s.type === "other");
    expect(other?.items.find((i) => i.id === "WPOSTER")?.meta.peerReviewed).toBe(false);
    expect(cv.sections.find((s) => s.type === "preprints")).toBeUndefined();
  });

  it("builds an empty CV when the ORCID resolves to no OpenAlex author", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(null);
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid, fallbackName: "X" });
    expect(cv.owner.displayName).toBe("X");
    expect(mocks.fetchWorks).not.toHaveBeenCalled();
  });

  it("wires datasets/conference/grant-candidates/trials, name+org matching, and Wikidata", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue({
      ...RESOLVED,
      affiliations: [{ institution: "Nagoya University" }],
    });
    mocks.fetchWorks.mockResolvedValue([]);
    mocks.fetchOpenaire.mockResolvedValue([
      { openaireId: "oa::1", title: "A dataset", type: "dataset", year: 2024 },
    ]);
    mocks.fetchDblp.mockResolvedValue([
      { key: "conf/x/1", title: "A paper", venue: "JCDL", year: 2021 },
    ]);
    mocks.fetchNih.mockResolvedValue([
      {
        source: "nih",
        externalId: "5R01",
        title: "NIH grant",
        funder: "NIGMS",
        org: "Nagoya University",
        startYear: 2021,
      },
    ]);
    mocks.fetchClinicalTrials.mockResolvedValue([
      {
        source: "clinicaltrials",
        registryId: "NCT1",
        title: "A trial",
        org: "Nagoya University",
        startYear: 2020,
      },
    ]);
    mocks.fetchEpo.mockResolvedValue([
      {
        source: "epo",
        publicationNumber: "EP1",
        title: "A patent",
        applicants: ["Nagoya University"],
        inventors: ["Basile Chrétien"],
        year: 2023,
      },
    ]);
    mocks.fetchWikidata.mockResolvedValue({
      wikidataUri: "http://www.wikidata.org/entity/Q1",
      sameAs: ["http://www.wikidata.org/entity/Q1", "https://viaf.org/viaf/1"],
      awards: [],
    });

    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });

    expect(cv.sections.find((s) => s.type === "datasets")).toBeDefined();
    expect(cv.sections.find((s) => s.type === "conference")).toBeDefined();
    // Name+org matched → review candidates, hidden by default.
    expect(cv.sections.find((s) => s.type === "clinical-trials")?.items[0]?.included).toBe(false);
    expect(cv.sections.find((s) => s.type === "patents")?.items[0]?.included).toBe(false);
    expect(mocks.fetchEpo).toHaveBeenCalledWith(
      "Basile Chrétien",
      expect.arrayContaining(["Nagoya University"]),
    );
    const nih = cv.sections.find((s) => s.type === "grants")?.items.find((i) => i.source === "nih");
    expect(nih?.included).toBe(false);
    expect(nih?.meta.reviewFlag).toBe("name-matched");
    // The registries were queried with the display name + an org.
    expect(mocks.fetchNih).toHaveBeenCalledWith(
      "Basile Chrétien",
      expect.arrayContaining(["Nagoya University"]),
    );
    // Wikidata is stored on the owner + recorded in provenance.
    expect(cv.owner.wikidataUri).toBe("http://www.wikidata.org/entity/Q1");
    expect(cv.owner.wikidataSameAs).toContain("https://viaf.org/viaf/1");
    expect(cv.provenance.sources).toContain("wikidata");
  });

  it("auto-includes an ORCID self-asserted patent (identifier-matched)", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue([]);
    mocks.fetchOrcidPatents.mockResolvedValue([
      {
        source: "orcid",
        title: "A self-asserted apparatus",
        applicants: [],
        inventors: [],
        year: 2022,
        sourceId: "42",
        publicationNumber: "US9999999B2",
      },
    ]);
    const { cv } = await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.fetchOrcidPatents).toHaveBeenCalledWith(RESOLVED.orcid, ORCID_WORKS);
    const self = cv.sections
      .find((s) => s.type === "patents")
      ?.items.find((i) => i.id === "patent:orcid:US9999999B2");
    expect(self?.source).toBe("orcid");
    expect(self?.included).toBe(true); // ORCID self-assertion → auto-included
    expect(self?.meta.reviewFlag).toBeUndefined();
  });
});

describe("buildCvFromOrcid (session-less, shared with the no-login preview)", () => {
  it("builds from ORCID with no DB access (defaults previous+id) and never persists", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    const { cv, report } = await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(cv.sections[0]!.type).toBe("publications");
    // No `previous` → treated as a first build.
    expect(report.initial).toBe(true);
    // Pure of the database: no read, no upsert (the sync path owns persistence).
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  // End-to-end guard for the Open Editors Plus trust tiers. The tier logic has
  // unit tests against buildCanonicalCv, and the queries have unit tests against
  // a mocked Prisma — but nothing previously asserted that a candidate survives
  // the whole path from client to rendered section. A wiring slip (wrong
  // destructuring order, a dropped spread) passed every test and was only caught
  // in production. Reported by DIBISO / Université Paris-Saclay: a chief editor
  // whose Elsevier editorship was absent because that publisher prints no ORCID.
  it("threads OEP candidates through to Editorial Roles, hidden for review", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    mocks.fetchEditorial.mockResolvedValue([
      { journal: "Biomolecules", role: "Section Board Member", trust: "scraped" },
    ]);
    mocks.fetchEditorialCandidates.mockResolvedValue([
      {
        journal: "Respiratory Medicine and Research",
        role: "Editor-in-chief",
        trust: "propagated",
      },
    ]);

    const { cv, report } = await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    const editorial = cv.sections.find((s) => s.id === "editorial");
    expect(editorial).toBeDefined();
    expect(editorial!.items).toHaveLength(2);

    const scraped = editorial!.items.find((i) => i.displayText?.includes("Biomolecules"))!;
    expect(scraped.included).toBe(true);
    expect(scraped.meta.reviewFlag).toBeUndefined();

    const candidate = editorial!.items.find((i) =>
      i.displayText?.includes("Respiratory Medicine"),
    )!;
    expect(candidate).toBeDefined();
    expect(candidate.included).toBe(false);
    expect(candidate.meta.reviewFlag).toBe("name-matched");

    // The candidate tier gets its own provenance line, so the panel reports it
    // under "matched by name — review these" instead of under-counting OEP.
    expect(report.sourceCounts?.oep).toBe(1);
    expect(report.sourceCounts?.["oep.candidates"]).toBe(1);
  });

  it("keys the candidate query on identifiers only, never on a name", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(mocks.fetchEditorialCandidates).toHaveBeenCalledWith({
      orcid: RESOLVED.orcid,
      authorIds: RESOLVED.authorIds,
    });
  });

  it("still builds when the candidate lookup fails soft", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    mocks.fetchEditorial.mockResolvedValue([
      { journal: "Biomolecules", role: "Section Board Member", trust: "scraped" },
    ]);
    // The client swallows a query error and returns []; the zero is the only
    // trace, which is exactly why it now has its own sourceCounts line.
    mocks.fetchEditorialCandidates.mockResolvedValue([]);

    const { cv, report } = await buildCvFromOrcid({ orcid: RESOLVED.orcid });
    expect(cv.sections.find((s) => s.id === "editorial")!.items).toHaveLength(1);
    expect(report.sourceCounts?.["oep.candidates"]).toBe(0);
  });
});

describe("saveCvForUser", () => {
  it("throws when there is no existing CV row", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(saveCvForUser("u1", DOC)).rejects.toBeInstanceOf(CvNotFoundError);
  });
  it("updates and triggers consent-gated logging", async () => {
    mocks.findUnique.mockResolvedValue({ document: DOC });
    await saveCvForUser("u1", DOC);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.logCvSave).toHaveBeenCalledTimes(1);
  });

  it("denormalises the current affiliation's ROR id on every save (the OAI set key)", async () => {
    mocks.findUnique.mockResolvedValue({ document: AFFILIATED_DOC });
    await saveCvForUser("u1", AFFILIATED_DOC);
    expect(mocks.update.mock.calls[0]![0].data.currentRorId).toBe("04chrp450");
  });

  it("writes the institution aggregate beside the ROR key on every save, so a curation change reaches the page", async () => {
    mocks.findUnique.mockResolvedValue({ document: AFFILIATED_DOC });
    await saveCvForUser("u1", AFFILIATED_DOC);
    expect(mocks.update.mock.calls[0]![0].data.institutionAggregates).toEqual(
      computeCvAggregates(AFFILIATED_DOC),
    );
    // Hiding a work changes the stored aggregate on the same write.
    const pubs = AFFILIATED_DOC.sections.find((s) => s.type === "publications")!;
    const hidden = setItemIncluded(AFFILIATED_DOC, pubs.id, pubs.items[0]!.id, false);
    mocks.update.mockClear();
    await saveCvForUser("u1", hidden);
    const after = mocks.update.mock.calls[0]![0].data.institutionAggregates as {
      worksTotal: number;
    };
    expect(after.worksTotal).toBe(computeCvAggregates(AFFILIATED_DOC).worksTotal - 1);
  });

  it("writes the visible current ROR ids on every save, so a consent lapses in SQL the moment the position is hidden", async () => {
    mocks.findUnique.mockResolvedValue({ document: AFFILIATED_DOC });
    await saveCvForUser("u1", AFFILIATED_DOC);
    expect(mocks.update.mock.calls[0]![0].data.visibleCurrentRorIds).toEqual(["04chrp450"]);

    const positions = AFFILIATED_DOC.sections.find((s) => s.type === "positions")!;
    const hidden = setItemIncluded(AFFILIATED_DOC, positions.id, positions.items[0]!.id, false);
    mocks.update.mockClear();
    await saveCvForUser("u1", hidden);
    expect(mocks.update.mock.calls[0]![0].data.visibleCurrentRorIds).toEqual([]);
  });

  it("clears the ROR key when the current position is hidden or absent", async () => {
    const positions = AFFILIATED_DOC.sections.find((s) => s.type === "positions")!;
    const hidden = setItemIncluded(AFFILIATED_DOC, positions.id, positions.items[0]!.id, false);
    mocks.findUnique.mockResolvedValue({ document: AFFILIATED_DOC });
    await saveCvForUser("u1", hidden);
    expect(mocks.update.mock.calls[0]![0].data.currentRorId).toBeNull();

    mocks.update.mockClear();
    mocks.findUnique.mockResolvedValue({ document: DOC });
    await saveCvForUser("u1", DOC);
    expect(mocks.update.mock.calls[0]![0].data.currentRorId).toBeNull();
  });

  it("drops the owner's cached anonymous preview, so a correction lands at once", async () => {
    // The anonymous /preview/[orcid] build applies this researcher's own
    // disambiguation corrections. Without this the owner could mark a namesake's
    // paper "not mine" and still see it on their own public preview for the rest
    // of the cache TTL. Uses the REAL cache, so it asserts the wiring rather than
    // a spy that would pass on any function call.
    __resetOrcidPreviewCache();
    const orcid = DOC.owner.orcid!;
    setCachedOrcidPreview(orcid, { html: "<p>stale</p>", name: "A Researcher", cv: DOC });
    expect(getCachedOrcidPreview(orcid)).not.toBeNull();

    mocks.findUnique.mockResolvedValue({ document: DOC });
    await saveCvForUser("u1", DOC);

    expect(getCachedOrcidPreview(orcid)).toBeNull();
    __resetOrcidPreviewCache();
  });

  it("rejects a save that exceeds the total-item cap, before any DB write", async () => {
    const mkItem = (i: number): CvItem => ({
      id: `i${i}`,
      source: "manual",
      sourceId: "m",
      included: true,
      notMine: false,
      order: i,
      authoredBySelf: false,
      selfNameVariants: [],
      meta: {},
    });
    const bomb = {
      ...DOC,
      sections: [
        {
          id: "publications",
          type: "publications" as const,
          title: "P",
          visible: true,
          order: 0,
          items: Array.from({ length: 10_000 }, (_, i) => mkItem(i)),
        },
        {
          id: "preprints",
          type: "preprints" as const,
          title: "Pre",
          visible: true,
          order: 1,
          items: Array.from({ length: 2_001 }, (_, i) => mkItem(i + 10_000)),
        },
      ],
    };
    expect(cvItemCount(bomb)).toBe(12_001);
    // Each section is within the per-section cap, so Zod parse succeeds — the
    // total-item cap is what rejects it, and it does so before touching the DB.
    mocks.findUnique.mockResolvedValue({ document: DOC });
    await expect(saveCvForUser("u1", bomb)).rejects.toBeInstanceOf(CvTooLargeError);
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("capCvItems", () => {
  const mkSection = (id: string, count: number) =>
    ({
      id,
      type: "publications",
      title: id,
      visible: true,
      order: 0,
      items: Array.from({ length: count }, (_, i) => ({ id: `${id}-${i}` })),
    }) as unknown as CanonicalCv["sections"][number];
  const mk = (counts: number[]) =>
    ({ sections: counts.map((c, i) => mkSection(`s${i}`, c)) }) as unknown as CanonicalCv;

  it("returns the same object when already under the cap", () => {
    const cv = mk([3]);
    expect(capCvItems(cv, 10)).toBe(cv);
  });

  it("trims later sections first, preserving section + item order", () => {
    const out = capCvItems(mk([5, 5]), 7);
    expect(out.sections[0]!.items).toHaveLength(5); // first section kept whole
    expect(out.sections[1]!.items).toHaveLength(2); // second trimmed to fill budget
    expect(cvItemCount(out)).toBe(7);
  });

  it("empties sections that fall entirely past the budget", () => {
    const out = capCvItems(mk([10, 5]), 8);
    expect(out.sections[0]!.items).toHaveLength(8);
    expect(out.sections[1]!.items).toHaveLength(0);
    expect(cvItemCount(out)).toBe(8);
  });
});

/** A stored Cv row with no consents (Prisma always returns the consent columns). */
const BARE_ROW = {
  id: "abcd1234ef",
  showOnInstitutionPage: false,
  consentedRorIds: [] as string[],
};

describe("publish state", () => {
  it("reports defaults when no row exists", async () => {
    mocks.findUnique.mockResolvedValue(null);
    expect(await getPublishState("u1")).toEqual({
      published: false,
      publicSlug: null,
      indexable: false,
      listUnderAffiliation: false,
      affiliationRorId: null,
      allowEmbedding: false,
      embedOrigins: [],
      showOnInstitutionPage: false,
      consentedRorIds: [],
      currentAffiliations: [],
      visibleCurrentRorIds: [],
      lapsedRorIds: [],
      shareReconciliationRows: false,
    });
  });

  it("reports the second institution opt-in (the reconciliation rows) from its column", async () => {
    mocks.findUnique.mockResolvedValue({
      published: true,
      publicSlug: "s",
      publicIndexable: true,
      listUnderAffiliation: false,
      currentRorId: "04chrp450",
      showOnInstitutionPage: true,
      consentedRorIds: ["04chrp450"],
      shareReconciliationRows: true,
      document: AFFILIATED_DOC,
    });
    expect(await getPublishState("u1")).toMatchObject({ shareReconciliationRows: true });
  });

  it("reports the affiliation-listing opt-in and the ROR key the toggle depends on", async () => {
    mocks.findUnique.mockResolvedValue({
      published: true,
      publicSlug: "s",
      publicIndexable: true,
      listUnderAffiliation: true,
      currentRorId: "04chrp450",
      showOnInstitutionPage: false,
      consentedRorIds: [],
      document: AFFILIATED_DOC,
    });
    expect(await getPublishState("u1")).toMatchObject({
      listUnderAffiliation: true,
      affiliationRorId: "04chrp450",
    });
  });

  it("reports the institution-page consent with the picker and the re-ask, derived from the stored document", async () => {
    mocks.findUnique.mockResolvedValue({
      published: true,
      publicSlug: "s",
      publicIndexable: true,
      listUnderAffiliation: false,
      currentRorId: "04chrp450",
      showOnInstitutionPage: true,
      // Consented at a previous institution too: that id is no longer a visible
      // current position, so it is LAPSED (re-asked), never moved to Nagoya.
      consentedRorIds: ["04chrp450", "02kpeqv85"],
      document: AFFILIATED_DOC,
    });
    expect(await getPublishState("u1")).toMatchObject({
      showOnInstitutionPage: true,
      consentedRorIds: ["04chrp450", "02kpeqv85"],
      currentAffiliations: [{ rorId: "04chrp450", name: "Nagoya University" }],
      visibleCurrentRorIds: ["04chrp450"],
      lapsedRorIds: ["02kpeqv85"],
    });
  });

  it("mints a slug on first publish", async () => {
    mocks.findUnique.mockResolvedValue({ ...BARE_ROW, document: DOC, publicSlug: null });
    mocks.update.mockResolvedValue({
      published: true,
      publicSlug: "basile-chretien-abcd1234",
      publicIndexable: false,
    });
    const state = await setPublishState("u1", true);
    expect(state.published).toBe(true);
    expect(state.indexable).toBe(false);
    const slugArg = mocks.update.mock.calls[0]![0].data.publicSlug as string;
    expect(slugArg).toMatch(/^basile-chretien-/);
  });

  it("only allows indexing while published (and clears it on unpublish)", async () => {
    mocks.findUnique.mockResolvedValue({ ...BARE_ROW, document: DOC, publicSlug: "s" });
    mocks.update.mockResolvedValue({
      published: true,
      publicSlug: "s",
      publicIndexable: true,
    });
    await setPublishState("u1", true, true);
    expect(mocks.update.mock.calls[0]![0].data.publicIndexable).toBe(true);

    mocks.update.mockClear();
    mocks.update.mockResolvedValue({ published: false, publicSlug: "s", publicIndexable: false });
    await setPublishState("u1", false, true); // indexable requested but not published
    expect(mocks.update.mock.calls[0]![0].data.publicIndexable).toBe(false);
  });

  it("throws when publishing a non-existent CV", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await expect(setPublishState("u1", true)).rejects.toBeInstanceOf(CvNotFoundError);
  });

  describe("other websites may show a section (embedding consent)", () => {
    const published = { published: true, publicSlug: "s", publicIndexable: false };
    const stored = (allowEmbedding: boolean, embedOrigins: string[]) => ({
      ...BARE_ROW,
      document: DOC,
      publicSlug: "s",
      allowEmbedding,
      embedOrigins,
    });
    const written = () => mocks.update.mock.calls[0]![0].data;

    it("reports the stored consent and sites", async () => {
      mocks.findUnique.mockResolvedValue({
        published: true,
        publicSlug: "s",
        allowEmbedding: true,
        embedOrigins: ["https://www.unicaen.fr"],
        showOnInstitutionPage: false,
        consentedRorIds: [],
        document: DOC,
      });
      expect(await getPublishState("u1")).toMatchObject({
        allowEmbedding: true,
        embedOrigins: ["https://www.unicaen.fr"],
      });
    });

    it("is stored when asked while published, with the sites normalised, and does not need indexing", async () => {
      mocks.findUnique.mockResolvedValue(stored(false, []));
      mocks.update.mockResolvedValue(published);
      const state = await setPublishState("u1", true, false, false, undefined, undefined, {
        allow: true,
        origins: ["www.unicaen.fr/", "*.nagoya-u.ac.jp"],
      });
      expect(written()).toMatchObject({
        publicIndexable: false,
        allowEmbedding: true,
        embedOrigins: ["https://www.unicaen.fr", "https://*.nagoya-u.ac.jp"],
      });
      expect(state).toMatchObject({
        allowEmbedding: true,
        embedOrigins: ["https://www.unicaen.fr", "https://*.nagoya-u.ac.jp"],
      });
    });

    it("keeps both fields when the request does not mention them", async () => {
      mocks.findUnique.mockResolvedValue(stored(true, ["https://www.unicaen.fr"]));
      mocks.update.mockResolvedValue(published);
      await setPublishState("u1", true, true);
      expect(written()).toMatchObject({
        allowEmbedding: true,
        embedOrigins: ["https://www.unicaen.fr"],
      });
    });

    it("is cleared on unpublish, and the sites stay so turning it on again never widens it", async () => {
      mocks.findUnique.mockResolvedValue(stored(true, ["https://www.unicaen.fr"]));
      mocks.update.mockResolvedValue({ ...published, published: false });
      await setPublishState("u1", false, false, false, undefined, undefined, { allow: true });
      expect(written()).toMatchObject({
        allowEmbedding: false,
        embedOrigins: ["https://www.unicaen.fr"],
      });
    });

    it("refuses an invalid site before writing anything", async () => {
      mocks.findUnique.mockResolvedValue(stored(false, []));
      await expect(
        setPublishState("u1", true, false, false, undefined, undefined, {
          allow: true,
          origins: ["http://plain.example.org"],
        }),
      ).rejects.toBeInstanceOf(EmbedOriginError);
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it("drops the CV's cached embeds on every change, so turning it off is immediate", async () => {
      setCachedEmbed("s", "publications?", {
        html: "<p>x</p>",
        indexable: false,
        frameAncestors: "'self' https:",
      });
      mocks.findUnique.mockResolvedValue(stored(true, []));
      mocks.update.mockResolvedValue(published);
      await setPublishState("u1", true, false, false, undefined, undefined, { allow: false });
      expect(getCachedEmbed("s", "publications?")).toBeNull();
    });
  });

  describe("list under my current affiliation (OAI set opt-in)", () => {
    const row = (document: unknown) => ({
      id: "abcd1234ef",
      document,
      publicSlug: "s",
      showOnInstitutionPage: false,
      consentedRorIds: [],
    });

    it("is accepted only with indexing AND a ROR-resolved current position", async () => {
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      mocks.update.mockResolvedValue({
        published: true,
        publicSlug: "s",
        publicIndexable: true,
        listUnderAffiliation: true,
        currentRorId: "04chrp450",
      });
      const state = await setPublishState("u1", true, true, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        publicIndexable: true,
        listUnderAffiliation: true,
        currentRorId: "04chrp450",
      });
      expect(state.listUnderAffiliation).toBe(true);
      expect(state.affiliationRorId).toBe("04chrp450");
    });

    it("writes the institution aggregate beside the ROR key on every publish-state change (a database null for an unparseable document)", async () => {
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      mocks.update.mockResolvedValue({ published: true, publicSlug: "s", publicIndexable: true });
      await setPublishState("u1", true, true);
      expect(mocks.update.mock.calls[0]![0].data.institutionAggregates).toEqual(
        computeCvAggregates(AFFILIATED_DOC),
      );
      expect(mocks.update.mock.calls[0]![0].data.visibleCurrentRorIds).toEqual(["04chrp450"]);
      mocks.update.mockClear();
      mocks.findUnique.mockResolvedValue(row({ junk: true }));
      await setPublishState("u1", false);
      expect(mocks.update.mock.calls[0]![0].data.institutionAggregates).toBe(Prisma.DbNull);
      // An unparseable document has no visible current positions.
      expect(mocks.update.mock.calls[0]![0].data.visibleCurrentRorIds).toEqual([]);
    });

    it("is refused without indexing (turning indexing off turns the listing off)", async () => {
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      await setPublishState("u1", true, false, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        publicIndexable: false,
        listUnderAffiliation: false,
        currentRorId: "04chrp450",
      });
    });

    it("is refused without a ROR-resolved current position (no set key to list under)", async () => {
      mocks.findUnique.mockResolvedValue(row(DOC));
      await setPublishState("u1", true, true, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        publicIndexable: true,
        listUnderAffiliation: false,
        currentRorId: null,
      });
    });

    it("is cleared on unpublish, like indexing", async () => {
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      await setPublishState("u1", false, true, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        published: false,
        publicIndexable: false,
        listUnderAffiliation: false,
      });
    });
  });

  describe("show me on my institution's page (pinned consent)", () => {
    const row = (
      document: unknown,
      consent: { showOnInstitutionPage: boolean; consentedRorIds: string[] } = {
        showOnInstitutionPage: false,
        consentedRorIds: [],
      },
    ) => ({ id: "abcd1234ef", document, publicSlug: "s", ...consent });
    const UPDATED = { published: true, publicSlug: "s", publicIndexable: true };

    beforeEach(() => {
      __resetPublicPageCache();
      mocks.update.mockResolvedValue(UPDATED);
    });

    it("stores the ticked ids when they are visible current affiliations, and answers with the picker", async () => {
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      const state = await setPublishState("u1", true, true, false, {
        show: true,
        rorIds: ["04chrp450"],
      });
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        publicIndexable: true,
        showOnInstitutionPage: true,
        consentedRorIds: ["04chrp450"],
      });
      expect(state).toMatchObject({
        showOnInstitutionPage: true,
        consentedRorIds: ["04chrp450"],
        currentAffiliations: [{ rorId: "04chrp450", name: "Nagoya University" }],
        visibleCurrentRorIds: ["04chrp450"],
        lapsedRorIds: [],
      });
    });

    it("rejects an id that is not a visible current affiliation of the STORED document, writing nothing", async () => {
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      await expect(
        setPublishState("u1", true, true, false, { show: true, rorIds: ["02kpeqv85"] }),
      ).rejects.toBeInstanceOf(InstitutionConsentError);
      expect(mocks.update).not.toHaveBeenCalled();
      // A document with no ROR-resolved current position offers nothing to consent to.
      mocks.findUnique.mockResolvedValue(row(DOC));
      await expect(
        setPublishState("u1", true, true, false, { show: true, rorIds: ["04chrp450"] }),
      ).rejects.toBeInstanceOf(InstitutionConsentError);
    });

    it("is cleared with indexing and on unpublish, exactly like the OAI listing", async () => {
      const consented = { showOnInstitutionPage: true, consentedRorIds: ["04chrp450"] };
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC, consented));
      await setPublishState("u1", true, false, false);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        publicIndexable: false,
        showOnInstitutionPage: false,
        consentedRorIds: [],
      });
      mocks.update.mockClear();
      await setPublishState("u1", false, true, false, { show: true, rorIds: ["04chrp450"] });
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        published: false,
        showOnInstitutionPage: false,
        consentedRorIds: [],
      });
    });

    it("keeps the stored choice untouched when the request does not mention it (a lapsed id survives to be re-asked)", async () => {
      const consented = { showOnInstitutionPage: true, consentedRorIds: ["02kpeqv85"] };
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC, consented));
      const state = await setPublishState("u1", true, true, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject(consented);
      expect(state.lapsedRorIds).toEqual(["02kpeqv85"]);
      expect(state.visibleCurrentRorIds).toEqual(["04chrp450"]);
    });

    it("keeps a stored lapsed id when it is re-posted beside a new current one (the union is purged)", async () => {
      setCachedInstitutionPage("04chrp450", { html: "<i>", indexable: true });
      setCachedInstitutionPage("02kpeqv85", { html: "<j>", indexable: true });
      mocks.findUnique.mockResolvedValue(
        row(AFFILIATED_DOC, { showOnInstitutionPage: true, consentedRorIds: ["02kpeqv85"] }),
      );
      const state = await setPublishState("u1", true, true, false, {
        show: true,
        rorIds: ["02kpeqv85", "04chrp450"],
      });
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        showOnInstitutionPage: true,
        consentedRorIds: ["02kpeqv85", "04chrp450"],
      });
      expect(state.lapsedRorIds).toEqual(["02kpeqv85"]);
      expect(getCachedInstitutionPage("04chrp450")).toBeNull();
      expect(getCachedInstitutionPage("02kpeqv85")).toBeNull();
    });

    it("consenting to a NEW id purges its cached page (the union, not only the ids stored before)", async () => {
      setCachedInstitutionPage("04chrp450", { html: "<i>", indexable: true });
      setCachedInstitutionPage("04d9jrx35", { html: "<k>", indexable: true });
      // Nothing stored yet: the previously-stored list is empty, so a purge of
      // only that list would leave the newly consented page stale for the TTL.
      mocks.findUnique.mockResolvedValue(row(AFFILIATED_DOC));
      await setPublishState("u1", true, true, false, { show: true, rorIds: ["04chrp450"] });
      expect(getCachedInstitutionPage("04chrp450")).toBeNull();
      expect(getCachedInstitutionPage("04d9jrx35")).not.toBeNull();
    });

    it("the second opt-in (reconciliation rows) is stored only beside a standing page consent, kept when omitted, and cleared with that consent", async () => {
      const consented = { showOnInstitutionPage: true, consentedRorIds: ["04chrp450"] };
      // Ticked beside a standing consent: stored.
      mocks.findUnique.mockResolvedValue({
        ...row(AFFILIATED_DOC, consented),
        shareReconciliationRows: false,
      });
      const on = await setPublishState("u1", true, true, false, undefined, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        showOnInstitutionPage: true,
        shareReconciliationRows: true,
      });
      expect(on.shareReconciliationRows).toBe(true);
      // Omitted: the stored value is kept.
      mocks.update.mockClear();
      mocks.findUnique.mockResolvedValue({
        ...row(AFFILIATED_DOC, consented),
        shareReconciliationRows: true,
      });
      const kept = await setPublishState("u1", true, true, false);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({ shareReconciliationRows: true });
      expect(kept.shareReconciliationRows).toBe(true);
      // Unticked explicitly: cleared.
      mocks.update.mockClear();
      await setPublishState("u1", true, true, false, undefined, false);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({ shareReconciliationRows: false });
      // Requested WITHOUT a page consent: refused (never stored alone).
      mocks.update.mockClear();
      mocks.findUnique.mockResolvedValue({
        ...row(AFFILIATED_DOC),
        shareReconciliationRows: false,
      });
      const alone = await setPublishState("u1", true, true, false, undefined, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        showOnInstitutionPage: false,
        shareReconciliationRows: false,
      });
      expect(alone.shareReconciliationRows).toBe(false);
    });

    it("withdrawing the page consent — explicitly, with indexing, or on unpublish — clears the second opt-in in the same write", async () => {
      const consented = { showOnInstitutionPage: true, consentedRorIds: ["04chrp450"] };
      const stored = { ...row(AFFILIATED_DOC, consented), shareReconciliationRows: true };
      mocks.findUnique.mockResolvedValue(stored);
      await setPublishState("u1", true, true, false, { show: false, rorIds: [] });
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        showOnInstitutionPage: false,
        shareReconciliationRows: false,
      });
      mocks.update.mockClear();
      await setPublishState("u1", true, false, false);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        publicIndexable: false,
        shareReconciliationRows: false,
      });
      mocks.update.mockClear();
      // Even when the request asks for it beside the unpublish.
      await setPublishState("u1", false, true, false, undefined, true);
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        published: false,
        showOnInstitutionPage: false,
        shareReconciliationRows: false,
      });
    });

    it("a withdrawal purges the cached institution pages of every id it was consented to", async () => {
      setCachedInstitutionPage("04chrp450", { html: "<i>", indexable: true });
      setCachedInstitutionPage("02kpeqv85", { html: "<j>", indexable: true });
      setCachedInstitutionPage("04d9jrx35", { html: "<k>", indexable: true });
      mocks.findUnique.mockResolvedValue(
        row(AFFILIATED_DOC, {
          showOnInstitutionPage: true,
          consentedRorIds: ["04chrp450", "02kpeqv85"],
        }),
      );
      await setPublishState("u1", true, true, false, { show: false, rorIds: [] });
      expect(mocks.update.mock.calls[0]![0].data).toMatchObject({
        showOnInstitutionPage: false,
        consentedRorIds: [],
      });
      expect(getCachedInstitutionPage("04chrp450")).toBeNull();
      expect(getCachedInstitutionPage("02kpeqv85")).toBeNull();
      // Pages of other institutions are untouched.
      expect(getCachedInstitutionPage("04d9jrx35")).not.toBeNull();
    });
  });
});

describe("getPublicCvForPage + listIndexablePublicSlugs", () => {
  it("returns the CV plus its indexing opt-in", async () => {
    mocks.findUnique.mockResolvedValue({
      published: true,
      publicIndexable: true,
      document: DOC,
    });
    const rec = await getPublicCvForPage("slug");
    expect(rec?.cv.owner.displayName).toBe("Basile Chrétien");
    expect(rec?.indexable).toBe(true);
  });
  it("returns null when unpublished", async () => {
    mocks.findUnique.mockResolvedValue({ published: false, document: DOC });
    expect(await getPublicCvForPage("slug")).toBeNull();
  });
  it("lists only opted-in published slugs", async () => {
    mocks.findMany.mockResolvedValue([
      { publicSlug: "a-1234" },
      { publicSlug: "b-5678" },
      { publicSlug: null },
    ]);
    expect(await listIndexablePublicSlugs()).toEqual(["a-1234", "b-5678"]);
  });
});

describe("getPublicCv", () => {
  it("returns the CV for a published slug", async () => {
    mocks.findUnique.mockResolvedValue({ published: true, document: DOC });
    expect((await getPublicCv("slug"))?.owner.displayName).toBe("Basile Chrétien");
  });
  it("returns null when unpublished or unknown", async () => {
    mocks.findUnique.mockResolvedValueOnce({ published: false, document: DOC });
    expect(await getPublicCv("slug")).toBeNull();
    mocks.findUnique.mockResolvedValueOnce(null);
    expect(await getPublicCv("nope")).toBeNull();
  });
  it("returns null for a corrupt stored document", async () => {
    mocks.findUnique.mockResolvedValue({ published: true, document: { bad: 1 } });
    expect(await getPublicCv("slug")).toBeNull();
  });
});

describe("OAI harvest helpers", () => {
  /** A harvestable row as the reader selects it (the SQL already filtered it). */
  const harvestable = (slug: string, extra: Record<string, unknown> = {}) => ({
    id: `id-${slug}`,
    published: true,
    publicIndexable: true,
    publicSlug: slug,
    publicChangedAt: new Date("2026-06-09T00:00:00Z"),
    document: DOC,
    listUnderAffiliation: false,
    currentRorId: null,
    ...extra,
  });

  it("listPublicCvRecords pages indexable CVs into records (skips corrupt rows) and reads one row past the page", async () => {
    mocks.findMany.mockResolvedValue([
      harvestable("ada"),
      harvestable("bad", { document: { bad: 1 } }),
      harvestable("cy"),
    ]);
    const { records, next } = await listPublicCvRecords({ limit: 2 });
    expect(records).toHaveLength(1); // the corrupt row is skipped
    expect(records[0]).toMatchObject({ slug: "ada" });
    expect(records[0]!.cv.owner.displayName).toBe("Basile Chrétien");
    // The page read two rows and a third follows: the next page starts after the
    // last row READ, corrupt or not, so a corrupt row is never read twice.
    expect(next).toEqual({ after: "id-bad" });
    const query = mocks.findMany.mock.calls[0]![0];
    expect(query.take).toBe(3);
    expect(query.orderBy).toEqual({ id: "asc" });
    expect(query.where.publicSlug).toEqual({ not: null });
    expect(query.where).not.toHaveProperty("id");
    expect(query).not.toHaveProperty("skip");
    // No count query any more: whether a page follows is read, not computed.
    expect(mocks.count).not.toHaveBeenCalled();
  });

  it("listPublicCvRecords says no page follows when it read no row past the page", async () => {
    mocks.findMany.mockResolvedValue([harvestable("ada"), harvestable("cy")]);
    expect((await listPublicCvRecords({ limit: 2 })).next).toBeNull();
  });

  it("no slug can stall a harvest: 101 CVs whose slugs share their first 250 characters still page forward", async () => {
    // The owner's display name may be 1,000 characters and cvSlug never truncates,
    // so anyone can mint many slugs with one long common start (review of #560).
    const shared = cvSlug("a".repeat(250));
    const rows = Array.from({ length: 101 }, (_, i) =>
      harvestable(`${shared}-${String(i).padStart(20, "0")}`, {
        id: `c${String(i).padStart(4, "0")}`,
      }),
    );
    const byId = (after?: string) => rows.filter((r) => after === undefined || r.id > after);
    mocks.findMany.mockImplementation(async (q: { where: { id?: { gt: string } }; take: number }) =>
      byId(q.where.id?.gt).slice(0, q.take),
    );
    const first = await listPublicCvRecords({ limit: 100 });
    // The endpoint accepts the token it issues ...
    const token = encodeResumptionToken({ ...first.next! });
    expect(parseResumptionToken(token)).toEqual(first.next);
    // ... and the next page moves on: the 101st CV, then the end.
    const second = await listPublicCvRecords({
      limit: 100,
      after: (first.next as { after: string }).after,
    });
    expect(second.records.map((r) => r.slug)).toEqual([rows[100]!.publicSlug]);
    expect(second.next).toBeNull();
  });

  it("resumes AFTER the last row id read, so a CV leaving the list between pages skips nobody", async () => {
    mocks.findMany.mockResolvedValue([harvestable("cy")]);
    await listPublicCvRecords({ limit: 100, after: "id-bad" });
    const query = mocks.findMany.mock.calls[0]![0];
    expect(query.where.id).toEqual({ gt: "id-bad" });
    expect(query.where.publicSlug).toEqual({ not: null });
    expect(query.orderBy).toEqual({ id: "asc" });
    expect(query).not.toHaveProperty("skip");
  });

  it("a harvest begun with an offset token keeps that token's slug order and offsets to its end", async () => {
    mocks.findMany.mockResolvedValue([harvestable("ada"), harvestable("bad"), harvestable("cy")]);
    const { next } = await listPublicCvRecords({ limit: 2, offset: 200 });
    const query = mocks.findMany.mock.calls[0]![0];
    expect(query.skip).toBe(200);
    expect(query.orderBy).toEqual({ publicSlug: "asc" });
    expect(next).toEqual({ offset: 202 });
  });

  it("stamps records with publicChangedAt and filters from/until on it, until inclusive to the second", async () => {
    const changed = new Date("2026-06-09T10:00:00.700Z");
    mocks.findMany.mockResolvedValue([harvestable("ada", { publicChangedAt: changed })]);
    const from = new Date("2026-06-01T00:00:00Z");
    const until = new Date("2026-06-09T10:00:00Z");
    const { records } = await listPublicCvRecords({ limit: 100, from, until });
    expect(records[0]!.datestamp).toEqual(changed);
    const where = mocks.findMany.mock.calls[0]![0].where;
    // The row's own write time is no longer the datestamp (the resync lock moves it).
    expect(where).not.toHaveProperty("updatedAt");
    // A row stamped 10:00:00.700 shows the datestamp 10:00:00Z, so until=10:00:00Z must select it.
    expect(where.publicChangedAt).toEqual({ gte: from, lt: new Date("2026-06-09T10:00:01Z") });
    mocks.findMany.mockClear();
    await listPublicCvRecords({ limit: 100, from });
    expect(mocks.findMany.mock.calls[0]![0].where.publicChangedAt).toEqual({ gte: from });
    mocks.findMany.mockClear();
    await listPublicCvRecords({ limit: 100, until });
    expect(mocks.findMany.mock.calls[0]![0].where.publicChangedAt).toEqual({
      lt: new Date("2026-06-09T10:00:01Z"),
    });
  });

  it("filters a `set` harvest to CVs that OPTED INTO the affiliation listing", async () => {
    mocks.findMany.mockResolvedValue([
      harvestable("ada", {
        document: AFFILIATED_DOC,
        listUnderAffiliation: true,
        currentRorId: "04chrp450",
      }),
    ]);
    const { records } = await listPublicCvRecords({ limit: 100, set: "04chrp450" });
    // The opt-in is the consent gate: a CV that merely HAS that affiliation but
    // never opted in must not be selected.
    expect(mocks.findMany.mock.calls[0]![0].where).toEqual({
      published: true,
      publicIndexable: true,
      publicSlug: { not: null },
      listUnderAffiliation: true,
      currentRorId: "04chrp450",
    });
    expect(records[0]!.setSpec).toBe("ror:04chrp450");
  });

  it("never filters on the opt-in without a set, and marks set membership per record", async () => {
    mocks.findMany.mockResolvedValue([
      harvestable("in", {
        document: AFFILIATED_DOC,
        listUnderAffiliation: true,
        currentRorId: "04chrp450",
      }),
      harvestable("out", {
        document: AFFILIATED_DOC,
        listUnderAffiliation: false,
        currentRorId: "04chrp450",
      }),
    ]);
    const { records } = await listPublicCvRecords({ limit: 100 });
    expect(mocks.findMany.mock.calls[0]![0].where).not.toHaveProperty("listUnderAffiliation");
    expect(mocks.findMany.mock.calls[0]![0].where).not.toHaveProperty("currentRorId");
    expect(records.map((r) => r.setSpec)).toEqual(["ror:04chrp450", undefined]);
  });

  it("getPublicCvRecord carries the set membership only for an opted-in CV, stamped with publicChangedAt", async () => {
    const base = harvestable("ada", { document: AFFILIATED_DOC, currentRorId: "04chrp450" });
    mocks.findUnique.mockResolvedValueOnce({ ...base, listUnderAffiliation: true });
    const record = await getPublicCvRecord("ada");
    expect(record?.setSpec).toBe("ror:04chrp450");
    expect(record?.datestamp).toEqual(base.publicChangedAt);
    mocks.findUnique.mockResolvedValueOnce({ ...base, listUnderAffiliation: false });
    expect((await getPublicCvRecord("ada"))?.setSpec).toBeUndefined();
  });

  it("getPublicCvRecord is null for an unknown slug or an unparseable document", async () => {
    mocks.findUnique.mockResolvedValueOnce(null);
    expect(await getPublicCvRecord("nobody")).toBeNull();
    mocks.findUnique.mockResolvedValueOnce(harvestable("ada", { document: { bad: 1 } }));
    expect(await getPublicCvRecord("ada")).toBeNull();
  });

  it("listAffiliationSets: one set per ROR id with at least MIN_SET_MEMBERS opted-in CVs, named by the TRUSTED record", async () => {
    setMembers({ "04chrp450": 7, "00000000x": 5, "02kpeqv85": 4, "03yrm5c26": 1 });
    mocks.institutionFindMany.mockResolvedValue([
      { rorId: "04chrp450", name: "Nagoya University" },
    ]);
    const sets = await listAffiliationSets();
    // One grouped count over a small column, under the consent gate — never the
    // documents, never the owner-controlled name text.
    const q = mocks.groupBy.mock.calls[0]![0];
    expect(q.by).toEqual(["currentRorId"]);
    expect(q).not.toHaveProperty("select");
    expect(q.where).toMatchObject({
      published: true,
      publicIndexable: true,
      listUnderAffiliation: true,
      currentRorId: { not: null },
    });
    // Names come from the Institution table (ROR's record), in one query, and
    // only for the open sets: 4 and 1 members are below the floor (2026-09-08
    // panel, defect 2: a small set names its members).
    expect(mocks.institutionFindMany).toHaveBeenCalledWith({
      where: { rorId: { in: ["00000000x", "04chrp450"] } },
      select: { rorId: true, name: true },
    });
    expect(sets).toEqual([
      { spec: "ror:00000000x", rorId: "00000000x", name: "ROR 00000000x" }, // no record → id-only
      { spec: "ror:04chrp450", rorId: "04chrp450", name: "Nagoya University" },
    ]);
  });

  it("a set below the floor lists no live record, and no header names it", async () => {
    setMembers({ "04chrp450": 4 });
    const listed = harvestable("ada", {
      document: AFFILIATED_DOC,
      listUnderAffiliation: true,
      currentRorId: "04chrp450",
    });
    // Asked for by name: nothing, and the CVs are never even read.
    expect(await listPublicCvRecords({ limit: 100, set: "04chrp450" })).toEqual({
      records: [],
      next: null,
    });
    expect(mocks.findMany).not.toHaveBeenCalled();
    // In a plain list, the record is served without its set.
    mocks.findMany.mockResolvedValue([listed]);
    const { records } = await listPublicCvRecords({ limit: 100 });
    expect(records[0]!.setSpec).toBeUndefined();
    expect(mocks.groupBy.mock.calls.at(-1)![0].where.currentRorId).toEqual({ in: ["04chrp450"] });
    // And one by one.
    mocks.findUnique.mockResolvedValueOnce(listed);
    expect((await getPublicCvRecord("ada"))?.setSpec).toBeUndefined();
    // At the floor, the set is published again.
    setMembers({ "04chrp450": 5 });
    mocks.findUnique.mockResolvedValueOnce(listed);
    expect((await getPublicCvRecord("ada"))?.setSpec).toBe("ror:04chrp450");
  });

  it("getPublicCvRecord requires published + indexable", async () => {
    mocks.findUnique.mockResolvedValueOnce({
      published: true,
      publicIndexable: false,
      document: DOC,
    });
    expect(await getPublicCvRecord("ada")).toBeNull();
    mocks.findUnique.mockResolvedValueOnce({
      published: true,
      publicIndexable: true,
      publicSlug: "ada",
      publicChangedAt: new Date("2026-06-09T00:00:00Z"),
      listUnderAffiliation: false,
      currentRorId: null,
      document: DOC,
    });
    expect((await getPublicCvRecord("ada"))?.slug).toBe("ada");
  });
});

describe("the OAI datestamp (publicChangedAt) moves only when what is harvested changes", () => {
  /** A published, indexable row that opted into its affiliation set. */
  const SERVED_ROW = {
    ...BARE_ROW,
    published: true,
    publicIndexable: true,
    publicSlug: "basile-chretien-abcd",
    listUnderAffiliation: true,
    currentRorId: "04chrp450",
    shareReconciliationRows: false,
    document: AFFILIATED_DOC,
  };
  const servedFingerprint = (doc: CanonicalCv) =>
    oaiFingerprint(harvestRecord(SERVED_ROW, doc, new Date(0)));

  it("a save that changes nothing harvested keeps the datestamp; one that hides a work moves it", async () => {
    mocks.findUnique.mockResolvedValue({
      ...SERVED_ROW,
      oaiFingerprint: servedFingerprint(AFFILIATED_DOC),
    });
    // A display choice the records never show (the template).
    await saveCvForUser("u1", updateDisplay(AFFILIATED_DOC, { template: "sidebar" }));
    const quiet = mocks.update.mock.calls[0]![0].data;
    expect(quiet.oaiFingerprint).toBe(servedFingerprint(AFFILIATED_DOC));
    expect(quiet).not.toHaveProperty("publicChangedAt");

    mocks.update.mockClear();
    const pubs = AFFILIATED_DOC.sections.find((s) => s.type === "publications")!;
    const listed = pubs.items.find((i) => i.included)!;
    await saveCvForUser("u1", setItemIncluded(AFFILIATED_DOC, pubs.id, listed.id, false));
    const moved = mocks.update.mock.calls[0]![0].data;
    expect(moved.publicChangedAt).toBeInstanceOf(Date);
    expect(moved.oaiFingerprint).not.toBe(servedFingerprint(AFFILIATED_DOC));
  });

  it("withdrawing the page is a change: the endpoint stops serving it", async () => {
    mocks.findUnique.mockResolvedValue({
      ...SERVED_ROW,
      oaiFingerprint: servedFingerprint(AFFILIATED_DOC),
    });
    mocks.update.mockResolvedValue({ published: false, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", false);
    const data = mocks.update.mock.calls[0]![0].data;
    expect(data.oaiFingerprint).toBe(NOT_SERVED_FINGERPRINT);
    expect(data.publicChangedAt).toBeInstanceOf(Date);
  });

  it("leaving the affiliation set is a change; re-posting the same choices is not", async () => {
    const stored = servedFingerprint(AFFILIATED_DOC);
    mocks.findUnique.mockResolvedValue({ ...SERVED_ROW, oaiFingerprint: stored });
    mocks.update.mockResolvedValue({ published: true, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", true, true, true);
    expect(mocks.update.mock.calls[0]![0].data).not.toHaveProperty("publicChangedAt");
    mocks.update.mockClear();
    await setPublishState("u1", true, true, false);
    expect(mocks.update.mock.calls[0]![0].data.publicChangedAt).toBeInstanceOf(Date);
  });

  it("a sync reads the publish flags again just before writing (the owner may have withdrawn meanwhile)", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    // Published when the sync starts; withdrawn by the time it writes.
    mocks.findUnique
      .mockResolvedValueOnce({ ...SERVED_ROW, oaiFingerprint: "stale" })
      .mockResolvedValueOnce({
        published: false,
        publicIndexable: false,
        publicSlug: "basile-chretien-abcd",
        listUnderAffiliation: false,
        oaiFingerprint: "stale",
      });
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.findUnique.mock.calls[1]![0]).toEqual({
      where: { userId: "u1" },
      select: {
        published: true,
        publicIndexable: true,
        publicSlug: true,
        listUnderAffiliation: true,
        currentRorId: true,
        oaiFingerprint: true,
        oaiExposure: true,
        id: true,
        document: true,
        updatedAt: true,
        lastSyncedAt: true,
      },
    });
    const { data } = mocks.updateMany.mock.calls[0]![0];
    expect(data.oaiFingerprint).toBe(NOT_SERVED_FINGERPRINT);
    expect(data.publicChangedAt).toBeInstanceOf(Date);
  });

  it("a first sync creates a row that serves nothing", async () => {
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.upsert.mock.calls[0]![0].create.oaiFingerprint).toBe(NOT_SERVED_FINGERPRINT);
  });
});

describe("syncCvForUser — edits saved while it runs", () => {
  const WORK_ID = DOC.sections[0]!.items[0]!.id;
  const hidden = setItemIncluded(DOC, DOC.sections[0]!.id, WORK_ID, false);
  const at = (second: number) => new Date(Date.UTC(2026, 11, 27, 0, 0, second));
  const included = (doc: unknown) =>
    (doc as CanonicalCv).sections[0]!.items.find((it) => it.id === WORK_ID)!.included;

  /** One stored row, written the way PostgreSQL would: only if its version still matches. */
  let row: { id: string; document: CanonicalCv; updatedAt: Date; lastSyncedAt?: Date } | null;
  /** The owner saves `hidden` while the sources are being asked. */
  let duringFetch: () => void;

  beforeEach(() => {
    row = { id: "cv_1", document: DOC, updatedAt: at(0) };
    duringFetch = () => {
      row = { id: "cv_1", document: hidden, updatedAt: at(1) };
    };
    mocks.findUnique.mockImplementation(async () => row);
    mocks.updateMany.mockImplementation(async ({ where, data }) => {
      if (row?.updatedAt.getTime() !== where.updatedAt.getTime()) return { count: 0 };
      row = { ...row!, document: data.document, updatedAt: at(30) };
      return { count: 1 };
    });
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockImplementation(async () => {
      duringFetch();
      return works;
    });
  });
  const sync = () => syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });

  it("keeps an edit saved while the sources were being asked", async () => {
    const { cv } = await sync();
    expect(included(row!.document)).toBe(false);
    expect(included(cv)).toBe(false);
  });

  it("keeps an edit saved between its last read and its write", async () => {
    const save = duringFetch;
    duringFetch = () => {};
    mocks.readSetFloor.mockImplementationOnce(async () => {
      save();
      return OPEN_FLOOR;
    });
    const { cv } = await sync();
    expect(mocks.updateMany).toHaveBeenCalledTimes(2);
    expect(included(row!.document)).toBe(false);
    expect(included(cv)).toBe(false);
    // What the refused write would have changed elsewhere was left alone.
    expect(mocks.applyOaiDeletions).toHaveBeenCalledTimes(1);
    expect(mocks.applySetCrossings).toHaveBeenCalledTimes(1);
  });

  it("keeps what is stored when another first sync created the CV meanwhile", async () => {
    const save = duringFetch;
    row = null;
    duringFetch = save;
    await sync();
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(included(row!.document)).toBe(false);
  });

  describe("when an entry with the DOI of a work it finds is gone", () => {
    const [first, ...others] = DOC.sections;
    const work = first!.items.find((it) => it.id === WORK_ID)!;
    const holding = (items: CanonicalCv["sections"][number]["items"]): CanonicalCv => ({
      ...DOC,
      sections: [{ ...first!, items }, ...others],
    });
    const found = () => row!.document.sections[0]!.items.map((it) => it.id).includes(WORK_ID);

    beforeEach(() => {
      const old = { ...work, id: "OLD", sourceId: "OLD", csl: { ...work.csl!, DOI: "10.1/x" } };
      mocks.fetchWorks.mockImplementation(async () => {
        duringFetch();
        return works.map((w) => ({ ...w, doi: "https://doi.org/10.1/x" }));
      });
      row = { id: "cv_1", document: holding([old]), updatedAt: at(0), lastSyncedAt: at(0) };
    });

    it("leaves the work out when the owner removed the entry", async () => {
      duringFetch = () => {
        row = { ...row!, document: holding([]), updatedAt: at(1) };
      };
      await sync();
      expect(found()).toBe(false);
    });

    it("keeps the work when another sync dropped the entry", async () => {
      duringFetch = () => {
        row = { ...row!, document: holding([]), updatedAt: at(1), lastSyncedAt: at(1) };
      };
      await sync();
      expect(found()).toBe(true);
    });

    it("keeps the owner's decision on the work when another sync dropped the entry", async () => {
      const [old] = row!.document.sections[0]!.items;
      row!.document = holding([{ ...old!, included: false, notMine: true }]);
      duringFetch = () => {
        row = { ...row!, document: holding([]), updatedAt: at(1), lastSyncedAt: at(1) };
      };
      await sync();
      const stored = row!.document.sections[0]!.items.find((it) => it.id === WORK_ID);
      expect(stored).toMatchObject({ included: false, notMine: true });
    });
  });

  it("writes nothing and fails when the row never stops changing", async () => {
    mocks.updateMany.mockResolvedValue({ count: 0 });
    await expect(sync()).rejects.toThrow(/kept changing/);
    expect(mocks.applyOaiDeletions).not.toHaveBeenCalled();
    expect(mocks.recordWorkFunders).not.toHaveBeenCalled();
  });
});

describe("what a write stops serving becomes a deleted OAI record", () => {
  const SERVED_ROW = {
    ...BARE_ROW,
    published: true,
    publicIndexable: true,
    publicSlug: "basile-chretien-abcd",
    listUnderAffiliation: true,
    currentRorId: "04chrp450",
    shareReconciliationRows: false,
    document: AFFILIATED_DOC,
  };
  const exposure = (doc: CanonicalCv) =>
    harvestExposure(harvestRecord(SERVED_ROW, doc, new Date(0)));

  it("unpublishing hands every served identifier over, in the repository and its set, after the write", async () => {
    mocks.findUnique.mockResolvedValue({ ...SERVED_ROW, oaiExposure: exposure(AFFILIATED_DOC) });
    mocks.update.mockResolvedValue({ published: false, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", false);
    const [change, at] = mocks.applyOaiDeletions.mock.calls[0]!;
    const ids = exposure(AFFILIATED_DOC).ids;
    expect(change.deletions).toHaveLength(2 * ids.length);
    expect(change.served).toEqual({ ids: [], set: null });
    expect(at).toBeInstanceOf(Date);
    // After the CV write: until then the records were still served.
    expect(mocks.update.mock.invocationCallOrder[0]!).toBeLessThan(
      mocks.applyOaiDeletions.mock.invocationCallOrder[0]!,
    );
    // The stored exposure is now nothing.
    expect(mocks.update.mock.calls[0]![0].data.oaiExposure).toEqual({ ids: [], set: null });
  });

  it("leaving the institution listing deletes the records from that set only", async () => {
    mocks.findUnique.mockResolvedValue({ ...SERVED_ROW, oaiExposure: exposure(AFFILIATED_DOC) });
    mocks.update.mockResolvedValue({ published: true, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", true, true, false);
    const [change] = mocks.applyOaiDeletions.mock.calls[0]!;
    expect(change.deletions.length).toBeGreaterThan(0);
    expect(change.deletions.every((d: { setSpec: string }) => d.setSpec === "ror:04chrp450")).toBe(
      true,
    );
    expect(change.served.set).toBeNull();
  });

  it("a save that hides a work deletes that work's record; one that changes nothing deletes nothing", async () => {
    mocks.findUnique.mockResolvedValue({ ...SERVED_ROW, oaiExposure: exposure(AFFILIATED_DOC) });
    await saveCvForUser("u1", AFFILIATED_DOC);
    expect(mocks.applyOaiDeletions.mock.calls[0]![0].deletions).toEqual([]);
    mocks.applyOaiDeletions.mockClear();
    const pubs = AFFILIATED_DOC.sections.find((s) => s.type === "publications")!;
    const listed = pubs.items.find((i) => i.included)!;
    await saveCvForUser("u1", setItemIncluded(AFFILIATED_DOC, pubs.id, listed.id, false));
    const gone = mocks.applyOaiDeletions.mock.calls[0]![0].deletions as Array<{
      identifier: string;
      setSpec: string;
    }>;
    expect(gone.map((d) => d.setSpec).sort()).toEqual(["", "ror:04chrp450"]);
    expect(new Set(gone.map((d) => d.identifier)).size).toBe(1);
    expect(gone[0]!.identifier.startsWith("oai:sigmacv.org:basile-chretien-abcd/w/")).toBe(true);
  });

  it("a row written before the exposure column diffs against its previous document", async () => {
    mocks.findUnique.mockResolvedValue({ ...SERVED_ROW, oaiExposure: null });
    mocks.update.mockResolvedValue({ published: false, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", false);
    expect(mocks.applyOaiDeletions.mock.calls[0]![0].deletions).toHaveLength(
      2 * exposure(AFFILIATED_DOC).ids.length,
    );
  });

  it("a sync diffs against the exposure it re-reads just before writing", async () => {
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    mocks.findUnique
      .mockResolvedValueOnce({ ...SERVED_ROW, oaiExposure: null })
      .mockResolvedValueOnce({
        published: false,
        publicIndexable: false,
        publicSlug: "basile-chretien-abcd",
        listUnderAffiliation: false,
        currentRorId: "04chrp450",
        oaiFingerprint: "x",
        oaiExposure: { ids: ["oai:sigmacv.org:basile-chretien-abcd"], set: null },
      });
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.applyOaiDeletions.mock.calls[0]![0].deletions).toEqual([
      { identifier: "oai:sigmacv.org:basile-chretien-abcd", setSpec: "" },
    ]);
    // A first sync (no row before) has nothing to delete.
    mocks.findUnique.mockReset();
    mocks.findUnique.mockResolvedValue(null);
    mocks.applyOaiDeletions.mockClear();
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    expect(mocks.applyOaiDeletions.mock.calls[0]![0].deletions).toEqual([]);
  });
});

describe("each write places its CV against the set floor (review of #563)", () => {
  const LISTED_ROW = {
    ...BARE_ROW,
    published: true,
    publicIndexable: true,
    publicSlug: "basile-chretien-abcd",
    listUnderAffiliation: false,
    currentRorId: "04chrp450",
    shareReconciliationRows: false,
    document: AFFILIATED_DOC,
  };

  it("joining a set below the floor moves no datestamp and exposes no set: nobody is served it", async () => {
    // Stored while not listed; the set has two other members, so it stays closed.
    const stored = harvestWrite(
      LISTED_ROW,
      AFFILIATED_DOC,
      {},
      () => null,
      new Date(0),
      false,
    ).columns;
    mocks.findUnique.mockResolvedValue({ ...LISTED_ROW, ...stored });
    mocks.readSetFloor.mockResolvedValue({
      openBefore: false,
      openAfter: false,
      opens: null,
      closes: null,
      servedBeforeIn: null,
    });
    mocks.update.mockResolvedValue({ published: true, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", true, true, true);
    // The floor was asked with the row as it stood and as it will stand.
    expect(mocks.readSetFloor).toHaveBeenCalledWith(
      "abcd1234ef",
      expect.objectContaining({ listUnderAffiliation: false }),
      expect.objectContaining({ listUnderAffiliation: true, currentRorId: "04chrp450" }),
    );
    const data = mocks.update.mock.calls[0]![0].data;
    expect(data.listUnderAffiliation).toBe(true);
    expect(data).not.toHaveProperty("publicChangedAt");
    expect(data.oaiExposure.set).toBeNull();
    // Whatever the floor says, the crossing step runs after the write.
    expect(mocks.applySetCrossings).toHaveBeenCalledWith(
      {
        openBefore: false,
        openAfter: false,
        opens: null,
        closes: null,
        servedBeforeIn: null,
      },
      "abcd1234ef",
      expect.any(Date),
    );
  });

  it("joining an open set is a change, and the exposure names the set", async () => {
    const stored = harvestWrite(
      LISTED_ROW,
      AFFILIATED_DOC,
      {},
      () => null,
      new Date(0),
      false,
    ).columns;
    mocks.findUnique.mockResolvedValue({ ...LISTED_ROW, ...stored });
    mocks.readSetFloor.mockResolvedValue({
      openBefore: false,
      openAfter: true,
      opens: "04chrp450",
      closes: null,
      servedBeforeIn: null,
    });
    mocks.update.mockResolvedValue({ published: true, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", true, true, true);
    const data = mocks.update.mock.calls[0]![0].data;
    expect(data.publicChangedAt).toBeInstanceOf(Date);
    expect(data.oaiExposure.set).toBe("ror:04chrp450");
    expect(mocks.applySetCrossings.mock.calls[0]![0].opens).toBe("04chrp450");
  });

  it("leaving a set the live floor says served the CV deletes it from the set, whatever the stored exposure says", async () => {
    // Stored while the set looked closed (two joins at the same moment); live, it is open.
    const stale = harvestWrite(
      { ...LISTED_ROW, listUnderAffiliation: true },
      AFFILIATED_DOC,
      {},
      () => null,
      new Date(0),
      false,
    ).columns;
    mocks.findUnique.mockResolvedValue({ ...LISTED_ROW, listUnderAffiliation: true, ...stale });
    mocks.readSetFloor.mockResolvedValue({
      openBefore: true,
      openAfter: false,
      opens: null,
      closes: null,
      servedBeforeIn: "ror:04chrp450",
    });
    mocks.update.mockResolvedValue({ published: true, publicSlug: "basile-chretien-abcd" });
    await setPublishState("u1", true, true, false);
    const gone = mocks.applyOaiDeletions.mock.calls[0]![0].deletions as Array<{ setSpec: string }>;
    expect(gone.length).toBe(stale.oaiExposure.ids.length);
    expect(gone.every((d) => d.setSpec === "ror:04chrp450")).toBe(true);
  });

  it("a save and a sync ask the floor too, and cross it after their write", async () => {
    mocks.findUnique.mockResolvedValue({ ...LISTED_ROW, listUnderAffiliation: true });
    await saveCvForUser("u1", AFFILIATED_DOC);
    expect(mocks.readSetFloor.mock.calls[0]![0]).toBe("abcd1234ef");
    expect(mocks.update.mock.invocationCallOrder[0]!).toBeLessThan(
      mocks.applySetCrossings.mock.invocationCallOrder[0]!,
    );
    mocks.readSetFloor.mockClear();
    mocks.applySetCrossings.mockClear();
    mocks.findUnique.mockReset();
    mocks.findUnique.mockResolvedValue(null);
    mocks.resolveAuthor.mockResolvedValue(RESOLVED);
    mocks.fetchWorks.mockResolvedValue(works);
    await syncCvForUser({ userId: "u1", orcid: RESOLVED.orcid });
    // A first sync: no row yet, so no id to leave out and no set before.
    expect(mocks.readSetFloor.mock.calls[0]![0]).toBeNull();
    expect(mocks.readSetFloor.mock.calls[0]![1]).toBeNull();
    expect(mocks.applySetCrossings).toHaveBeenCalledTimes(1);
  });
});
