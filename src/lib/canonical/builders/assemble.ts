/** The build itself: routes works, builds each section, carries the previous curation over. */

import {
  CANONICAL_SCHEMA_VERSION,
  CanonicalCvSchema,
  DEFAULT_SECTION_ORDER,
  DisplayChoicesSchema,
  isHidden,
  type CanonicalCv,
  type CvItem,
  type CvSection,
} from "../schema";
import { annotateDuplicates, normDoi } from "../duplicates";
import { annotateMisattribution } from "../misattribution";
import { nameVariants } from "../nameVariants";
import { isSoftwareItem } from "../softwareItem";
import { moveExclusions, moveSectionViewState } from "../moveSectionViewState";
import { computeDerivedMetrics } from "@/lib/openalex/deriveMetrics";
import { isDefaultSectionTitle, isLegacyDatasetsTitle, sectionTitle } from "@/lib/i18n";
import { workToCsl } from "@/lib/openalex/toCsl";
import type { CslItem } from "@/types/csl";
import { normalizeOrcid, shortId, type OpenAlexWork } from "@/lib/openalex/types";
import type { BuildArgs } from "./args";
import {
  previousManualItems,
  isUntouchedCandidate,
  carryOverUserItems,
  mergeSection,
} from "./carryOver";
import { reindexAsBefore, itemDois } from "./entryItem";
import {
  depositParentDois,
  extendsDepositDoi,
  buildDepositEntries,
  collectDatasetDepositDois,
  supersededBy,
} from "./deposits";
import { isDepositOnShow, keepOnShow, stillOnShow, withoutLeftovers } from "./depositPlace";
import { buildConferenceSection } from "./conference";
import { buildPositionsSection, buildOrcidEntrySection } from "./positions";
import { buildPeerReviewSection } from "./peerReview";
import { indexFundersByAward, buildGrantsSection } from "./grants";
import { buildEditorialSection } from "./editorial";
import { buildClinicalTrialsSection } from "./clinicalTrials";
import { buildPatentsSection } from "./patents";
import {
  isPreprint,
  orcidTypeClass,
  isFigshareDoi,
  isFigshareOrSupplement,
  isPreregistration,
  openalexTypeClass,
} from "./workRouting";
import { makeSelfMatcher } from "./authorship";
import { computeResearchAreas, buildCareerContext } from "./ownerContext";
import { dedupeWorks, byRecency, buildWorkCvItem } from "./workItem";

const PUBLICATIONS_SECTION_ID = "publications";

export function buildCanonicalCv(args: BuildArgs): CanonicalCv {
  const { id, resolved, now } = args;
  const previous = args.previous && withoutLeftovers(args.previous);
  const { matches, basisFor } = makeSelfMatcher(resolved);
  const ownerOrcid = normalizeOrcid(resolved.orcid);
  // Drop every figshare-hosted work + non-figshare publisher supplement up front — they
  // are never a CV output of their own (a genuine figshare dataset still arrives via the
  // DataCite path), so they never become items in any section.
  const works = dedupeWorks(args.works)
    .filter((w) => !isFigshareOrSupplement(w))
    .sort(byRecency);
  // The owner's own OpenAlex work ids in this sync (the identifier-attributed pull
  // only — never the unconfirmed ORCID-discovered candidates), for self-reference
  // counting on every built work.
  const ownWorkIds: ReadonlySet<string> = new Set(works.map((w) => shortId(w.id)));

  // Preserve prior per-item curation (included flag) and ordering on re-sync.
  const prevItems = new Map<string, CvItem>();
  // Secondary index by DOI: OpenAlex occasionally changes a work's primary id
  // (merges/splits). Anchoring on DOI too means a hidden / "not mine" decision
  // survives id churn — a resurrected "not mine" would both mis-display the CV
  // and corrupt the disambiguation dataset.
  const prevByDoi = new Map<string, CvItem>();
  for (const s of previous?.sections ?? []) {
    for (const it of s.items) {
      prevItems.set(it.id, it);
      const doi = it.csl?.DOI ?? it.meta.doi;
      if (doi) {
        const key = doi.toLowerCase();
        const existing = prevByDoi.get(key);
        // When the same DOI appears in two prior sections, keep the entry with
        // the stronger curation signal (hidden / "not mine") so the DOI-index
        // fallback can never silently drop a hide/disambiguation decision.
        if (!existing || (isHidden(it) && !isHidden(existing))) prevByDoi.set(key, it);
      }
    }
  }
  // New works are appended AFTER everything the user already curated (newest
  // first, since `works` is recency-sorted) so a re-sync never reshuffles their
  // existing arrangement.
  const prevOrders = [...prevItems.values()].map((it) => it.order);
  const maxPrevOrder = prevOrders.length > 0 ? Math.max(...prevOrders) : -1;
  let newItemRank = 0;

  const matcher = { matches, basisFor };
  const orcidWorkTypes = args.orcidWorkTypes ?? {};
  /** ORCID-asserted routing class for a work, matched by DOI (bare, lower-cased)
   *  — or undefined when ORCID carries no usable signal for it. */
  const orcidClassFor = (csl: CslItem) =>
    csl.DOI ? orcidTypeClass(orcidWorkTypes[csl.DOI.toLowerCase()]) : undefined;
  // Per-item routing buckets (by csl.id). `preprintIds` keeps existing behaviour
  // (OpenAlex `isPreprint` heuristic) as the FALLBACK; the ORCID class, when
  // present, overrides it: a publication is rescued out of Preprints, a preprint
  // stays, and a non-publication output is pulled into "Other Research Outputs".
  const preprintIds = new Set<string>();
  const otherOutputIds = new Set<string>();
  const datasetWorkIds = new Set<string>();
  const softwareWorkIds = new Set<string>();
  const preregistrationIds = new Set<string>();
  /** Route one work item by ORCID class (over OpenAlex's `isPreprint`) and return
   *  the matching `peerReviewedOverride` to pass to {@link buildWorkCvItem}. */
  const routeWork = (work: OpenAlexWork, csl: CslItem): { peerReviewedOverride?: boolean } => {
    // A study pre-registration is its own output type — routed to Pre-registrations
    // ahead of any ORCID/OpenAlex class, which only ever type it as a generic
    // `other`/document and would otherwise bury it in Other Research Outputs.
    if (isPreregistration(work)) {
      preregistrationIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    const cls = orcidClassFor(csl);
    if (cls === "publication") {
      // journal-article / conference-paper are peer-reviewed; other publication
      // types keep the source heuristic (book chapters, reports, theses, …).
      const t = orcidWorkTypes[csl.DOI!.toLowerCase()];
      const peer = t === "journal-article" || t === "conference-paper" ? true : undefined;
      return { peerReviewedOverride: peer };
    }
    if (cls === "preprint") {
      preprintIds.add(csl.id);
      return {};
    }
    if (cls === "dataset") {
      datasetWorkIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    if (cls === "software") {
      softwareWorkIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    if (cls === "other-output") {
      otherOutputIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    // No ORCID signal → OpenAlex's own `type` still routes a non-article output:
    // a `dataset` (e.g. a CRAN package) into Datasets, a DataCite-typed software
    // deposit into Software, a repository `other` / supplementary materials into
    // Other Research Outputs; otherwise the `isPreprint` heuristic decides the split.
    const oaCls = openalexTypeClass(work);
    if (oaCls === "dataset") {
      datasetWorkIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    if (oaCls === "software") {
      softwareWorkIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    if (oaCls === "other-output") {
      otherOutputIds.add(csl.id);
      return { peerReviewedOverride: false };
    }
    if (isPreprint(work)) preprintIds.add(csl.id);
    return {};
  };
  const items: CvItem[] = works.map((work) => {
    const csl = workToCsl(work);
    const { peerReviewedOverride } = routeWork(work, csl);
    // Match by id, else by DOI (id churn) to preserve hide / "not mine" decisions.
    // When the prior item was an ORCID-discovered candidate, its curation
    // (incl. an un-confirmed hidden state) is preserved like any other — a re-sync
    // never resurfaces a hidden work. Its "orcid-doi" review flag is naturally
    // dropped here (recomputed for a now-attributed work).
    const prev =
      prevItems.get(csl.id) ?? (csl.DOI ? prevByDoi.get(csl.DOI.toLowerCase()) : undefined);
    return buildWorkCvItem(work, matcher, ownerOrcid, now, {
      csl,
      prev,
      order: maxPrevOrder + 1 + newItemRank++,
      defaultIncluded: true,
      peerReviewedOverride,
      ownWorkIds,
    });
  });

  // The OpenAlex-attributed set fetched THIS sync (by id + DOI). Used to supersede
  // carried claim/manual/discovered items, and to drop a discovered candidate the
  // primary pull already returned.
  const fetchedIds = new Set(items.map((it) => it.id));
  const fetchedDois = new Set(
    items.map((it) => it.csl?.DOI?.toLowerCase()).filter((d): d is string => Boolean(d)),
  );

  // ORCID-discovered review candidates: works the user lists in ORCID that the
  // author-id pull missed (resolved back via OpenAlex by DOI). Added hidden, with
  // a "orcid-doi" review flag. Skip any the primary pull already returned
  // (attributed → it wins) or that the CV already has (carried over below, so
  // never built twice). Identifiers/metadata only — never a name-string match.
  const discovered: CvItem[] = [];
  const seenDiscoveredDois = new Set<string>();
  for (const work of dedupeWorks(args.orcidDiscoveredWorks ?? [])) {
    if (isFigshareOrSupplement(work)) continue; // figshare + supplements never surface
    const csl = workToCsl(work);
    const doiKey = csl.DOI?.toLowerCase();
    if (fetchedIds.has(csl.id) || (doiKey && fetchedDois.has(doiKey))) continue;
    if (prevItems.has(csl.id) || (doiKey && prevByDoi.has(doiKey))) continue;
    // Two discovered works can share a DOI (OpenAlex duplicate records); keep one.
    if (doiKey && seenDiscoveredDois.has(doiKey)) continue;
    if (doiKey) seenDiscoveredDois.add(doiKey);
    // Route by ORCID class exactly like the primary pull. The candidate STAYS a
    // hidden review candidate (`defaultIncluded:false`, `orcid-doi` flag) whatever
    // section it lands in — routing only changes its bucket, never its state.
    const { peerReviewedOverride } = routeWork(work, csl);
    discovered.push(
      buildWorkCvItem(work, matcher, ownerOrcid, now, {
        csl,
        order: maxPrevOrder + 1 + newItemRank++,
        defaultIncluded: false,
        reviewFlagOverride: "orcid-doi",
        peerReviewedOverride,
        ownWorkIds,
      }),
    );
  }

  // Normalize order to a clean 0..n sequence (respecting any preserved order).
  const ordered = [...items, ...discovered]
    .sort((a, b) => a.order - b.order)
    .map((it, i) => ({ ...it, order: i }));

  // Build the Datasets/Software (DataCite/OpenAIRE) entries + the Conference (DBLP)
  // section FIRST, so their item DOIs are known before the works split: an ORCID
  // "other-output" work whose DOI is already one of these is DROPPED rather than
  // double-listed in "Other Research Outputs".
  // Manual items are NOT pulled in here: the final `datasets` / `software` sections
  // (assembled after the works split) merge these entries with OpenAlex-identified
  // dataset/software works, and carryOverUserItems handles manual/claimed
  // carry-over once per combined section.
  // figshare is excluded from the CV entirely (maintainer directive): drop figshare
  // deposits from the DataCite/OpenAIRE feed too, so none surfaces in Datasets or
  // Software (the OpenAlex works path already dropped figshare above). A genuine
  // figshare dataset is sacrificed along with the publisher junk — that trade-off is
  // the point.
  const dataciteOutputs = (args.dataciteOutputs ?? []).filter((o) => !isFigshareDoi(o.doi));
  const openaireOutputs = (args.openaireOutputs ?? []).filter((o) => !isFigshareDoi(o.doi));
  const dataciteAnswered = args.dataciteAnswered ?? false;
  const listedDeposits = keepOnShow(
    buildDepositEntries(
      dataciteOutputs,
      openaireOutputs,
      prevItems,
      now,
      ownerOrcid,
      dataciteAnswered,
    ),
    previous,
  );
  const depositEntries = [
    ...listedDeposits,
    ...stillOnShow(listedDeposits, dataciteOutputs, previous),
  ];
  const conferenceSection = buildConferenceSection(
    args.dblpConferencePapers ?? [],
    prevItems,
    previousManualItems(previous, "conference"),
    now,
  );
  const datasetConferenceDois = new Set<string>([
    ...itemDois(depositEntries),
    ...itemDois(conferenceSection?.items ?? []),
  ]);

  // The OpenAlex-indexed copy of a Zenodo/DataCite deposit already surfaced as a
  // Datasets or Software entry is a duplicate (it would otherwise mis-file in
  // Preprints because Zenodo is a `repository`). Drop it from the works entirely —
  // matched on the deposit's own DOI OR a concept↔version sibling, so the copy is
  // recognised whichever Zenodo DOI it carries, and whichever of the two sections
  // the deposit landed in. Falls through untouched when DataCite hasn't indexed the
  // deposit yet (then `openalexTypeClass` still keeps a dataset/software work out
  // of Preprints, in Datasets/Software or Other Research Outputs).
  const datasetDepositDois = collectDatasetDepositDois(dataciteOutputs, openaireOutputs);
  const parentDois = depositParentDois(dataciteOutputs, openaireOutputs);
  /** Whether a DOI is already on the CV as a deposit entry: the deposit's own DOI,
   *  a version sibling, or one of its files (listed by the deposit, or a DOI that
   *  extends the deposit's — the work OpenAlex makes of a Dataverse file). */
  const coveredByDeposit = (doi: string | undefined): boolean => {
    const key = doi?.toLowerCase();
    return Boolean(key) && (datasetDepositDois.has(key!) || extendsDepositDoi(key!, parentDois));
  };
  const orderedDeduped = ordered.filter((it) => !coveredByDeposit(it.csl?.DOI));
  // The same holds for a candidate carried from the stored CV: an ORCID-discovered
  // work the owner never acted on (still hidden, not "not mine") that a deposit
  // entry now covers is dropped rather than kept as a second, file-named line to
  // review. One the owner chose to show, or marked "not mine", is their decision
  // and stays.
  const carryFrom = previous && {
    ...previous,
    sections: previous.sections.map((s) => ({
      ...s,
      items: s.items.filter(
        (it) => !(isUntouchedCandidate(it) && coveredByDeposit(it.csl?.DOI ?? it.meta.doi)),
      ),
    })),
  };

  // Route every work into exactly ONE of Publications / Preprints / Other
  // Research Outputs. The default split is OpenAlex's `isPreprint` heuristic;
  // ORCID's work type (captured in `preprintIds`/`otherOutputIds` above) overrides
  // it. An "other-output" work already produced as a Dataset/Conference item this
  // sync is dropped (not double-listed). carryOverUserItems uses the fetched
  // id+DOI sets so a carried claim/manual/discovered item is superseded when
  // OpenAlex now returns the same work in EITHER section.
  const isOtherOutput = (it: CvItem): boolean => {
    if (!otherOutputIds.has(it.id)) return false;
    const doi = it.csl?.DOI?.toLowerCase();
    return !(doi && datasetConferenceDois.has(doi)); // drop ones already listed
  };
  const pubItems = reindexAsBefore(
    carryOverUserItems(
      orderedDeduped.filter(
        (it) =>
          !preprintIds.has(it.id) &&
          !otherOutputIds.has(it.id) &&
          !datasetWorkIds.has(it.id) &&
          !softwareWorkIds.has(it.id) &&
          !preregistrationIds.has(it.id),
      ),
      carryFrom,
      "publications",
      fetchedIds,
      fetchedDois,
    ),
    previous,
    "publications",
  );
  const preprintItems = reindexAsBefore(
    carryOverUserItems(
      orderedDeduped.filter((it) => preprintIds.has(it.id)),
      carryFrom,
      "preprints",
      fetchedIds,
      fetchedDois,
    ),
    previous,
    "preprints",
  );
  const otherItems = reindexAsBefore(
    carryOverUserItems(
      orderedDeduped.filter(isOtherOutput),
      carryFrom,
      "other",
      fetchedIds,
      fetchedDois,
    ),
    previous,
    "other",
  );
  const preregItems = reindexAsBefore(
    carryOverUserItems(
      orderedDeduped.filter((it) => preregistrationIds.has(it.id)),
      carryFrom,
      "preregistrations",
      fetchedIds,
      fetchedDois,
    ),
    previous,
    "preregistrations",
  );

  // Datasets and Software: DataCite/OpenAIRE entry items (split by their recorded
  // type — see isSoftwareItem) + OpenAlex-identified dataset/software WORKS (CSL
  // items — e.g. a CRAN package OpenAlex types `dataset`, which DataCite never
  // has). The renderer dispatches per item (`item.csl` → citeproc, else the entry
  // line), so a mixed section renders correctly. A work already surfaced as a
  // DataCite/OpenAIRE deposit was dropped from `orderedDeduped` above (by DOI), so
  // entries and works never double-list — in either section. Curation survives a
  // deposit moving between the two sections because `prevItems` is looked up by id
  // across ALL previous sections, and the carry-over draws from both.
  const datasetWorkItems = orderedDeduped.filter((it) => datasetWorkIds.has(it.id));
  // A software-routed work is stamped `meta.type: "software"` so the on-read
  // migration, the public JSON-LD and the enrichments see the same class the
  // routing decided (OpenAlex itself typed it `dataset`, or ORCID overrode it).
  const softwareWorkItems = orderedDeduped
    .filter((it) => softwareWorkIds.has(it.id))
    .map((it) => ({ ...it, meta: { ...it.meta, type: "software" } }));
  const datasetItems = reindexAsBefore(
    carryOverUserItems(
      [...depositEntries.filter((it) => !isSoftwareItem(it)), ...datasetWorkItems].map((it, i) => ({
        ...it,
        order: i,
      })),
      carryFrom,
      "datasets",
      fetchedIds,
      fetchedDois,
      { pick: (it) => !isSoftwareItem(it) },
    ),
    previous,
    "datasets",
  );
  const softwareItems = reindexAsBefore(
    carryOverUserItems(
      [...depositEntries.filter(isSoftwareItem), ...softwareWorkItems].map((it, i) => ({
        ...it,
        order: i,
      })),
      carryFrom,
      "software",
      fetchedIds,
      fetchedDois,
      // One the owner typed into Software has no recorded type: it stays where it is.
      { alsoFrom: ["datasets"], pick: (it, from) => from === "software" || isSoftwareItem(it) },
    ),
    previous,
    "software",
  );
  const datasetsSection: CvSection | null =
    datasetItems.length > 0
      ? mergeSection(
          {
            id: "datasets",
            type: "datasets",
            title: "Datasets",
            visible: true,
            order: DEFAULT_SECTION_ORDER.datasets,
            items: datasetItems,
          },
          previous,
        )
      : null;
  const softwareSection: CvSection | null =
    softwareItems.length > 0
      ? mergeSection(
          {
            id: "software",
            type: "software",
            title: "Software",
            visible: true,
            order: DEFAULT_SECTION_ORDER.software,
            items: softwareItems,
          },
          previous,
        )
      : null;

  const publicationsSection = mergeSection(
    {
      id: PUBLICATIONS_SECTION_ID,
      type: "publications",
      title: "Publications",
      visible: true,
      order: 0,
      items: pubItems,
    },
    previous,
  );

  const preprintsSection: CvSection | null =
    preprintItems.length > 0
      ? mergeSection(
          {
            id: "preprints",
            type: "preprints",
            title: "Preprints",
            visible: true,
            order: 1,
            items: preprintItems,
          },
          previous,
        )
      : null;

  // "Other Research Outputs": ORCID-typed non-publication outputs (posters,
  // talks/teaching, datasets, software, …) that would otherwise mis-file as
  // preprints. A work-item section (CSL) like Publications/Preprints, so it
  // renders consistently. Only built when non-empty. The title is the en-US
  // DEFAULT for `other` ("Other") so the post-build localization pass
  // (isDefaultSectionTitle → sectionTitle) re-localizes the heading per locale
  // (fr "Autres", ja "その他", …) — a fixed "Other Research Outputs" string would
  // be treated as a user rename and stay English on a non-English CV.
  const otherOutputsSection: CvSection | null =
    otherItems.length > 0
      ? mergeSection(
          {
            id: "other",
            type: "other",
            title: sectionTitle("en-US", "other"),
            visible: true,
            order: DEFAULT_SECTION_ORDER.other,
            items: otherItems,
          },
          previous,
        )
      : null;

  // Pre-registrations: study registrations (OSF Registries et al.), a first-class
  // open-science output. A work-item (CSL) section like Publications/Other, built
  // only when non-empty. Title is the en-US DEFAULT so the post-build localization
  // pass re-localizes the heading per locale (see `otherOutputsSection`).
  const preregistrationsSection: CvSection | null =
    preregItems.length > 0
      ? mergeSection(
          {
            id: "preregistrations",
            type: "preregistrations",
            title: sectionTitle("en-US", "preregistrations"),
            visible: true,
            order: DEFAULT_SECTION_ORDER.preregistrations,
            items: preregItems,
          },
          previous,
        )
      : null;

  const positionsSection = buildPositionsSection(
    args.employments ?? [],
    resolved.affiliations ?? [],
    prevItems,
    previousManualItems(previous, "positions"),
    now,
  );
  // ORCID "invited positions" are visiting/invited roles & talks — surfaced as a
  // dedicated Invited Talks section (a CV staple) rather than buried in Positions.
  const talksSection = buildOrcidEntrySection(args.invitedPositions ?? [], {
    id: "talks",
    type: "talks",
    title: "Invited Talks",
    order: DEFAULT_SECTION_ORDER.talks,
    idPrefix: "talk",
    prevItems,
    manual: previousManualItems(previous, "talks"),
    now,
  });
  const educationSection = buildOrcidEntrySection(args.education ?? [], {
    id: "education",
    type: "education",
    title: "Education",
    order: 3,
    idPrefix: "education",
    prevItems,
    manual: previousManualItems(previous, "education"),
    now,
  });
  const awardsSection = buildOrcidEntrySection(args.distinctions ?? [], {
    id: "awards",
    type: "awards",
    title: "Awards & Honors",
    order: 4,
    idPrefix: "award",
    prevItems,
    manual: previousManualItems(previous, "awards"),
    singleYear: true,
    now,
  });
  const serviceSection = buildOrcidEntrySection(args.service ?? [], {
    id: "service",
    type: "service",
    title: "Service & Memberships",
    order: 5,
    idPrefix: "service",
    prevItems,
    manual: previousManualItems(previous, "service"),
    now,
  });
  const peerReviewSection = buildPeerReviewSection(
    args.peerReviews ?? [],
    args.crossrefPeerReviews ?? [],
    // OpenAlex indexes Crossref peer-review records too (type "peer-review") — a
    // review already listed among the works must not appear a second time here.
    new Set(works.map((w) => normDoi(w.doi)).filter((d): d is string => Boolean(d))),
    prevItems,
    previousManualItems(previous, "peer-review"),
    now,
  );
  const editorialSection = buildEditorialSection(
    args.editorialRoles ?? [],
    prevItems,
    previousManualItems(previous, "editorial"),
    now,
  );
  const grantsSection = buildGrantsSection(
    args.fundings ?? [],
    args.crossrefGrants ?? [],
    args.nationalGrants ?? [],
    prevItems,
    previousManualItems(previous, "grants"),
    now,
    indexFundersByAward(works),
  );

  // (the conference section + the DataCite/OpenAIRE dataset entries are built
  // before the works split so their DOIs can suppress double-listed works; the
  // final `datasetsSection` is assembled just above, after the split.)
  const clinicalTrialsSection = buildClinicalTrialsSection(
    args.clinicalTrials ?? [],
    prevItems,
    previousManualItems(previous, "clinical-trials"),
    now,
  );
  const patentsSection = buildPatentsSection(
    args.patents ?? [],
    prevItems,
    previousManualItems(previous, "patents"),
    now,
  );

  const builtSections: CvSection[] = [
    publicationsSection,
    preprintsSection,
    otherOutputsSection,
    preregistrationsSection,
    conferenceSection ? mergeSection(conferenceSection, previous) : null,
    datasetsSection,
    softwareSection,
    positionsSection ? mergeSection(positionsSection, previous) : null,
    educationSection ? mergeSection(educationSection, previous) : null,
    awardsSection ? mergeSection(awardsSection, previous) : null,
    talksSection ? mergeSection(talksSection, previous) : null,
    serviceSection ? mergeSection(serviceSection, previous) : null,
    peerReviewSection ? mergeSection(peerReviewSection, previous) : null,
    editorialSection ? mergeSection(editorialSection, previous) : null,
    grantsSection ? mergeSection(grantsSection, previous) : null,
    clinicalTrialsSection ? mergeSection(clinicalTrialsSection, previous) : null,
    patentsSection ? mergeSection(patentsSection, previous) : null,
  ].filter((s): s is CvSection => s !== null);

  // Carry over any PREVIOUS section that the source-driven build doesn't produce
  // — user-added manual-only sections (skills / languages / references / teaching
  // / supervision / other) and PROSE sections (the narrative contributions +
  // statements, which are user-authored and never sourced). Without this they'd
  // silently vanish on every re-sync. Matched by id so a built section never
  // duplicates its carried-over twin; appended after the built sections.
  const builtIds = new Set(builtSections.map((s) => s.id));
  const carriedSections: CvSection[] = [];
  const isSupersededDeposit = supersededBy(
    depositEntries,
    dataciteOutputs,
    isDepositOnShow(previous),
    dataciteAnswered,
  );
  for (const s of previous?.sections ?? []) {
    if (builtIds.has(s.id)) continue;
    // Drop any carried item this sync already produced elsewhere (by id or DOI):
    // a claimed/manual entry OpenAlex now attributes moves into a built section,
    // so the stale copy here (e.g. a claimed preprint that became published,
    // leaving the built Preprints section empty) must not be resurrected. Nor must a
    // deposit, the last of its section, that is now listed in the other one.
    const keptItems = s.items.filter(
      (it) =>
        !fetchedIds.has(it.id) &&
        !(it.csl?.DOI && fetchedDois.has(it.csl.DOI.toLowerCase())) &&
        !isSupersededDeposit(it),
    );
    // Only drop the section when FILTERING emptied a once-populated source
    // section; originally-empty prose/user sections (a statement's body) stay.
    if (keptItems.length === 0 && s.items.length > 0) continue;
    carriedSections.push({ ...s, items: keptItems });
  }
  const allSections = [...builtSections, ...carriedSections];

  // Localize default section headings to the chosen locale (genuine user
  // renames are left untouched), and snap NEWLY-created sections to the
  // canonical default order. Sections the user already had keep their
  // arrangement (preserved by mergeSection), so re-sync never reshuffles them.
  const prevDisplay = previous?.display ?? DisplayChoicesSchema.parse({});
  const locale = prevDisplay.locale;
  // Until the user manually reorders sections, always apply the canonical
  // default order (so Positions/Education lead by default). Once they've
  // customized, keep their arrangement; only brand-new sections snap to default.
  const customized = prevDisplay.sectionsCustomized;
  const prevSectionIds = new Set((previous?.sections ?? []).map((s) => s.id));
  const sections: CvSection[] = allSections.map((s) => {
    // The pre-split "Datasets & Software" heading counts as a default too, so a
    // CV last saved before Software became its own section is retitled to plain
    // "Datasets" here (the on-read migration does the same; belt and braces) —
    // a heading the owner renamed is left alone either way.
    const isDefault =
      isDefaultSectionTitle(s.type, s.title) ||
      (s.type === "datasets" && isLegacyDatasetsTitle(s.title));
    const titled = isDefault ? { ...s, title: sectionTitle(locale, s.type) } : s;
    return customized && prevSectionIds.has(s.id)
      ? titled
      : { ...titled, order: DEFAULT_SECTION_ORDER[s.type] };
  });

  // Provenance reflects the sources that actually contributed (always include
  // openalex, the primary works source).
  const usedSources = new Set<CvItem["source"]>(["openalex"]);
  for (const s of sections) for (const it of s.items) usedSources.add(it.source);

  const display = previous?.display ?? DisplayChoicesSchema.parse({});

  // User-entered header/profile fields are NEVER sourced from OpenAlex, so they
  // must survive a re-sync. displayName is OpenAlex-derived but user-editable —
  // keep the user's value once set.
  const prevOwner = previous?.owner;
  const ownerName = prevOwner?.displayName || resolved.displayName;
  // Self-name highlighting for ORCID-discovered works (`reviewFlag: "orcid-doi"`):
  // these are the user's OWN works (their ORCID record lists the DOI — an identifier
  // match at the WORK level), but OpenAlex frequently attributes the authorship to an
  // ORPHAN author profile (no ORCID, a different author id), so the per-authorship
  // matcher can't tell WHICH author is the holder → `selfNameVariants` came out empty
  // and the name never highlighted. Ownership is identifier-driven (ORCID-DOI); we
  // only use the holder's OWN name to pick the token to emphasise WITHIN a work we
  // already know is theirs (never to claim a work). Fill the variants from the owner
  // name so the highlight works across every output (the field survives the public
  // projection, unlike `reviewFlag`). Covers carried/confirmed candidates too.
  const sectionsWithSelf = sections.map((s) => ({
    ...s,
    items: s.items.map((it) =>
      it.meta.reviewFlag === "orcid-doi" && it.selfNameVariants.length === 0
        ? { ...it, selfNameVariants: nameVariants(ownerName) }
        : it,
    ),
  }));
  // Data-minimised "research areas" aggregate from the curated works (recomputed
  // every build; the raw per-item topics stay stripped from the public projection).
  const researchAreas = computeResearchAreas(sectionsWithSelf);

  const assembled: CanonicalCv = {
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    id,
    owner: {
      orcid: resolved.orcid,
      openAlexAuthorIds: resolved.authorIds,
      displayName: prevOwner?.displayName || resolved.displayName,
      honorific: prevOwner?.honorific,
      headline: prevOwner?.headline,
      summary: prevOwner?.summary,
      photo: prevOwner?.photo,
      contact: prevOwner?.contact,
      links: prevOwner?.links ?? [],
      personal: prevOwner?.personal,
      // The preferred publication name is owner-typed (render/selfName.ts applies
      // it) — it was silently dropped on every re-sync before this line.
      publicationName: prevOwner?.publicationName,
      // Author-record metrics + field-normalized aggregates derived from works.
      metrics: { ...(resolved.metrics ?? {}), ...computeDerivedMetrics(works) },
      countsByYear: resolved.countsByYear ?? [],
      researchAreas: researchAreas.length ? researchAreas : undefined,
      // Owner-declared career context: declared parts carried over, the derived
      // first-publication year recomputed (never feeds `metrics` above).
      careerContext: buildCareerContext(prevOwner?.careerContext, sectionsWithSelf),
      // The places the owner's works already sit (the owner sync's repository
      // pass), carried while the OpenAlex author record is the same — a merged or
      // split profile is looked up afresh on the next owner sync.
      ...(prevOwner &&
      [...prevOwner.openAlexAuthorIds].sort().join() === [...resolved.authorIds].sort().join()
        ? {
            depositRepositories: prevOwner.depositRepositories,
            depositRepositoriesCheckedAt: prevOwner.depositRepositoriesCheckedAt,
          }
        : {}),
    },
    display,
    sections: sectionsWithSelf,
    // Saved view-presets are a pure display concern — carry them across re-syncs.
    presets: previous?.presets ?? [],
    provenance: {
      generatedAt: previous?.provenance.generatedAt ?? now,
      lastSyncedAt: now,
      sources: [...usedSources],
    },
  };
  // The carried display + presets are keyed by SECTION id, so a software deposit
  // the owner hid from a view while it was still filed under "Datasets & Software"
  // must be re-keyed to the Software section it now lands in — otherwise it would
  // silently reappear on the published page / in that preset. Same helper as the
  // on-read migration; a no-op when nothing was ever excluded under `datasets`.
  const withSoftware = moveSectionViewState(
    assembled,
    "datasets",
    "software",
    sectionsWithSelf.find((s) => s.type === "software")?.items.map((it) => it.id) ?? [],
  );
  // The other way round, only for what leaves Software in this sync.
  const wereSoftware = new Set(
    previous?.sections.find((s) => s.type === "software")?.items.map((it) => it.id),
  );
  const cv = moveExclusions(
    withSoftware,
    "software",
    "datasets",
    (sectionsWithSelf.find((s) => s.type === "datasets")?.items ?? [])
      .map((it) => it.id)
      .filter((id) => wereSoftware.has(id)),
  );

  // Cross-source duplicate detection: a PURE, fail-soft pass over the fully
  // assembled object (sees every section, unlike the per-source dedupers). It
  // annotates likely-duplicate items with an advisory hint and never hides
  // anything. Identifier + heuristic tiers run here (no I/O); the Crossref
  // `relation` tier is layered on in cv/sync via annotateDuplicates(relations).
  const annotated = annotateDuplicates(cv);

  // Misattribution detection: a PURE, fail-soft pass flagging OpenAlex-author-id-only
  // matches that disagree with the rest of the identifier-confirmed profile (a probable
  // same-name over-merge). Runs AFTER duplicates so a stronger flag (duplicate /
  // orcid-conflict) always keeps the slot; advisory only, never hides anything.
  const withMisattribution = annotateMisattribution(annotated);

  // Guarantee the output satisfies the load-bearing schema.
  return CanonicalCvSchema.parse(withMisattribution);
}
