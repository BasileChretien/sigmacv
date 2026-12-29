import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchEuropePmcByDois: vi.fn(),
  fetchEuropePmcDataLinks: vi.fn(),
  resolveInstitution: vi.fn(),
  fetchIciteByPmids: vi.fn(),
  fetchReplicationsForDois: vi.fn(),
}));
vi.mock("@/lib/europepmc/client", () => ({
  fetchEuropePmcByDois: mocks.fetchEuropePmcByDois,
  fetchEuropePmcDataLinks: mocks.fetchEuropePmcDataLinks,
}));
vi.mock("@/lib/ror/client", () => ({
  resolveInstitution: mocks.resolveInstitution,
}));
vi.mock("@/lib/icite/client", () => ({
  ICITE_BATCH_SIZE: 200,
  fetchIciteByPmids: mocks.fetchIciteByPmids,
}));
vi.mock("@/lib/forrt/client", () => ({
  fetchReplicationsForDois: mocks.fetchReplicationsForDois,
}));
vi.mock("@/lib/log", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import { logger } from "@/lib/log";
import {
  DATA_LINKS_BREAKER_THRESHOLD,
  DATA_LINKS_MAX_CHECK,
  ENRICH_PASS_BUDGET_MS,
  canonicalizeInstitutions,
  enrichCvWithAbstracts,
  enrichCvWithCreditRoles,
  enrichCvWithCrossref,
  createEuropePmcLookup,
  enrichCvWithDataLinks,
  enrichCvWithForrtReplications,
  enrichCvWithIcite,
  crossrefTargetDois,
  enrichCvWithRetractions,
  mergeCslGaps,
  withRorProvenance,
  type InstitutionBundle,
} from "@/lib/canonical/enrich";
import { DisplayChoicesSchema } from "@/lib/canonical/schema";
import type { CanonicalCv, CvItem, DataLink } from "@/lib/canonical/schema";
import type { CrossrefWork } from "@/lib/crossref/record";
import type { CslItem } from "@/types/csl";
import type { ResolvedAffiliation } from "@/lib/openalex/resolveAuthor";
import type { OrcidPosition } from "@/lib/orcid/client";

beforeEach(() => {
  europepmc();

  mocks.fetchEuropePmcDataLinks.mockReset();
  mocks.resolveInstitution.mockReset();
  mocks.fetchIciteByPmids.mockReset();
  mocks.fetchReplicationsForDois.mockReset();
  vi.mocked(logger.info).mockReset();
  vi.mocked(logger.warn).mockReset();
});

/**
 * A Crossref lookup over fixed records: one it has no entry for is a DOI Crossref
 * answered "none" for, and one listed in `unanswered` a DOI it did not answer for.
 */
function crossref(records: Record<string, CrossrefWork> = {}, unanswered: string[] = []) {
  const load = vi.fn(
    async (dois: readonly string[]) =>
      new Map(
        dois.filter((d) => !unanswered.includes(d)).map((d) => [d, records[d] ?? null] as const),
      ),
  );
  return { load, asked: () => load.mock.calls.flatMap((c) => [...c[0]]) };
}

/** What the Europe PMC search answers per DOI (nothing by default), and the DOIs it fails on. */
function europepmc(
  answer: (doi: string) => object | null = () => null,
  unanswered: readonly string[] = [],
) {
  mocks.fetchEuropePmcByDois.mockReset();
  mocks.fetchEuropePmcByDois.mockImplementation(async (dois: readonly string[]) => ({
    records: new Map(dois.flatMap((d) => (answer(d) ? [[d, answer(d)] as const] : []))),
    unanswered: new Set(unanswered),
  }));
}
const europepmcAsked = (): string[] =>
  mocks.fetchEuropePmcByDois.mock.calls.flatMap((c) => c[0] as string[]);

/** A Crossref record naming one Zenodo deposit as the work's supplement. */
const ZENODO_SUPPLEMENT: CrossrefWork = {
  relation: { "is-supplemented-by": [{ "id-type": "doi", id: "10.5281/zenodo.5" }] },
};

// ─── test fixtures ───────────────────────────────────────────────────────────

function csl(over: Partial<CslItem> = {}): CslItem {
  return { id: "W1", type: "article-journal", title: "A title", ...over };
}
function pub(id: string, c?: CslItem): CvItem {
  return {
    id,
    source: "openalex",
    sourceId: id,
    csl: c,
    included: true,
    notMine: false,
    order: 0,
    authoredBySelf: false,
    selfNameVariants: [],
    meta: {},
  };
}
function makeCv(items: CvItem[]): CanonicalCv {
  return {
    schemaVersion: 2,
    id: "x",
    owner: {
      orcid: "0000-0002-7483-2489",
      openAlexAuthorIds: [],
      displayName: "X",
      links: [],
      countsByYear: [],
    },
    display: DisplayChoicesSchema.parse({}),
    sections: [
      {
        id: "publications",
        type: "publications",
        title: "Publications",
        visible: true,
        order: 0,
        items,
      },
    ],
    presets: [],
    provenance: { generatedAt: "t0", lastSyncedAt: "t0", sources: ["openalex"] },
  };
}

const emptyBundle: InstitutionBundle = {
  employments: [],
  education: [],
  distinctions: [],
  service: [],
  invitedPositions: [],
  affiliations: [],
};

// ─── mergeCslGaps (pure) ──────────────────────────────────────────────────────

describe("mergeCslGaps", () => {
  it("fills only fields the base lacks", () => {
    const base = csl({ "container-title": "Existing Journal" });
    const merged = mergeCslGaps(base, {
      "container-title": "Crossref Journal", // base has it → NOT overwritten
      volume: "10",
      page: "1-9",
    });
    expect(merged["container-title"]).toBe("Existing Journal");
    expect(merged.volume).toBe("10");
    expect(merged.page).toBe("1-9");
  });

  it("treats empty strings as gaps and fills ISSN/publisher", () => {
    const merged = mergeCslGaps(csl({ "container-title": "   " }), {
      "container-title": "Filled",
      ISSN: ["1234-5678"],
      publisher: "Elsevier",
      issue: "2",
    });
    expect(merged["container-title"]).toBe("Filled");
    expect(merged.ISSN).toEqual(["1234-5678"]);
    expect(merged.publisher).toBe("Elsevier");
    expect(merged.issue).toBe("2");
  });

  it("does not mutate the base item", () => {
    const base = csl();
    const merged = mergeCslGaps(base, { "container-title": "J" });
    expect(base["container-title"]).toBeUndefined();
    expect(merged).not.toBe(base);
  });
});

// ─── enrichCvWithCrossref ─────────────────────────────────────────────────────

describe("enrichCvWithCrossref", () => {
  it("fills journal gaps from Crossref and flags provenance", async () => {
    const cr = crossref({
      "10.1234/needs": { "container-title": ["Filled Journal"], volume: "7" },
    });
    const cv = makeCv([
      pub("W1", csl({ DOI: "10.1234/needs" })), // gap → enriched
      pub("W2", csl({ DOI: "10.1234/has", "container-title": "Already" })), // no gap
      pub("W3", csl({})), // no DOI
      pub("W4"), // no csl (e.g. a non-citation item)
    ]);

    const out = await enrichCvWithCrossref(cv, cr);
    const items = out.sections[0]!.items;
    expect(items[0]!.csl?.["container-title"]).toBe("Filled Journal");
    expect(items[0]!.csl?.volume).toBe("7");
    expect(items[0]!.meta.enriched).toBe(true); // marked for source display
    expect(items[1]!.meta.enriched).toBeUndefined(); // untouched item not marked
    expect(items[1]!.csl?.["container-title"]).toBe("Already");
    expect(out.provenance.sources).toContain("crossref");
    // Only the one gap-having work was looked up.
    expect(cr.asked()).toEqual(["10.1234/needs"]);
  });

  it("returns the same CV (no provenance change) when nothing needs enrichment", async () => {
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x", "container-title": "J" }))]);
    const cr = crossref();
    const out = await enrichCvWithCrossref(cv, cr);
    expect(out).toBe(cv);
    expect(cr.load).not.toHaveBeenCalled();
  });

  it("returns the same CV when Crossref yields nothing for the gaps", async () => {
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" }))]);
    const out = await enrichCvWithCrossref(cv, crossref());
    expect(out).toBe(cv);
    expect(out.provenance.sources).not.toContain("crossref");
  });

  it("keeps what Crossref filled in before when it does not answer this time", async () => {
    const doi = "10.1234/needs";
    const filled = csl({
      DOI: doi.toUpperCase(),
      "container-title": "Filled Journal",
      volume: "7",
    });
    const before = pub("W1", filled);
    const previous = makeCv([{ ...before, meta: { ...before.meta, enriched: true } }]);
    // OpenAlex gave the work a new id: its DOI still names it.
    const cv = makeCv([pub("W9", csl({ DOI: doi }))]);

    const silent = await enrichCvWithCrossref(cv, crossref({}, [doi]), previous);
    expect(silent.sections[0]!.items[0]!.csl).toMatchObject({
      "container-title": "Filled Journal",
      volume: "7",
    });
    expect(silent.sections[0]!.items[0]!.meta.enriched).toBe(true);
    expect(silent.provenance.sources).toContain("crossref");
    // An answer counts, even an empty one; so does a journal that never came from Crossref.
    expect(await enrichCvWithCrossref(cv, crossref(), previous)).toBe(cv);
    const notFromCrossref = makeCv([before]);
    const none = crossref({}, [doi]);
    expect(await enrichCvWithCrossref(cv, none, notFromCrossref)).toBe(cv);
  });

  it("keeps a publisher and volume Crossref filled in for a work without a journal", async () => {
    const doi = "10.1234/book";
    const before = pub("W1", csl({ DOI: doi, publisher: "A Press", volume: "3" }));
    const previous = makeCv([{ ...before, meta: { ...before.meta, enriched: true } }]);
    const cv = makeCv([pub("W1", csl({ DOI: doi }))]);
    const silent = await enrichCvWithCrossref(cv, crossref({}, [doi]), previous);
    expect(silent.sections[0]!.items[0]!.csl).toMatchObject({ publisher: "A Press", volume: "3" });
  });

  it("caps the number of Crossref lookups per call", async () => {
    // 60 gap-having works, but only the first 50 should be looked up.
    const items = Array.from({ length: 60 }, (_, n) =>
      pub(`W${n}`, csl({ id: `W${n}`, DOI: `10.1000/gap${n}` })),
    );
    const cr = crossref();
    await enrichCvWithCrossref(makeCv(items), cr);
    expect(cr.asked()).toHaveLength(50);
  });
});

// ─── enrichCvWithAbstracts (Crossref abstract gap-fill) ───────────────────────

describe("enrichCvWithAbstracts", () => {
  it("fills missing abstracts for DOI works, skipping has-abstract / hidden / no-DOI", async () => {
    const cr = crossref({ "10.1234/needs": { abstract: "<jats:p>A fetched abstract.</jats:p>" } });
    const items: CvItem[] = [
      pub("W1", csl({ DOI: "10.1234/needs" })), // no abstract → filled
      pub("W2", csl({ DOI: "10.1234/has", abstract: "Already here." })), // has abstract → skipped
      { ...pub("W3", csl({ DOI: "10.1234/hidden" })), included: false }, // hidden → skipped
      pub("W4", csl({})), // no DOI → skipped
    ];
    const out = await enrichCvWithAbstracts(makeCv(items), cr);
    const abs = (id: string) => out.sections[0]!.items.find((i) => i.id === id)!.csl?.abstract;
    expect(abs("W1")).toBe("A fetched abstract.");
    expect(abs("W2")).toBe("Already here.");
    expect(abs("W3")).toBeUndefined();
    // Only the one needing work was fetched (hidden / has-abstract / no-DOI skipped).
    expect(cr.asked()).toEqual(["10.1234/needs"]);
    expect(out.provenance.sources).toContain("crossref");
  });

  it("returns the original CV when nothing needs an abstract", async () => {
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x", abstract: "Here." }))]);
    const cr = crossref();
    const out = await enrichCvWithAbstracts(cv, cr);
    expect(out).toBe(cv);
    expect(cr.load).not.toHaveBeenCalled();
  });

  it("returns the original CV when Crossref yields no abstracts", async () => {
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" }))]);
    const out = await enrichCvWithAbstracts(cv, crossref({ "10.1234/x": { volume: "3" } }));
    expect(out).toBe(cv);
  });
});

// ─── enrichCvWithIcite (NIH iCite RCR) ────────────────────────────────────────

describe("enrichCvWithIcite", () => {
  const withPmid = (id: string, pmid?: string, rcr?: number): CvItem => ({
    ...pub(id),
    meta: { ...(pmid ? { pmid } : {}), ...(rcr !== undefined ? { rcr } : {}) },
  });

  const NOW = "2026-09-07T00:00:00.000Z";

  it("folds RCR onto works with a PMID, stamping every examined work and leaving others untouched", async () => {
    mocks.fetchIciteByPmids.mockResolvedValue(
      new Map([
        ["111", { rcr: 1.5 }],
        ["333", { rcr: 2.0 }],
      ]),
    );
    const cv = makeCv([
      withPmid("W1", "111"), // looked up + filled
      withPmid("W2"), // no PMID → never looked up, never filled, never stamped
      withPmid("W3", "333"), // looked up + filled
      withPmid("W4", "999"), // looked up but iCite has no record → stays empty, still stamped
      withPmid("W5", "555", 0.5), // carries an RCR from a prior sync → re-examined (refresh), kept on a miss
    ]);
    const out = await enrichCvWithIcite(cv, NOW);
    const items = out.sections[0]!.items;
    expect(items[0]!.meta).toEqual({ pmid: "111", rcr: 1.5, iciteCheckedAt: NOW });
    expect(items[1]!.meta).toEqual({});
    expect(items[2]!.meta).toEqual({ pmid: "333", rcr: 2.0, iciteCheckedAt: NOW });
    // A miss is still a checked work: no figure, but the sentinel moves it to "known".
    expect(items[3]!.meta).toEqual({ pmid: "999", iciteCheckedAt: NOW });
    // A miss never clears an earlier value.
    expect(items[4]!.meta).toEqual({ pmid: "555", rcr: 0.5, iciteCheckedAt: NOW });
    // Never-checked works first; the pre-sentinel work with data counts as
    // checked (oldest) and is queued last.
    expect(mocks.fetchIciteByPmids).toHaveBeenCalledWith(["111", "333", "999", "555"]);
  });

  it("folds the translational fields (clinical citations, is-clinical, APT); a fresh hit overwrites an earlier value", async () => {
    mocks.fetchIciteByPmids.mockResolvedValue(
      new Map([
        ["111", { rcr: 1.8, clinicalCitations: 4, isClinical: false, apt: 0.75 }],
        ["222", { clinicalCitations: 0, isClinical: true }],
        ["333", { apt: 0.1 }],
      ]),
    );
    const already: CvItem = { ...pub("W3"), meta: { pmid: "333", clinicalCitations: 2 } };
    const cv = makeCv([withPmid("W1", "111"), withPmid("W2", "222"), already]);
    const out = await enrichCvWithIcite(cv, NOW);
    const items = out.sections[0]!.items;
    expect(items[0]!.meta).toMatchObject({
      pmid: "111",
      rcr: 1.8,
      clinicalCitations: 4,
      isClinical: false,
      apt: 0.75,
    });
    // A record without RCR still lands (no RCR, but the translational fields).
    expect(items[1]!.meta).toEqual({
      pmid: "222",
      clinicalCitations: 0,
      isClinical: true,
      iciteCheckedAt: NOW,
    });
    // The pre-existing field is kept and the fresh record merges on top.
    expect(items[2]!.meta).toEqual({
      pmid: "333",
      clinicalCitations: 2,
      apt: 0.1,
      iciteCheckedAt: NOW,
    });
    // Immutable: the input CV is untouched.
    expect(cv.sections[0]!.items[0]!.meta.rcr).toBeUndefined();
    expect(cv.sections[0]!.items[0]!.meta.iciteCheckedAt).toBeUndefined();
  });

  it("stamps the sentinel on a total miss (iCite yields nothing) so the work leaves the fresh queue", async () => {
    mocks.fetchIciteByPmids.mockResolvedValue(new Map());
    const cv = makeCv([withPmid("W1", "111")]);
    const out = await enrichCvWithIcite(cv, NOW);
    expect(out).not.toBe(cv);
    expect(out.sections[0]!.items[0]!.meta).toEqual({ pmid: "111", iciteCheckedAt: NOW });
  });

  it("returns the original CV (no lookup) when no work has a PMID", async () => {
    const cv = makeCv([withPmid("W1")]);
    expect(await enrichCvWithIcite(cv)).toBe(cv);
    expect(mocks.fetchIciteByPmids).not.toHaveBeenCalled();
  });

  it("rotates under the cap: never-checked first, then oldest-checked, so the tail is reached on the next run", async () => {
    mocks.fetchIciteByPmids.mockResolvedValue(new Map());
    // 500 works checked on an earlier sync (the cap), at staggered times, plus
    // ONE never-checked work at the very END of the list. Position alone would
    // starve it forever; the rotation must queue it first.
    const known = Array.from({ length: 500 }, (_, k) => ({
      ...withPmid(`K${k}`, `${1000 + k}`),
      meta: {
        pmid: `${1000 + k}`,
        iciteCheckedAt: `2026-01-01T00:00:00.${String(k).padStart(3, "0")}Z`,
      },
    }));
    const tail = withPmid("TAIL", "9999");
    const first = await enrichCvWithIcite(makeCv([...known, tail]), NOW);
    // The 500 targets go out in pass-level batches of the client's page size
    // (200 + 200 + 100), in queue order.
    const firstRunCalls = mocks.fetchIciteByPmids.mock.calls.length;
    expect(firstRunCalls).toBe(3);
    const queried = mocks.fetchIciteByPmids.mock.calls.flatMap((c) => c[0] as string[]);
    expect(queried).toHaveLength(500);
    expect(queried[0]).toBe("9999"); // the never-checked tail goes first
    // The 499 remaining slots go to the OLDEST-checked works; the single newest
    // (largest timestamp) is the one left out for this run.
    const newest = [...known].sort((a, b) =>
      b.meta.iciteCheckedAt.localeCompare(a.meta.iciteCheckedAt),
    )[0]!;
    expect(queried).not.toContain(newest.meta.pmid);
    const items = first.sections[0]!.items;
    expect(items.at(-1)!.meta.iciteCheckedAt).toBe(NOW); // the tail is now stamped
    expect(items.find((i) => i.id === newest.id)!.meta.iciteCheckedAt).toBe(
      newest.meta.iciteCheckedAt,
    ); // the skipped one keeps its old stamp…

    // …so on the NEXT run it is the oldest and goes first.
    const LATER = "2026-09-08T00:00:00.000Z";
    await enrichCvWithIcite(first, LATER);
    const queriedNext = mocks.fetchIciteByPmids.mock.calls[firstRunCalls]![0] as string[];
    expect(queriedNext[0]).toBe(newest.meta.pmid);
    expect(queriedNext).not.toContain("9999"); // the tail (stamped NOW) is now the newest → skipped
  });
});

// ─── enrichCvWithRetractions (Crossref / Retraction Watch) ───────────────────

describe("enrichCvWithRetractions", () => {
  const NOW = "2026-09-07T00:00:00.000Z";

  it("flags works Crossref reports as retracted, by DOI, stamping every checked work", async () => {
    const cr = crossref({ "10.1234/x": { "updated-by": [{ type: "retraction" }] } });
    const cv = makeCv([
      pub("W1", csl({ id: "W1", DOI: "10.1234/x" })),
      pub("W2", csl({ id: "W2", DOI: "10.1234/y" })),
      pub("W3", csl({ id: "W3" })), // no DOI → not checked, not stamped
    ]);
    const items = (await enrichCvWithRetractions(cv, cr, NOW)).sections[0]!.items;
    expect(items[0]!.meta).toEqual({ retracted: true, retractionCheckedAt: NOW });
    expect(items[1]!.meta).toEqual({ retractionCheckedAt: NOW }); // a miss is still a checked work
    expect(items[2]!.meta).toEqual({});
    expect(cr.asked()).toEqual(["10.1234/x", "10.1234/y"]); // only DOI-bearing items
  });

  it("stamps the sentinel (and nothing else) when nothing is retracted", async () => {
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" }))]);
    const out = await enrichCvWithRetractions(cv, crossref(), NOW);
    expect(out.sections[0]!.items[0]!.meta).toEqual({ retractionCheckedAt: NOW });
    expect(cv.sections[0]!.items[0]!.meta).toEqual({}); // immutable
  });

  it("rotates under the cap: never-checked first, then oldest-checked, across two runs", async () => {
    // 100 works (the cap) checked earlier at staggered times, then one
    // never-checked work at the END — it must be queued first, displacing the
    // most recently checked work to the next run.
    const known = Array.from({ length: 100 }, (_, k) => ({
      ...pub(`K${k}`, csl({ id: `K${k}`, DOI: `10.1234/k${k}` })),
      meta: { retractionCheckedAt: `2026-01-01T00:00:00.${String(k).padStart(3, "0")}Z` },
    }));
    const tail = pub("TAIL", csl({ id: "TAIL", DOI: "10.1234/tail" }));
    const cr = crossref();
    const first = await enrichCvWithRetractions(makeCv([...known, tail]), cr, NOW);
    const queried = cr.asked();
    expect(queried).toHaveLength(100);
    expect(queried[0]).toBe("10.1234/tail");
    expect(queried).not.toContain("10.1234/k99"); // the newest-checked is the one left out
    expect(first.sections[0]!.items.at(-1)!.meta.retractionCheckedAt).toBe(NOW);
    expect(first.sections[0]!.items[99]!.meta.retractionCheckedAt).toBe("2026-01-01T00:00:00.099Z");

    const next = crossref();
    await enrichCvWithRetractions(first, next, "2026-09-08T00:00:00.000Z");
    const queriedNext = next.asked();
    expect(queriedNext[0]).toBe("10.1234/k99"); // now the oldest → first
    expect(queriedNext).not.toContain("10.1234/tail"); // stamped NOW → newest → skipped this run
  });

  it("does not re-check an already-flagged or hidden work", async () => {
    const flagged = { ...pub("W1", csl({ DOI: "10.1234/x" })), meta: { retracted: true } };
    const hidden = { ...pub("W2", csl({ DOI: "10.1234/y" })), included: false };
    const cv = makeCv([flagged, hidden]);
    const cr = crossref();
    const out = await enrichCvWithRetractions(cv, cr);
    expect(out).toBe(cv);
    expect(cr.load).not.toHaveBeenCalled();
  });

  it("neither flags nor stamps a work Crossref did not answer for, so the next sync asks again", async () => {
    const cv = makeCv([
      pub("W1", csl({ id: "W1", DOI: "10.1234/x" })),
      pub("W2", csl({ id: "W2", DOI: "10.1234/y" })),
    ]);
    const out = await enrichCvWithRetractions(cv, crossref({}, ["10.1234/x"]), NOW);
    expect(out.sections[0]!.items[0]).toBe(cv.sections[0]!.items[0]);
    expect(out.sections[0]!.items[1]!.meta).toEqual({ retractionCheckedAt: NOW });
  });
});

// ─── enrichCvWithCreditRoles (Crossref deposit, owner by ORCID) ──────────────

describe("enrichCvWithCreditRoles", () => {
  const ORCID = "0000-0002-7483-2489";

  it("folds the owner's roles onto DOI works as crossref-sourced, flagging provenance", async () => {
    const author = [
      { ORCID: `https://orcid.org/${ORCID}`, role: ["Conceptualization", "Software"] },
    ];
    const cr = crossref({ "10.1234/x": { author } });
    const cv = makeCv([
      pub("W1", csl({ id: "W1", DOI: "10.1234/x" })),
      pub("W2", csl({ id: "W2", DOI: "10.1234/y" })), // Crossref has none → untouched
      pub("W3", csl({ id: "W3" })), // no DOI → not looked up
    ]);
    const out = await enrichCvWithCreditRoles(cv, ORCID, cr);
    const items = out.sections[0]!.items;
    expect(items[0]!.meta.creditRoles).toEqual(["conceptualization", "software"]);
    expect(items[0]!.meta.creditRolesSource).toBe("crossref");
    expect(items[1]!.meta.creditRoles).toBeUndefined();
    expect(items[2]!.meta.creditRoles).toBeUndefined();
    expect(out.provenance.sources).toContain("crossref");
    expect(cr.asked()).toEqual(["10.1234/x", "10.1234/y"]);
    // Immutable: the input is untouched.
    expect(cv.sections[0]!.items[0]!.meta.creditRoles).toBeUndefined();
  });

  it("never overwrites a SELF declaration (or an earlier fill), and skips hidden works", async () => {
    const cr = crossref();
    const self = {
      ...pub("W1", csl({ DOI: "10.1234/x" })),
      meta: { creditRoles: ["validation" as const], creditRolesSource: "self" as const },
    };
    const filled = {
      ...pub("W2", csl({ DOI: "10.1234/y" })),
      meta: { creditRoles: ["software" as const], creditRolesSource: "crossref" as const },
    };
    const hidden = { ...pub("W3", csl({ DOI: "10.1234/z" })), included: false };
    const cv = makeCv([self, filled, hidden]);
    expect(await enrichCvWithCreditRoles(cv, ORCID, cr)).toBe(cv);
    expect(cr.load).not.toHaveBeenCalled();
  });

  it("returns the original CV when Crossref yields nothing", async () => {
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" }))]);
    expect(await enrichCvWithCreditRoles(cv, ORCID, crossref())).toBe(cv);
  });

  it("caps the number of lookups per call", async () => {
    const many = Array.from({ length: 130 }, (_, i) =>
      pub(`W${i}`, csl({ id: `W${i}`, DOI: `10.1234/${i}` })),
    );
    const cr = crossref();
    await enrichCvWithCreditRoles(makeCv(many), ORCID, cr);
    expect(cr.asked()).toHaveLength(100);
  });
});

// ─── enrichCvWithForrtReplications (FORRT/FReD) ───────────────────────────────

describe("enrichCvWithForrtReplications", () => {
  it("folds replications onto a work matched by DOI", async () => {
    mocks.fetchReplicationsForDois.mockResolvedValue({
      replicatedBy: new Map([
        [
          "10.1000/original",
          [
            { doi: "10.1000/rep-a", outcome: "success" },
            { doi: "10.1000/rep-b", outcome: "mixed" },
          ],
        ],
      ]),
      replicationOf: new Map(),
    });
    const cv = makeCv([pub("W1", csl({ DOI: "10.1000/original" }))]);
    const out = await enrichCvWithForrtReplications(cv);
    const items = out.sections[0]!.items;
    expect(items[0]!.meta.replications).toEqual([
      { doi: "10.1000/rep-a", outcome: "success" },
      { doi: "10.1000/rep-b", outcome: "mixed" },
    ]);
    expect(items[0]!.meta.replicationOf).toBeUndefined();
    expect(out.provenance.sources).toContain("forrt");
  });

  it("folds replicationOf onto a work that IS a replication", async () => {
    mocks.fetchReplicationsForDois.mockResolvedValue({
      replicatedBy: new Map(),
      replicationOf: new Map([
        ["10.1000/replication", { doi: "10.1000/original", ref: "Original 2019" }],
      ]),
    });
    const cv = makeCv([pub("W1", csl({ DOI: "10.1000/replication" }))]);
    const items = (await enrichCvWithForrtReplications(cv)).sections[0]!.items;
    expect(items[0]!.meta.replicationOf).toEqual({ doi: "10.1000/original", ref: "Original 2019" });
    expect(items[0]!.meta.replications).toBeUndefined();
  });

  it("caps replications at 10", async () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      doi: `10.1000/rep-${i}`,
      outcome: "success",
    }));
    mocks.fetchReplicationsForDois.mockResolvedValue({
      replicatedBy: new Map([["10.1000/original", many]]),
      replicationOf: new Map(),
    });
    const cv = makeCv([pub("W1", csl({ DOI: "10.1000/original" }))]);
    const items = (await enrichCvWithForrtReplications(cv)).sections[0]!.items;
    expect(items[0]!.meta.replications).toHaveLength(10);
  });

  it("a miss stamps replicationsCheckedAt without adding replications, and drops forrt from provenance", async () => {
    mocks.fetchReplicationsForDois.mockResolvedValue({
      replicatedBy: new Map(),
      replicationOf: new Map(),
    });
    const cv = makeCv([pub("W1", csl({ DOI: "10.1000/unrelated" }))]);
    const out = await enrichCvWithForrtReplications(cv);
    expect(out).not.toBe(cv);
    const item = out.sections[0]!.items[0]!;
    expect(item.meta.replications).toBeUndefined();
    expect(item.meta.replicationOf).toBeUndefined();
    expect(item.meta.replicationsCheckedAt).toEqual(expect.any(String));
    expect(out.provenance.sources).not.toContain("forrt");
  });

  it("returns the original CV untouched when there is no DOI-bearing item", async () => {
    const cv = makeCv([pub("W1", csl())]);
    expect(await enrichCvWithForrtReplications(cv)).toBe(cv);
    expect(mocks.fetchReplicationsForDois).not.toHaveBeenCalled();
  });

  it("does not target a hidden work", async () => {
    const hidden = { ...pub("W2", csl({ DOI: "10.1000/original" })), included: false };
    const cv = makeCv([hidden]);
    const out = await enrichCvWithForrtReplications(cv);
    expect(out).toBe(cv);
    expect(mocks.fetchReplicationsForDois).not.toHaveBeenCalled();
  });

  it("prefers never-checked works first: a third work is only checked once the cap frees up on a later run", async () => {
    // Cap the queue to 2 for this test by pre-marking two of three works as
    // "known" via replicationsCheckedAt from a prior run — the pass should
    // still fill any remaining room with known works up to the real cap, so
    // isolate the rotation by asserting the ORDER fresh-before-known targets
    // are queried in, which is what makes the third work reachable once the
    // first two graduate.
    mocks.fetchReplicationsForDois.mockResolvedValue({
      replicatedBy: new Map(),
      replicationOf: new Map(),
    });
    const checkedEarlier = {
      ...pub("W1", csl({ DOI: "10.1000/checked-1" })),
      meta: { replicationsCheckedAt: "2026-01-01T00:00:00.000Z" },
    };
    const alsoChecked = {
      ...pub("W2", csl({ DOI: "10.1000/checked-2" })),
      meta: { replicationsCheckedAt: "2026-01-01T00:00:00.000Z" },
    };
    const neverChecked = pub("W3", csl({ DOI: "10.1000/fresh" }));
    const cv = makeCv([checkedEarlier, alsoChecked, neverChecked]);
    await enrichCvWithForrtReplications(cv);
    const queried = mocks.fetchReplicationsForDois.mock.calls[0]![0] as string[];
    // The never-checked work is queried FIRST, ahead of the two already-known
    // ones — so under a cap smaller than the CV, it is never starved.
    expect(queried[0]).toBe("10.1000/fresh");
  });

  it("carries a previously-found match forward across a later miss (never removes)", async () => {
    mocks.fetchReplicationsForDois.mockResolvedValueOnce({
      replicatedBy: new Map([["10.1000/original", [{ doi: "10.1000/rep-a" }]]]),
      replicationOf: new Map(),
    });
    const cv = makeCv([pub("W1", csl({ DOI: "10.1000/original" }))]);
    const first = await enrichCvWithForrtReplications(cv);
    expect(first.sections[0]!.items[0]!.meta.replications).toEqual([{ doi: "10.1000/rep-a" }]);

    // A later run for the SAME (now "known") work returns nothing new — the
    // existing match is left untouched (only overwritten by a fresh hit).
    mocks.fetchReplicationsForDois.mockResolvedValueOnce({
      replicatedBy: new Map(),
      replicationOf: new Map(),
    });
    const second = await enrichCvWithForrtReplications(first);
    expect(second.sections[0]!.items[0]!.meta.replications).toEqual([{ doi: "10.1000/rep-a" }]);
  });
});

// ─── canonicalizeInstitutions (ROR) ───────────────────────────────────────────

function pos(org: string): OrcidPosition {
  return { putCode: org, organization: org };
}

describe("canonicalizeInstitutions", () => {
  it("rewrites institution names to ROR's canonical form across all arrays", async () => {
    mocks.resolveInstitution.mockImplementation(async (name: string) => {
      if (name === "Nagoya Univ.")
        return { id: "https://ror.org/04chrp450", name: "Nagoya University" };
      if (name === "CHU Caen")
        return { id: "https://ror.org/051kpcy16", name: "Caen University Hospital" };
      return null;
    });
    const aff: ResolvedAffiliation = { institution: "Nagoya Univ.", startYear: 2024 };
    const { result, used } = await canonicalizeInstitutions({
      employments: [pos("Nagoya Univ.")],
      education: [pos("CHU Caen")],
      distinctions: [],
      service: [pos("Unknown Place")], // no ROR match → unchanged
      invitedPositions: [],
      affiliations: [aff],
    });

    expect(used).toBe(true);
    expect(result.employments[0]!.organization).toBe("Nagoya University");
    expect(result.education[0]!.organization).toBe("Caen University Hospital");
    expect(result.service[0]!.organization).toBe("Unknown Place");
    expect(result.affiliations[0]!.institution).toBe("Nagoya University");
    // The matched ROR id is persisted additively alongside the canonical name.
    expect(result.employments[0]!.rorId).toBe("https://ror.org/04chrp450");
    expect(result.education[0]!.rorId).toBe("https://ror.org/051kpcy16");
    expect(result.affiliations[0]!.rorId).toBe("https://ror.org/04chrp450");
    expect(result.service[0]!.rorId).toBeUndefined(); // no ROR match → no id
    // Distinct names resolved once each (Nagoya appears twice → dedup'd to 1 call).
    expect(mocks.resolveInstitution).toHaveBeenCalledTimes(3);
  });

  it("returns every confident ROR match once per id, as ROR returned it (for the Institution table)", async () => {
    mocks.resolveInstitution.mockImplementation(async (name: string) => {
      if (name === "Nagoya Univ." || name === "Nagoya University")
        return { id: "https://ror.org/04chrp450", name: "Nagoya University", countryCode: "JP" };
      if (name === "CHU Caen")
        return { id: "https://ror.org/051kpcy16", name: "Caen University Hospital" };
      return null;
    });
    const { orgs } = await canonicalizeInstitutions({
      ...emptyBundle,
      employments: [pos("Nagoya Univ."), pos("Nagoya University"), pos("Nowhere")],
      education: [pos("CHU Caen")],
    });
    expect(orgs).toEqual([
      { id: "https://ror.org/04chrp450", name: "Nagoya University", countryCode: "JP" },
      { id: "https://ror.org/051kpcy16", name: "Caen University Hospital" },
    ]);
    // No lookups at all → no orgs; lookups with no match → no orgs either.
    expect((await canonicalizeInstitutions(emptyBundle)).orgs).toEqual([]);
    mocks.resolveInstitution.mockResolvedValue(null);
    expect(
      (await canonicalizeInstitutions({ ...emptyBundle, employments: [pos("X")] })).orgs,
    ).toEqual([]);
  });

  it("reports used=false and returns the input unchanged when no name changes", async () => {
    mocks.resolveInstitution.mockResolvedValue(null);
    const input: InstitutionBundle = { ...emptyBundle, employments: [pos("Some Place")] };
    const { result, used } = await canonicalizeInstitutions(input);
    expect(used).toBe(false);
    expect(result).toBe(input);
  });

  it("reports used=false for an empty bundle without any lookups", async () => {
    const { result, used } = await canonicalizeInstitutions(emptyBundle);
    expect(used).toBe(false);
    expect(result).toBe(emptyBundle);
    expect(mocks.resolveInstitution).not.toHaveBeenCalled();
  });

  it("does not rewrite when ROR returns the same name, but still persists its id", async () => {
    mocks.resolveInstitution.mockResolvedValue({ id: "https://ror.org/x", name: "Exact Name" });
    const { result, used } = await canonicalizeInstitutions({
      ...emptyBundle,
      employments: [pos("Exact Name")],
    });
    // No visible name change → not a "ror" provenance contribution…
    expect(used).toBe(false);
    // …yet the ROR id is captured additively (the name was already canonical).
    expect(result.employments[0]!.organization).toBe("Exact Name");
    expect(result.employments[0]!.rorId).toBe("https://ror.org/x");
  });

  it("threads the ROR-recorded website onto every matched array as institutionUrl", async () => {
    mocks.resolveInstitution.mockResolvedValue({
      id: "https://ror.org/04chrp450",
      name: "Nagoya University",
      website: "http://en.nagoya-u.ac.jp/",
    });
    const aff: ResolvedAffiliation = { institution: "Nagoya Univ.", startYear: 2024 };
    const { result } = await canonicalizeInstitutions({
      ...emptyBundle,
      employments: [pos("Nagoya Univ.")],
      affiliations: [aff],
    });
    expect(result.employments[0]!.institutionUrl).toBe("http://en.nagoya-u.ac.jp/");
    expect(result.affiliations[0]!.institutionUrl).toBe("http://en.nagoya-u.ac.jp/");
  });

  it("leaves institutionUrl undefined when ROR records no website", async () => {
    mocks.resolveInstitution.mockResolvedValue({ id: "https://ror.org/x", name: "No Site U" });
    const { result } = await canonicalizeInstitutions({
      ...emptyBundle,
      employments: [pos("No Site U")],
    });
    expect(result.employments[0]!.institutionUrl).toBeUndefined();
  });
});

// ─── withRorProvenance ────────────────────────────────────────────────────────

describe("withRorProvenance", () => {
  it("adds the ror source idempotently", () => {
    const cv = makeCv([]);
    const once = withRorProvenance(cv);
    expect(once.provenance.sources).toContain("ror");
    const twice = withRorProvenance(once);
    expect(twice.provenance.sources.filter((s) => s === "ror")).toHaveLength(1);
  });
});

// ─── enrichCvWithDataLinks (Europe PMC + Crossref relations) ──────────────────

describe("enrichCvWithDataLinks", () => {
  const geo = { id: "GSE1", scheme: "GEO", url: "https://geo/GSE1", category: "Gene Expression" };
  const GEO_LINK: DataLink = {
    id: "GSE1",
    scheme: "geo",
    url: "https://geo/GSE1",
    kind: "dataset",
  };
  const ZENODO_LINK: DataLink = {
    id: "10.5281/zenodo.5",
    scheme: "doi",
    url: "https://doi.org/10.5281/zenodo.5",
    kind: "dataset",
  };

  it("attaches Europe PMC + Crossref links, hasDataStatement and a back-filled PMID", async () => {
    europepmc((doi) => (doi === "10.1234/x" ? { pmid: "111", hasData: true } : null));
    mocks.fetchEuropePmcDataLinks.mockResolvedValue([geo]);
    const cr = crossref({ "10.1234/x": ZENODO_SUPPLEMENT });
    const cv = makeCv([
      pub("W1", csl({ id: "W1", DOI: "10.1234/x" })),
      pub("W2", csl({ id: "W2", DOI: "10.1234/y" })), // not in Europe PMC, no relations
      pub("W3", csl({ id: "W3" })), // no DOI → not checked
    ]);
    const now = "2026-01-01T00:00:00.000Z";
    const out = await enrichCvWithDataLinks(cv, cr, now);
    const items = out.sections[0]!.items;
    // Europe PMC links first (they carry more context), then Crossref's.
    expect(items[0]!.meta.dataLinks).toEqual([GEO_LINK, ZENODO_LINK]);
    expect(items[0]!.meta.hasDataStatement).toBe(true);
    expect(items[0]!.meta.pmid).toBe("111");
    expect(items[0]!.meta.dataLinksCheckedAt).toBe(now);
    expect(items[1]!.meta.dataLinks).toBeUndefined();
    expect(items[1]!.meta.hasDataStatement).toBeUndefined();
    // W2 was examined (DOI-bearing) and came up empty — still marked checked, so
    // it rotates to the back of the queue rather than being re-queried forever.
    expect(items[1]!.meta.dataLinksCheckedAt).toBe(now);
    expect(items[2]!.meta.dataLinks).toBeUndefined();
    // W3 has no DOI, so it was never a target — no sentinel.
    expect(items[2]!.meta.dataLinksCheckedAt).toBeUndefined();
    expect(europepmcAsked()).toEqual(["10.1234/x", "10.1234/y"]);
    expect(cr.asked()).toEqual(["10.1234/x", "10.1234/y"]);
    // The data-links call only ran for the work Europe PMC resolved.
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(1);
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledWith("111");
    // Immutable: the input is untouched.
    expect(cv.sections[0]!.items[0]!.meta.dataLinks).toBeUndefined();
  });

  it("skips the data-links call when Europe PMC says the work has NO data, and records it", async () => {
    europepmc(() => ({ pmid: "222", hasData: false }));
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" }))]);
    const out = await enrichCvWithDataLinks(cv, crossref());
    expect(out.sections[0]!.items[0]!.meta.hasDataStatement).toBe(false);
    expect(out.sections[0]!.items[0]!.meta.dataLinks).toBeUndefined();
    expect(mocks.fetchEuropePmcDataLinks).not.toHaveBeenCalled();
  });

  it("falls back to the work's own PMID when Europe PMC does not answer", async () => {
    mocks.fetchEuropePmcDataLinks.mockResolvedValue([geo]);
    const withPmid = { ...pub("W1", csl({ DOI: "10.1234/x" })), meta: { pmid: "333" } };
    const out = await enrichCvWithDataLinks(makeCv([withPmid]), crossref());
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledWith("333");
    expect(out.sections[0]!.items[0]!.meta.dataLinks).toEqual([GEO_LINK]);
    expect(out.sections[0]!.items[0]!.meta.pmid).toBe("333");
    expect(out.sections[0]!.items[0]!.meta.hasDataStatement).toBeUndefined();
  });

  it("merges new finds onto carried links, drops unusable raws, and returns the same CV when nothing changed", async () => {
    europepmc(() => ({ hasData: true })); // no pmid → no links call
    const cr = crossref({
      "10.1234/x": {
        relation: {
          "is-supplemented-by": [
            { "id-type": "doi", id: "10.5281/zenodo.5" },
            { "id-type": "doi", id: "10.6084/m9.figshare.1" }, // figshare → dropped
          ],
        },
      },
    });
    const carried = { ...pub("W1", csl({ DOI: "10.1234/x" })), meta: { dataLinks: [GEO_LINK] } };
    const now = "2026-01-01T00:00:00.000Z";
    const out = await enrichCvWithDataLinks(makeCv([carried]), cr, now);
    expect(out.sections[0]!.items[0]!.meta.dataLinks).toEqual([GEO_LINK, ZENODO_LINK]);
    expect(out.sections[0]!.items[0]!.meta.hasDataStatement).toBe(true);
    expect(out.sections[0]!.items[0]!.meta.dataLinksCheckedAt).toBe(now);
    expect(mocks.fetchEuropePmcDataLinks).not.toHaveBeenCalled();

    // Re-running with the same answers and the SAME `now` changes nothing →
    // identical object back (the sentinel doesn't drift on a repeat check).
    const again = await enrichCvWithDataLinks(out, cr, now);
    expect(again).toBe(out);
  });

  it("marks a total miss as checked (dataLinksCheckedAt) even though nothing else changes, and skips hidden works", async () => {
    const hidden = { ...pub("W2", csl({ id: "W2", DOI: "10.1234/y" })), included: false };
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" })), hidden]);
    const now = "2026-01-01T00:00:00.000Z";
    const out = await enrichCvWithDataLinks(cv, crossref(), now);
    // A total miss still changes the CV: the checked sentinel is set...
    expect(out).not.toBe(cv);
    expect(out.sections[0]!.items[0]!.meta.dataLinksCheckedAt).toBe(now);
    // ...but nothing was actually found.
    expect(out.sections[0]!.items[0]!.meta.dataLinks).toBeUndefined();
    expect(out.sections[0]!.items[0]!.meta.hasDataStatement).toBeUndefined();
    // The hidden work was never examined, so it carries no sentinel either.
    expect(out.sections[0]!.items[1]!.meta.dataLinksCheckedAt).toBeUndefined();
    expect(europepmcAsked()).toEqual(["10.1234/x"]);
    expect(mocks.fetchEuropePmcDataLinks).not.toHaveBeenCalled();
    // Nothing to check at all (no DOI) → no call, same CV.
    const none = makeCv([pub("W3", csl({ id: "W3" }))]);
    expect(await enrichCvWithDataLinks(none, crossref(), now)).toBe(none);
  });

  it("is bounded to DATA_LINKS_MAX_CHECK works per sync, never-checked works first, then oldest-checked first", async () => {
    const items: CvItem[] = [];
    for (let i = 0; i < 120; i++) {
      const it = pub(`W${i}`, csl({ id: `W${i}`, DOI: `10.1234/${i}` }));
      // The first 30 were already checked (in ascending checked-order) on a prior
      // sync — a permanent miss that recorded no dataLinks/hasDataStatement, only
      // the sentinel. Under the OLD bucketing (dataLinks/hasDataStatement
      // presence) these would look forever "unchecked"; they must NOT be treated
      // that way now.
      items.push(
        i < 30
          ? {
              ...it,
              meta: {
                dataLinksCheckedAt: `2020-01-${String(i + 1).padStart(2, "0")}T00:00:00.000Z`,
              },
            }
          : it,
      );
    }
    await enrichCvWithDataLinks(makeCv(items), crossref());
    expect(europepmcAsked()).toHaveLength(DATA_LINKS_MAX_CHECK);
    const dois = europepmcAsked();
    // All 90 never-checked works come first, then the 10 LEAST-recently-checked
    // of the already-checked ones (oldest sentinel first).
    expect(dois.slice(0, 90)).toEqual(Array.from({ length: 90 }, (_, i) => `10.1234/${i + 30}`));
    expect(dois.slice(90)).toEqual(Array.from({ length: 10 }, (_, i) => `10.1234/${i}`));
  });

  it("rotates the never-checked tail of a large CV to the front on the next sync", async () => {
    const items: CvItem[] = [];
    for (let i = 0; i < DATA_LINKS_MAX_CHECK + 3; i++) {
      items.push(pub(`W${i}`, csl({ id: `W${i}`, DOI: `10.1234/${i}` })));
    }
    const cv = makeCv(items);
    const first = await enrichCvWithDataLinks(cv, crossref(), "2026-01-01T00:00:00.000Z");
    expect(europepmcAsked()).toHaveLength(DATA_LINKS_MAX_CHECK);
    const firstDois = new Set(europepmcAsked());
    // Works 100/101/102 fell past the budget on the first sync.
    expect(firstDois.has("10.1234/100")).toBe(false);
    expect(firstDois.has("10.1234/101")).toBe(false);
    expect(firstDois.has("10.1234/102")).toBe(false);
    mocks.fetchEuropePmcByDois.mockClear();

    await enrichCvWithDataLinks(first, crossref(), "2026-01-02T00:00:00.000Z");
    expect(europepmcAsked()).toHaveLength(DATA_LINKS_MAX_CHECK);
    const secondDois = europepmcAsked();
    // The 3 never-checked works from the first sync are examined FIRST this time.
    expect(secondDois.slice(0, 3).sort()).toEqual(["10.1234/100", "10.1234/101", "10.1234/102"]);
  });
});

// ─── Circuit breaker + per-pass time budget (production incident 2026-09-07) ──
//
// Europe PMC's `datalinks` endpoint hung for a day; with per-work retries the
// data-links pass alone took ~226 s per sync. Two guards now bound a pass:
// a per-pass breaker on that endpoint, and a wall-clock budget under which no
// pass LAUNCHES further lookups.

const NOW = "2026-09-07T00:00:00.000Z";
const START = Date.parse("2026-09-07T12:00:00.000Z");
const ZENODO: DataLink = {
  id: "10.5281/zenodo.5",
  scheme: "doi",
  url: "https://doi.org/10.5281/zenodo.5",
  kind: "dataset",
};

/** `n` DOI-bearing works W<from>… (DOI 10.1234/<i>). */
function doiWorks(n: number, from = 0): CvItem[] {
  return Array.from({ length: n }, (_, k) => {
    const i = from + k;
    return pub(`W${i}`, csl({ id: `W${i}`, DOI: `10.1234/${i}` }));
  });
}

/** Europe PMC resolves DOI 10.1234/<i> to PMID "1<i>" with data (→ a data-links call is due). */
function searchResolvesWithData(doi: string): { pmid: string; hasData: boolean } {
  return { pmid: `1${doi.split("/")[1]}`, hasData: true };
}

/** Freeze the clock at START; the returned mover jumps it past the pass budget. */
function freezeClock(): () => void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(START);
  return () => vi.setSystemTime(START + ENRICH_PASS_BUDGET_MS);
}

describe("enrichCvWithDataLinks — Europe PMC data-links circuit breaker", () => {
  beforeEach(() => {
    europepmc(searchResolvesWithData);
  });

  it("opens after 3 consecutive endpoint failures: later works skip the data-links call, still get search + Crossref, and stay UNSTAMPED", async () => {
    mocks.fetchEuropePmcDataLinks.mockResolvedValue(null); // endpoint down
    // W8 needs no data-links call at all (Europe PMC says: no data).
    europepmc((doi) =>
      doi === "10.1234/8" ? { pmid: "18", hasData: false } : searchResolvesWithData(doi),
    );
    const cv = makeCv(doiWorks(9));
    const cr = crossref(
      Object.fromEntries(doiWorks(9).map((w) => [w.csl!.DOI!, ZENODO_SUPPLEMENT])),
    );
    const out = await enrichCvWithDataLinks(cv, cr, NOW);

    // The cheap lookups still ran for EVERY work…
    expect(europepmcAsked()).toHaveLength(9);
    expect(cr.asked()).toHaveLength(9);
    // …but the data-links endpoint was only reached by the works already in
    // flight when the third failure landed — the 5-wide concurrency window —
    // and by none of the works launched after it.
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(5);

    const items = out.sections[0]!.items;
    for (const item of items.slice(0, 8)) {
      // Nothing is known about their data links → not CHECKED (retried next sync)…
      expect(item.meta.dataLinksCheckedAt).toBeUndefined();
      // …but the attempt IS stamped, so they do not hold the head of the rotation.
      expect(item.meta.dataLinksTriedAt).toBe(NOW);
      // …but what the other lookups found is kept.
      expect(item.meta.pmid).toMatch(/^1\d$/);
      expect(item.meta.hasDataStatement).toBe(true);
      expect(item.meta.dataLinks).toEqual([ZENODO]);
    }
    // A work whose lookups ALL completed (no data-links call due) is stamped.
    expect(items[8]!.meta).toMatchObject({
      pmid: "18",
      hasDataStatement: false,
      dataLinksCheckedAt: NOW,
      dataLinks: [ZENODO],
    });
    // The outage is logged ONCE, not once per work.
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith("europepmc.datalinks_circuit_open", {
      consecutiveFailures: DATA_LINKS_BREAKER_THRESHOLD,
      skipped: 3,
      examined: 9,
    });
    expect(DATA_LINKS_BREAKER_THRESHOLD).toBe(3);
  });

  it("counts CONSECUTIVE failures only: an answer in between resets the count and the breaker stays closed", async () => {
    mocks.fetchEuropePmcDataLinks
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([]) // answered: no links
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValue([]);
    const out = await enrichCvWithDataLinks(makeCv(doiWorks(7)), crossref(), NOW);
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(7);
    expect(logger.warn).not.toHaveBeenCalled();
    const stamped = out.sections[0]!.items.map((it) => it.meta.dataLinksCheckedAt === NOW);
    // Only the works whose data-links call actually ANSWERED are checked…
    expect(stamped).toEqual([false, false, true, false, false, true, true]);
    // …while every examined work is stamped as tried.
    expect(out.sections[0]!.items.map((it) => it.meta.dataLinksTriedAt === NOW)).toEqual(
      Array.from({ length: 7 }, () => true),
    );
  });

  it("a single failed data-links call leaves that work unchecked, stamped as tried, and changes nothing else", async () => {
    mocks.fetchEuropePmcDataLinks.mockResolvedValue(null);
    const withPmid = { ...pub("W1", csl({ DOI: "10.1234/x" })), meta: { pmid: "333" } };
    const cv = makeCv([withPmid]);
    const out = await enrichCvWithDataLinks(cv, crossref(), NOW);
    const item = out.sections[0]!.items[0]!;
    // Nothing was found and the lookup did not complete: not checked, but tried —
    // the attempt is the only change, and it is what moves the work down the queue.
    expect(item.meta.dataLinksCheckedAt).toBeUndefined();
    expect(item.meta.dataLinksTriedAt).toBe(NOW);
    expect(item.meta.dataLinks).toBeUndefined();
    expect(item.meta.pmid).toBe("333");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("a failed Europe PMC search leaves its works unchecked, keeping what else was found", async () => {
    europepmc(() => null, ["10.1234/0", "10.1234/1"]);
    mocks.fetchEuropePmcDataLinks.mockResolvedValue([]);
    const [w0, w1, w2] = doiWorks(3);
    const cv = makeCv([w0!, { ...w1!, meta: { ...w1!.meta, pmid: "333" } }, w2!]);
    const cr = crossref({ "10.1234/0": ZENODO_SUPPLEMENT });
    const items = (await enrichCvWithDataLinks(cv, cr, NOW)).sections[0]!.items;

    // Nobody said whether these two have data, even where a known PMID still got its links asked.
    expect(items.map((it) => it.meta.dataLinksCheckedAt)).toEqual([undefined, undefined, NOW]);
    // Tried all the same, so they cannot hold the head of the queue.
    expect(items.map((it) => it.meta.dataLinksTriedAt)).toEqual([NOW, NOW, NOW]);
    expect(items[0]!.meta.dataLinks).toEqual([ZENODO]);
    expect(mocks.fetchEuropePmcDataLinks.mock.calls).toEqual([["333"]]);
  });

  it("orders by the last ATTEMPT, so a work answered long ago that now fails keeps moving back", async () => {
    const cv = makeCv([
      // Answered in 2020, tried again (and failed) in 2026: the stale ANSWER date
      // must not put it ahead of a work waiting since 2021.
      {
        ...pub("W1", csl({ DOI: "10.1234/failing" })),
        meta: {
          dataLinksCheckedAt: "2020-01-01T00:00:00.000Z",
          dataLinksTriedAt: "2026-09-01T00:00:00.000Z",
        },
      },
      {
        ...pub("W2", csl({ DOI: "10.1234/waiting" })),
        meta: { dataLinksCheckedAt: "2021-01-01T00:00:00.000Z" },
      },
      { ...pub("W3", csl({ DOI: "10.1234/never" })), meta: {} },
    ]);
    await enrichCvWithDataLinks(cv, crossref(), NOW);
    expect(europepmcAsked()).toEqual(["10.1234/never", "10.1234/waiting", "10.1234/failing"]);
  });
});

describe("createEuropePmcLookup — a draft, then the document", () => {
  const NOW = "2026-01-01T00:00:00.000Z";
  const geo = { id: "GSE1", scheme: "GEO", url: "https://geo/GSE1", category: "Gene Expression" };
  const work = (n: number) => pub(`W${n}`, csl({ id: `W${n}`, DOI: `10.1234/w${n}` }));

  it("asks only about what the draft lacked, and gives the answers at the document's positions", async () => {
    europepmc((doi) => ({ pmid: doi.slice(-1), hasData: true }));
    mocks.fetchEuropePmcDataLinks.mockImplementation(async (pmid) => (pmid === "2" ? [geo] : []));
    const lookup = createEuropePmcLookup();
    await lookup.ask(makeCv([work(1), work(2), work(4)]));
    expect(europepmcAsked()).toEqual(["10.1234/w1", "10.1234/w2", "10.1234/w4"]);
    // W3 is new, W4 is gone, and W2 has moved.
    const cv = makeCv([work(3), work(1), work(2)]);
    const answers = lookup.ask(cv);
    const { examined } = await answers;
    expect(examined.map((t) => t.doi)).toEqual(["10.1234/w3", "10.1234/w1", "10.1234/w2"]);
    expect(europepmcAsked().slice(3)).toEqual(["10.1234/w3"]);
    expect(mocks.fetchEuropePmcDataLinks.mock.calls.map(([p]) => p)).toEqual(["1", "2", "4", "3"]);
    const early = await enrichCvWithDataLinks(cv, crossref(), NOW, answers);
    expect(early.sections[0]!.items.map((i) => i.meta.dataLinks?.length ?? 0)).toEqual([0, 0, 1]);
    // The same document as when it is asked about in one go.
    expect(early).toEqual(await enrichCvWithDataLinks(cv, crossref(), NOW));
  });

  it("keeps an open breaker open, says so once, and still finds what the other lookups give", async () => {
    europepmc((doi) => ({ pmid: doi.slice(-1), hasData: true }));
    mocks.fetchEuropePmcDataLinks.mockResolvedValue(null);
    const warned = () =>
      vi.mocked(logger.warn).mock.calls.filter(([e]) => e === "europepmc.datalinks_circuit_open");
    const before = warned().length;
    const lookup = createEuropePmcLookup();
    const draft = makeCv([1, 2, 3].map(work));
    await lookup.ask(draft);
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(3);
    const cv = makeCv([1, 2, 3, 4].map(work));
    const cr = crossref({ "10.1234/w4": ZENODO_SUPPLEMENT });
    const out = await enrichCvWithDataLinks(cv, cr, NOW, lookup.ask(cv));
    // Only the data-links endpoint is down: the new work is still searched for.
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(3);
    expect(europepmcAsked()).toHaveLength(4);
    expect(warned()).toHaveLength(before + 1);
    const metas = out.sections[0]!.items.map((i) => i.meta);
    expect(metas[3]).toMatchObject({ pmid: "4", hasDataStatement: true, dataLinks: [ZENODO] });
    // Tried, not checked: a later sync asks again.
    expect(metas.every((m) => m.dataLinksTriedAt === NOW)).toBe(true);
    expect(metas.every((m) => m.dataLinksCheckedAt === undefined)).toBe(true);
  });

  it("spends one time budget over both calls, and leaves what it did not reach unstamped", async () => {
    europepmc((doi) => ({ pmid: doi.slice(-1), hasData: true }));
    let clock = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => clock);
    try {
      mocks.fetchEuropePmcDataLinks.mockImplementation(async () => {
        clock += ENRICH_PASS_BUDGET_MS;
        return [];
      });
      const lookup = createEuropePmcLookup();
      await lookup.ask(makeCv([work(1)]));
      const cv = makeCv([work(1), work(2)]);
      const out = await enrichCvWithDataLinks(cv, crossref(), NOW, lookup.ask(cv));
      expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(1);
      expect(europepmcAsked()).toEqual(["10.1234/w1"]);
      const tried = out.sections[0]!.items.map((i) => i.meta.dataLinksTriedAt);
      expect(tried).toEqual([NOW, undefined]);
    } finally {
      spy.mockRestore();
    }
  });

  it("counts the time its searches take, in the same call and in the next", async () => {
    let clock = 1_000_000;
    const spy = vi.spyOn(Date, "now").mockImplementation(() => clock);
    try {
      mocks.fetchEuropePmcByDois.mockImplementation(async (dois: readonly string[]) => {
        clock += ENRICH_PASS_BUDGET_MS;
        return { records: new Map(), unanswered: new Set(dois) };
      });
      const lookup = createEuropePmcLookup();
      const known = { ...work(1), meta: { pmid: "1" } };
      await lookup.ask(makeCv([known]));
      expect(mocks.fetchEuropePmcDataLinks).not.toHaveBeenCalled();
      await lookup.ask(makeCv([known, work(2)]));
      expect(europepmcAsked()).toEqual(["10.1234/w1"]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("crossrefTargetDois", () => {
  it("names every work some Crossref pass will ask about, and no other", async () => {
    const done = {
      retracted: true,
      creditRoles: ["software" as const],
    };
    const cv = makeCv([
      pub("W1", csl({ id: "W1", DOI: "10.1234/x" })),
      {
        ...pub("W2", csl({ id: "W2", DOI: "10.1234/hidden", "container-title": "J" })),
        included: false,
      },
      { ...pub("W3", csl({ id: "W3", DOI: "10.1234/links", "container-title": "J", abstract: "A" })), meta: done }, // prettier-ignore
      pub("W4", csl({ id: "W4" })),
    ]);
    const targets = crossrefTargetDois(cv);
    expect([...new Set(targets)].sort()).toEqual(["10.1234/links", "10.1234/x"]);
    // What the passes then ask for is covered by it.
    const cr = crossref();
    await enrichCvWithCrossref(cv, cr);
    await enrichCvWithAbstracts(cv, cr);
    await enrichCvWithDataLinks(cv, cr, NOW);
    await enrichCvWithRetractions(cv, cr, NOW);
    await enrichCvWithCreditRoles(cv, cv.owner.orcid, cr);
    expect(cr.asked().sort()).toEqual([...targets].sort());
  });
});

describe("a work Crossref did not answer for", () => {
  it("keeps its Europe PMC finds but is tried, not checked, for data links", async () => {
    europepmc(() => ({ pmid: "111", hasData: false }));
    const cv = makeCv([pub("W1", csl({ DOI: "10.1234/x" }))]);
    const out = await enrichCvWithDataLinks(cv, crossref({}, ["10.1234/x"]), NOW);
    expect(out.sections[0]!.items[0]!.meta).toEqual({
      pmid: "111",
      hasDataStatement: false,
      dataLinksTriedAt: NOW,
    });
  });
});

describe("per-pass time budget (ENRICH_PASS_BUDGET_MS)", () => {
  afterEach(() => vi.useRealTimers());

  it("is 30 s", () => {
    expect(ENRICH_PASS_BUDGET_MS).toBe(30_000);
  });

  it("dataLinks: stops launching lookups once the budget is spent; unexamined works are left untouched and unstamped", async () => {
    const spend = freezeClock();
    // The first lookup takes the whole budget (a hanging upstream); the workers
    // that would launch the next works see the budget expired.
    europepmc(searchResolvesWithData);
    mocks.fetchEuropePmcDataLinks.mockImplementation(async () => {
      spend();
      return [];
    });
    const cv = makeCv(doiWorks(4));
    const out = await enrichCvWithDataLinks(cv, crossref(), NOW);
    expect(mocks.fetchEuropePmcDataLinks).toHaveBeenCalledTimes(1);
    const items = out.sections[0]!.items;
    expect(items[0]!.meta.dataLinksCheckedAt).toBe(NOW);
    expect(items[0]!.meta.dataLinksTriedAt).toBe(NOW);
    for (const k of [1, 2, 3]) {
      expect(items[k]).toBe(cv.sections[0]!.items[k]);
      expect(items[k]!.meta.dataLinksCheckedAt).toBeUndefined();
      expect(items[k]!.meta.dataLinksTriedAt).toBeUndefined();
    }
    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith("enrich.pass_budget_exhausted", {
      pass: "dataLinks",
      budgetMs: ENRICH_PASS_BUDGET_MS,
      examined: 1,
      deferred: 3,
    });
  });

  it("dataLinks: logs nothing when every lookup fits in the budget", async () => {
    freezeClock();
    await enrichCvWithDataLinks(makeCv(doiWorks(4)), crossref(), NOW);
    expect(europepmcAsked()).toHaveLength(4);
    expect(logger.info).not.toHaveBeenCalled();
  });

  it("icite: batches are launched one at a time so a later batch is skipped once the budget is spent", async () => {
    const spend = freezeClock();
    mocks.fetchIciteByPmids.mockImplementation(async () => {
      spend();
      return new Map([["10", { rcr: 1.5 }]]);
    });
    // 201 works with a PMID → two batches of the client's page size (200 + 1).
    const items = Array.from({ length: 201 }, (_, i) => ({
      ...pub(`W${i}`),
      meta: { pmid: `${i}` },
    }));
    const cv = makeCv(items);
    const out = await enrichCvWithIcite(cv, NOW);
    expect(mocks.fetchIciteByPmids).toHaveBeenCalledTimes(1);
    expect((mocks.fetchIciteByPmids.mock.calls[0] as unknown[])[0]).toHaveLength(200);
    const got = out.sections[0]!.items;
    expect(got[10]!.meta).toEqual({ pmid: "10", rcr: 1.5, iciteCheckedAt: NOW });
    expect(got[199]!.meta).toEqual({ pmid: "199", iciteCheckedAt: NOW });
    // The 201st work sat in the second batch, never launched → untouched.
    expect(got[200]).toBe(cv.sections[0]!.items[200]);
    expect(logger.info).toHaveBeenCalledWith("enrich.pass_budget_exhausted", {
      pass: "icite.batches",
      budgetMs: ENRICH_PASS_BUDGET_MS,
      examined: 1,
      deferred: 1,
    });
  });
});
