/** Builds a CV from the open sources, without touching the database's `Cv` rows:
 *  shared by the owner sync (`sync.ts`) and the anonymous preview. */
import { randomUUID } from "node:crypto";
import { recordInstitutions } from "@/lib/cv/listed";
import { logger } from "@/lib/log";
import { getEnv } from "@/lib/env";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { attachDataciteLinks } from "@/lib/canonical/dataLinks";
import {
  canonicalizeInstitutions,
  createEuropePmcLookup,
  createOpenCitationsCounts,
  crossrefTargetDois,
  enrichCvWithAbstracts,
  enrichCvWithCreditRoles,
  enrichCvWithCrossref,
  enrichCvWithDataLinks,
  enrichCvWithForrtReplications,
  enrichCvWithIcite,
  enrichCvWithOpenCitations,
  enrichCvWithRetractions,
  enrichCvWithSupervision,
  enrichCvWithSciety,
  enrichCvWithSoftwareHeritage,
  openCitationsDois,
  withRorProvenance,
} from "@/lib/canonical/enrich";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { fetchJournalNamesByIssn, fetchWorksByAuthorIds } from "@/lib/openalex/client";
import { resolveAuthorByOrcid } from "@/lib/openalex/resolveAuthor";
import { normalizeOrcid } from "@/lib/openalex/types";
import { discoverOrcidOnlyWorks } from "@/lib/cv/orcidDiscovery";
import { annotateDuplicatesWithRelations } from "@/lib/cv/duplicateRelations";
import {
  fetchOrcidDistinctions,
  fetchOrcidEducation,
  fetchOrcidFundings,
  fetchOrcidInvitedPositions,
  fetchOrcidPatents,
  fetchOrcidPeerReviews,
  fetchOrcidPositions,
  fetchOrcidService,
  fetchOrcidWorks,
  fetchOrcidWorkTypes,
} from "@/lib/orcid/client";
import { fetchDataciteOutputs, type DataciteOutput, type LateAnswers } from "@/lib/datacite/client";
import { fetchEditorialRoleCandidates, fetchEditorialRoles } from "@/lib/oep/client";
import { fetchOpenaireOutputs } from "@/lib/openaire/client";
import { fetchDblpConferencePapers } from "@/lib/dblp/client";
import { relationCandidateDois } from "@/lib/canonical/duplicates";
import { createCrossrefLookup } from "@/lib/crossref/works";
import { createListSlots } from "@/lib/crossref/listSlots";
import { fetchCrossrefByOrcid, type CrossrefByOrcid } from "@/lib/crossref/client";
import { CROSSREF_UPDATE_WAIT_MS, waitAtMost } from "@/lib/crossref/wait";
import { fetchWikidataIdentity } from "@/lib/wikidata/client";
import { fetchUkriGrants } from "@/lib/ukri/client";
import { fetchNihGrants } from "@/lib/nih/client";
import { fetchNsfGrants } from "@/lib/nsf/client";
import { fetchClinicalTrials } from "@/lib/clinicaltrials/client";
import { fetchCtisTrials } from "@/lib/ctis/client";
import { fetchIctrpTrials } from "@/lib/ictrp/client";
import { fetchEpoPatents } from "@/lib/epo/client";
import { computeSyncReport, type SyncReport } from "./syncReport";
import { applyHoldForReview } from "./holdForReview";
import { MAX_TOTAL_CV_ITEMS, capCvItems } from "@/lib/cv/cvSize";
import { followDepositsInViews } from "@/lib/cv/depositViews";
import { holdsItemsFrom, keepItemsOfFailedSources, type KeptSource } from "@/lib/cv/keepOnFailure";

/** What a sync returns: the rebuilt document plus its "what changed" report. */
export interface SyncResult {
  cv: CanonicalCv;
  report: SyncReport;
}

/** A single live progress tick: one source settled with `count` items. */
export interface SourceProgress {
  source: string;
  count: number;
}

interface BuildCvInput {
  orcid: string;
  fallbackName?: string;
  /** Prior document whose curation + display choices are preserved across the
   *  rebuild. Null on a first build and on the anonymous no-login preview. */
  previous?: CanonicalCv | null;
  /** Stable CV id to assign; defaults to a fresh UUID. The preview path has no
   *  persisted row, so it lets this default. */
  id?: string;
  /** Optional live progress sink, called the moment each source's fetch settles
   *  (in resolution order) — drives the streaming "searching open sources" view.
   *  Fires for the counted array sources only, never the author-resolve /
   *  Wikidata-identity prerequisites. */
  onProgress?: (event: SourceProgress) => void;
  /** Where a DataCite answer that comes too late is kept for the next sync. The owner's
   *  sync gives one; the preview stores nothing and gives none. */
  lateDatacite?: LateAnswers;
}

/** Every DOI the Crossref passes of a build will ask about. */
function crossrefDoisOf(cv: CanonicalCv): string[] {
  return [...crossrefTargetDois(cv), ...relationCandidateDois(cv)];
}

/**
 * Resolve OpenAlex author id(s) from the ORCID iD, pull every source, (re)build
 * the canonical object — preserving prior curation + display choices — enrich it,
 * and compute a {@link SyncReport} of what changed. Pure of the database (no reads
 * or writes): shared by {@link syncCvForUser} (which loads `previous` and persists
 * the result) and the no-login preview (which passes no `previous` and never
 * persists). Every client fails soft, so a build never throws on an upstream hiccup.
 */
export async function buildCvFromOrcid(input: BuildCvInput): Promise<SyncResult> {
  const {
    orcid,
    fallbackName,
    previous = null,
    id = randomUUID(),
    onProgress,
    lateDatacite,
  } = input;
  const now = new Date().toISOString();
  const startedAt = Date.now();

  // Per-source fetch durations. Every client fails SOFT (an upstream hiccup
  // yields [], never a throw), so a wall-clock spike or a zero count in the
  // report is the only observable trace of a struggling source.
  const timingsMs: Record<string, number> = {};
  const timed = <T>(key: string, p: Promise<T>): Promise<T> => {
    const t0 = Date.now();
    const done = p.finally(() => {
      timingsMs[key] = Math.round(Date.now() - t0);
    });
    if (onProgress) {
      // Live per-source tick the moment a fetch settles — drives the streaming
      // "searching open sources" view. Array sources only: the author-resolve
      // prerequisite and the Wikidata identity fetch aren't user-facing sources.
      // Observer-only side chain; it never changes `done` (still `p.finally(…)`).
      done
        .then((v) => {
          if (Array.isArray(v)) onProgress({ source: key, count: v.length });
        })
        /* v8 ignore next -- every client fails soft, so this observer chain never
           rejects; the caller's Promise.all owns any real rejection. */
        .catch(() => {});
    }
    return done;
  };

  // The sources that did not answer: what the previous document held from them is
  // kept, not read as withdrawn.
  const unanswered = new Set<KeptSource>();
  const didNotAnswer = (source: KeptSource) => (): void => {
    unanswered.add(source);
  };

  const resolved = await timed("openalex.resolveAuthor", resolveAuthorByOrcid(orcid));
  const mailto = getEnv().OPENALEX_MAILTO;

  // Fetch the ORCID `/works` endpoint ONCE per sync and share the parsed payload
  // across its three consumers (work TYPES, self-asserted PATENTS, and the
  // discovery DOI diff below). Route Handlers don't get Next's fetch memoization,
  // so without this each consumer would hit ORCID's polite pool for the identical
  // endpoint. Started here (needs only the iD) so it runs concurrently with the
  // rest of the fan-out; fails soft to `null`.
  const orcidWorksPromise = timed(
    "orcid.works",
    // The patents are the items this payload is the only source of.
    fetchOrcidWorks(orcid, didNotAnswer("orcid.patents")),
  );

  // The two answers the second wave needs. Held as promises so that wave starts
  // when THEY settle, not when the slowest source of the first one does.
  const worksPromise = timed(
    "openalex.works",
    resolved ? fetchWorksByAuthorIds(resolved.authorIds) : Promise.resolve([]),
  );
  const employmentsPromise = timed(
    "orcid.positions",
    fetchOrcidPositions(orcid, didNotAnswer("orcid.positions")),
  );

  const openairePromise = timed("openaire", fetchOpenaireOutputs(orcid, didNotAnswer("openaire")));
  const dblpPromise = timed("dblp", fetchDblpConferencePapers(orcid, didNotAnswer("dblp")));
  // ORCID self-asserted work TYPES (DOI → type) — refine section placement so
  // posters/talks/datasets aren't mis-filed as preprints. Parses the shared
  // /works payload (fetched once above), not a fresh request.
  const workTypesPromise = timed(
    "orcid.workTypes",
    orcidWorksPromise.then((w) => fetchOrcidWorkTypes(orcid, w)),
  );

  // DataCite is awaited on its own: its search can take half a minute when every
  // other source takes a few seconds, and what does not need it goes ahead meanwhile.
  // A CV that holds entries from it keeps them without an answer, so it waits less, and
  // what comes after that serves the next sync.
  let dataciteSoFar: DataciteOutput[] = [];
  const dataciteOutputsPromise = timed(
    "datacite",
    fetchDataciteOutputs(orcid, didNotAnswer("datacite"), {
      late: holdsItemsFrom(previous, "datacite") ? lateDatacite : undefined,
    }),
  ).then((outputs) => (dataciteSoFar = outputs));

  // What Crossref holds against the iD takes seconds and names none of the works, so what
  // is asked about the works does not wait for it. One query brings both kinds.
  // An update keeps what Crossref said before, so it waits less for either. The query holds
  // its slot until it is answered, waited for or not.
  const crossrefWaitMs = previous ? CROSSREF_UPDATE_WAIT_MS : undefined;
  const crossrefSlots = createListSlots();
  const noCrossrefLists = (): void => {
    didNotAnswer("crossref.grants")();
    didNotAnswer("crossref.reviews")();
  };
  const crossrefByOrcid = waitAtMost<CrossrefByOrcid>(
    crossrefSlots(() => fetchCrossrefByOrcid(orcid, mailto, noCrossrefLists)),
    crossrefWaitMs,
    () => {
      noCrossrefLists();
      return { grants: [], reviews: [] };
    },
  );
  const crossrefLists = Promise.all([
    timed(
      "crossref.grants",
      crossrefByOrcid.then((found) => found.grants),
    ),
    timed(
      "crossref.reviews",
      crossrefByOrcid.then((found) => found.reviews),
    ),
  ]);

  // The owner's Wikidata identity for the public page. No pass reads it, so it is only
  // awaited once they are done.
  const wikidataPromise = timed("wikidata", fetchWikidataIdentity(orcid));

  const firstWave = Promise.all([
    worksPromise,
    timed("oep", fetchEditorialRoles(orcid)),
    employmentsPromise,
    timed("orcid.fundings", fetchOrcidFundings(orcid, didNotAnswer("orcid.fundings"))),
    timed("orcid.invited", fetchOrcidInvitedPositions(orcid, didNotAnswer("orcid.invited"))),
    timed("orcid.education", fetchOrcidEducation(orcid, didNotAnswer("orcid.education"))),
    timed("orcid.distinctions", fetchOrcidDistinctions(orcid, didNotAnswer("orcid.distinctions"))),
    timed("orcid.service", fetchOrcidService(orcid, didNotAnswer("orcid.service"))),
    timed("orcid.peerReviews", fetchOrcidPeerReviews(orcid, didNotAnswer("orcid.peerReviews"))),
    // ORCID-matched supplements (auto-included): datasets/software, conference
    // papers.
    openairePromise,
    dblpPromise,
    workTypesPromise,
    // The owner's self-asserted patents on their ORCID record — identifier-matched
    // (their own iD), so AUTO-INCLUDED (unlike the EPO name-matched candidates
    // below). Parses the same shared /works payload.
    timed(
      "orcid.patents",
      orcidWorksPromise.then((w) => fetchOrcidPatents(orcid, w)),
    ),
  ]);

  const secondWave = Promise.all([worksPromise, employmentsPromise]).then(
    ([works, employments]) => {
      // Registries with NO ORCID (national funders + trial registries) are matched by
      // NAME + organization, so their results are REVIEW CANDIDATES. Orgs come from
      // OpenAlex affiliations + ORCID employments (a clinician's hospital is often in
      // ORCID but not OpenAlex). Every client fails soft and early-returns without
      // orgs, so this is safe even when the name/org set is empty.
      const displayName = resolved?.displayName || fallbackName || "";
      const matchOrgs = [
        ...new Set(
          [
            ...(resolved?.affiliations ?? []).map((a) => a.institution),
            ...employments.map((e) => e.organization),
          ].filter((o): o is string => Boolean(o)),
        ),
      ];
      return Promise.all([
        timed("clinicaltrials", fetchClinicalTrials(displayName, matchOrgs)),
        timed("ctis", fetchCtisTrials(displayName, matchOrgs)),
        timed("ictrp", fetchIctrpTrials(displayName, matchOrgs)),
        timed("ukri", fetchUkriGrants(displayName, matchOrgs)),
        timed("nih", fetchNihGrants(displayName, matchOrgs)),
        timed("nsf", fetchNsfGrants(displayName, matchOrgs)),
        timed("epo", fetchEpoPatents(displayName, matchOrgs)),
        // Works the user lists in ORCID that OpenAlex didn't attribute to their
        // author profile — surfaced as hidden review candidates. Reuses the shared
        // /works payload (its DOI diff), so it adds no extra ORCID request. Only
        // genuinely-new DOIs are fetched (already-known ones are carried over by the
        // build), so a steady-state re-sync issues no extra OpenAlex calls.
        timed(
          "orcid.discovery",
          orcidWorksPromise.then((w) =>
            discoverOrcidOnlyWorks({ orcid, openAlexWorks: works, previous, orcidWorks: w }),
          ),
        ),
        // OEP editorships attributed by inference rather than by a printed ORCID —
        // an ORCID propagated from another row of the same unambiguous name, or an
        // OpenAlex author ID resolved from name+institution. Keyed on the author IDs
        // already resolved above, so no name string reaches the query.
        timed(
          "oep.candidates",
          fetchEditorialRoleCandidates({ orcid, authorIds: resolved?.authorIds ?? [] }),
        ),
      ]);
    },
  );

  const owner = {
    id,
    resolved: resolved ?? {
      orcid: normalizeOrcid(orcid),
      authorIds: [],
      displayName: fallbackName ?? "",
    },
    now,
    previous,
  };

  // Every per-work question the Crossref passes below ask is put to Crossref once for
  // all of them, through this lookup, which requests no DOI twice.
  const crossref = createCrossrefLookup(mailto, crossrefSlots, { waitMs: crossrefWaitMs });
  const openCitations = createOpenCitationsCounts();
  const europePmc = createEuropePmcLookup();
  // All three are asked as soon as the works are known, for a draft whose only use is to name
  // them. The document is built below, from every source, and asks about the rest.
  const early = Promise.all([worksPromise, openairePromise, dblpPromise, workTypesPromise]).then(
    ([works, openaireOutputs, dblpConferencePapers, orcidWorkTypes]) => {
      const draft = buildCanonicalCv({
        ...owner,
        works,
        openaireOutputs,
        dblpConferencePapers,
        orcidWorkTypes,
        dataciteOutputs: dataciteSoFar,
      });
      return {
        crossref: timed("early.crossrefWorks", crossref.load(crossrefDoisOf(draft))),
        openCitations: timed("early.opencitations", openCitations.ask(openCitationsDois(draft))),
        europePmc: timed("early.dataLinks", europePmc.ask(draft)),
      };
    },
  );
  // What fails here fails the build below too, which reports it.
  early.catch(() => undefined);

  const [
    [
      works,
      editorialRoles,
      employments,
      fundings,
      invitedPositions,
      education,
      distinctions,
      service,
      peerReviews,
      openaireOutputs,
      dblpConferencePapers,
      orcidWorkTypes,
      orcidPatents,
    ],
    [
      ctgovTrials,
      ctisTrials,
      ictrpTrials,
      ukriGrants,
      nihGrants,
      nsfGrants,
      epoPatents,
      orcidDiscoveredWorks,
      editorialRoleCandidates,
    ],
    [crossrefGrants, crossrefPeerReviews],
  ] = await Promise.all([firstWave, secondWave, crossrefLists]);

  // Peer reviews carry the journal ISSN but not its name (ORCID records the
  // publisher/Publons org). Resolve ISSNs → journal names so the section reads
  // by journal, not by publisher. Best-effort: unresolved ISSNs keep the
  // publisher fallback.
  const prIssns = peerReviews.map((p) => p.issn).filter((x): x is string => Boolean(x));
  let resolvedPeerReviews = peerReviews;
  if (prIssns.length > 0) {
    const names = await fetchJournalNamesByIssn(prIssns);
    // Immutable remap — never mutate the array returned by the ORCID client
    // (the project-wide immutability invariant; a future cached/shared client
    // result would otherwise be corrupted in place).
    resolvedPeerReviews = peerReviews.map((pr) =>
      pr.issn ? { ...pr, journal: names.get(pr.issn) ?? pr.journal } : pr,
    );
  }

  // ROR: canonicalize free-text institution names BEFORE building so the same
  // institution from ORCID and OpenAlex de-duplicates and renders consistently.
  const {
    result: inst,
    used: usedRor,
    orgs: rorOrgs,
  } = await canonicalizeInstitutions({
    employments,
    education,
    distinctions,
    service,
    invitedPositions,
    affiliations: resolved?.affiliations ?? [],
  });
  // ROR's own name for every matched institution → the `Institution` table, the
  // only source of a public institution name (pages, sitemap, ListSets). Fail-soft.
  await recordInstitutions(rorOrgs);

  const dataciteOutputs = await dataciteOutputsPromise;
  const built = buildCanonicalCv({
    ...owner,
    resolved: resolved ? { ...resolved, affiliations: inst.affiliations } : owner.resolved,
    works,
    orcidDiscoveredWorks,
    orcidWorkTypes,
    // Scraped ORCID matches (auto-included) + inferred matches (review
    // candidates); buildEditorialSection drops a candidate that duplicates one.
    editorialRoles: [...editorialRoles, ...editorialRoleCandidates],
    employments: inst.employments,
    fundings,
    invitedPositions: inst.invitedPositions,
    education: inst.education,
    distinctions: inst.distinctions,
    service: inst.service,
    peerReviews: resolvedPeerReviews,
    dataciteOutputs,
    dataciteAnswered: !unanswered.has("datacite"),
    openaireOutputs,
    dblpConferencePapers,
    crossrefGrants,
    crossrefPeerReviews,
    nationalGrants: [...ukriGrants, ...nihGrants, ...nsfGrants],
    clinicalTrials: [...ctgovTrials, ...ctisTrials, ...ictrpTrials],
    // ORCID self-asserted patents (auto-included) + EPO name-matched candidates
    // (review); buildPatentsSection drops an EPO hit that duplicates an ORCID one.
    patents: [...orcidPatents, ...epoPatents],
  });

  const settled = keepItemsOfFailedSources(built, previous, unanswered, dataciteOutputs);
  let cv = followDepositsInViews(settled, previous, dataciteOutputs);
  if (unanswered.size > 0) logger.warn("cv.sources_unanswered", { sources: [...unanswered] });
  if (usedRor) cv = withRorProvenance(cv);

  // What the CV's sources were before the passes below: Wikidata is listed after these.
  const builtSources = cv.provenance.sources;

  // Each Crossref pass below reads its fields from the records loaded here. The
  // passes that ask someone else, and change nothing this load or a later pass
  // depends on, run meanwhile. Neither load rejects (an outage loads nothing).
  // The second load follows the early one, never beside it, so that their requests for
  // single records do not add up.
  const asked = await early;
  const crossrefDois = crossrefDoisOf(cv);
  const crossrefLoaded = timed(
    "enrich.crossrefWorks",
    asked.crossref.then(() => crossref.load(crossrefDois)),
  );
  // Europe PMC's half of the data links needs nothing from Crossref, and no pass before
  // the one that reads it moves an item. It too is asked after its early call, not beside.
  const document = cv;
  const europePmcAnswers = timed(
    "enrich.dataLinks",
    asked.europePmc.then(() => europePmc.ask(document)),
  );

  // FORRT / FReD: fold replication evidence onto works (DOI-matched, auto-included).
  // Bounded + fails soft; DORMANT (no-op) until `npm run forrt:import` is run.
  cv = await timed("enrich.forrt", enrichCvWithForrtReplications(cv));
  // Items this pass actually touched, for the provenance summary (sourceCounts
  // below) — the enrichment above doesn't return a count of its own.
  const forrtEnrichedCount = cv.sections.reduce(
    (n, section) =>
      n + section.items.filter((item) => item.meta.replications || item.meta.replicationOf).length,
    0,
  );

  // OpenCitations: independent citation counts alongside OpenAlex's own
  // (multi-source honesty, not a replacement). Bounded + fails soft.
  const withReplications = cv;
  cv = await timed(
    "enrich.opencitations",
    asked.openCitations.then(() => enrichCvWithOpenCitations(withReplications, now, openCitations)),
  );

  // Software Heritage: archival status (SWHID) for software items whose source
  // repository was identified. Bounded + fails soft (404 = not archived).
  cv = await timed("enrich.softwareheritage", enrichCvWithSoftwareHeritage(cv, now));

  // Sciety: aggregated public evaluations of preprints. Bounded + fails soft
  // (404 = no evaluations recorded).
  cv = await timed("enrich.sciety", enrichCvWithSciety(cv, now));

  await crossrefLoaded;

  // Crossref: fill bibliographic gaps (journal, volume/issue, pages) on works
  // that have a DOI but incomplete OpenAlex metadata. Bounded + fails soft.
  cv = await timed("enrich.crossref", enrichCvWithCrossref(cv, crossref, previous));

  // Crossref: fill MISSING abstracts (OpenAlex carries none for many works), so the
  // public page's expandable abstract appears on more entries. Bounded + fails soft;
  // a filled abstract persists across re-sync (build.ts), so it isn't re-fetched.
  cv = await timed("enrich.abstracts", enrichCvWithAbstracts(cv, crossref));

  // Supervision records (owner-entered, carried over by the build): gap-fill a
  // thesis DOI's title/year from Crossref → DataCite and the institution's ROR id.
  // Bounded + fails soft; filled fields persist, so they aren't re-fetched.
  cv = await timed("enrich.supervision", enrichCvWithSupervision(cv, getEnv().OPENALEX_MAILTO));

  // Open data / code links per work: the owner's own DataCite deposits that declare
  // the paper they supplement (pure, from the already-fetched records), then Europe
  // PMC data links + Crossref supplement relations (network, bounded + fail-soft).
  // Before iCite so a PMID Europe PMC back-fills can feed the RCR lookup.
  cv = attachDataciteLinks(cv, dataciteOutputs);
  cv = await enrichCvWithDataLinks(cv, crossref, now, europePmcAnswers);

  // NIH iCite: fold the Relative Citation Ratio onto works with a PMID (opt-in
  // biomedical field-normalized metric). Bounded + fails soft.
  cv = await timed("enrich.icite", enrichCvWithIcite(cv, now));

  // Crossref / Retraction Watch: flag retracted works (research-integrity signal).
  // Bounded + fails soft.
  cv = await timed("enrich.retractions", enrichCvWithRetractions(cv, crossref, now));

  // Crossref: the owner's CRediT contribution roles from the publisher's deposit
  // (owner matched by ORCID on the contributor list). Bounded + fails soft; a
  // self-declared set is never overwritten.
  cv = await timed("enrich.credit", enrichCvWithCreditRoles(cv, cv.owner.orcid, crossref));

  // Upgrade duplicate hints with Crossref's publisher-asserted preprint↔published
  // relationships (the build already ran the identifier + heuristic tiers). The
  // lookup is targeted at ambiguous pairs only and fails soft.
  cv = await timed("enrich.duplicates", annotateDuplicatesWithRelations(cv, crossref, previous));

  // Wikidata is an OWNER-LEVEL identity enrichment (sameAs links for the public
  // page's schema.org graph), not a CV item — store it on the owner and record
  // it as a provenance source (like ROR). Preserve the prior values when a
  // re-sync's Wikidata fetch fails, so a transient miss never drops the links.
  const wikidataIdentity = await wikidataPromise;
  const wikidataUri = wikidataIdentity?.wikidataUri ?? previous?.owner.wikidataUri;
  const wikidataSameAs = wikidataIdentity?.sameAs ?? previous?.owner.wikidataSameAs;
  if (wikidataUri || (wikidataSameAs && wikidataSameAs.length > 0)) {
    cv = {
      ...cv,
      owner: { ...cv.owner, wikidataUri, wikidataSameAs },
      provenance: {
        ...cv.provenance,
        sources: [...new Set([...builtSources, "wikidata" as const, ...cv.provenance.sources])],
      },
    };
  }

  // "Review new works before they appear" (display.holdNewForReview): hold each
  // newly-found own work back as a review candidate instead of auto-including it.
  // After all enrichment so review flags are settled; before the report so held
  // works count as review candidates, not silent auto-applies. No-op by default and
  // on the first sync (no `previous`).
  cv = applyHoldForReview(cv, previous);

  // Defence-in-depth: never persist a document above the public-render item cap.
  // saveCvForUser enforces this for user saves; the sync/resync path writes via
  // upsert directly, so cap here too — trimming (fail-soft), never failing. A
  // real synced CV is far below the cap (bounded by the ~5k OpenAlex fetch cap).
  cv = capCvItems(cv, MAX_TOTAL_CV_ITEMS);

  // Items each source contributed to THIS build. A zero from a normally-rich
  // source is the user-visible trace of a silent fail-soft (the clients log the
  // error server-side but deliver an empty array).
  const sourceCounts: Record<string, number> = {
    openalex: works.length,
    "orcid.positions": employments.length,
    "orcid.fundings": fundings.length,
    "orcid.invited": invitedPositions.length,
    "orcid.education": education.length,
    "orcid.distinctions": distinctions.length,
    "orcid.service": service.length,
    "orcid.peerReviews": peerReviews.length,
    "orcid.discovery": orcidDiscoveredWorks.length,
    oep: editorialRoles.length,
    "oep.candidates": editorialRoleCandidates.length,
    datacite: dataciteOutputs.length,
    openaire: openaireOutputs.length,
    dblp: dblpConferencePapers.length,
    "crossref.grants": crossrefGrants.length,
    "crossref.reviews": crossrefPeerReviews.length,
    clinicaltrials: ctgovTrials.length,
    ctis: ctisTrials.length,
    ictrp: ictrpTrials.length,
    ukri: ukriGrants.length,
    nih: nihGrants.length,
    nsf: nsfGrants.length,
    forrt: forrtEnrichedCount,
    epo: epoPatents.length,
    "orcid.patents": orcidPatents.length,
  };

  const report = computeSyncReport(previous, cv, { syncedAt: now, sourceCounts, timingsMs });

  // Build-performance + outcome observability (one structured line per build,
  // whether it backs an authenticated sync or an anonymous no-login preview).
  logger.info("cv.build.completed", {
    ms: Date.now() - startedAt,
    added: report.addedTotal,
    removed: report.removedTotal,
    reviewCandidates: report.reviewCandidates,
    initial: report.initial,
    timingsMs,
    sourceCounts,
  });

  return { cv, report };
}
