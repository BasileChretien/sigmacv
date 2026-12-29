/** The input of the build: everything the sources returned for one sync. */

import type { CanonicalCv } from "../schema";
import type { OpenAlexWork } from "@/lib/openalex/types";
import type { ResolvedAuthor } from "@/lib/openalex/resolveAuthor";
import type { OrcidFunding, OrcidPeerReviewGroup, OrcidPosition } from "@/lib/orcid/client";
import type { DataciteOutput } from "@/lib/datacite/client";
import type { EditorialRole } from "@/lib/oep/client";
import type { OpenaireOutput } from "@/lib/openaire/client";
import type { DblpConferencePaper } from "@/lib/dblp/client";
import type { CrossrefGrant, CrossrefPeerReview } from "@/lib/crossref/client";
import type { FunderGrant } from "@/lib/grants/match";
import type { ExternalTrial } from "@/lib/trials/types";
import type { PatentRecord } from "@/lib/patents/types";

export interface BuildArgs {
  /** Stable canonical id — use the Cv DB row id. */
  id: string;
  resolved: ResolvedAuthor;
  works: OpenAlexWork[];
  /**
   * Works the user lists in ORCID that OpenAlex did NOT attribute to their author
   * profile (resolved back through OpenAlex by DOI — see cv/orcidDiscovery). Added
   * to Publications/Preprints as REVIEW CANDIDATES: hidden by default with
   * `meta.reviewFlag = "orcid-doi"`, never auto-included. Superseded automatically
   * once OpenAlex attributes the work (it then arrives in `works`).
   */
  orcidDiscoveredWorks?: OpenAlexWork[];
  /**
   * ORCID self-asserted work TYPE per DOI (bare-lowercased DOI → ORCID work-type
   * string, e.g. "journal-article" / "conference-poster" / "data-set"). ORCID's
   * controlled vocabulary is richer than OpenAlex's venue heuristics, so — matched
   * by DOI only — it REFINES section placement on top of `isPreprint(work)`:
   * publication types are rescued into Publications even when venue-less, preprint
   * types stay in Preprints, and non-publication outputs (posters, talks, datasets,
   * software) are pulled out of Preprints into an "Other Research Outputs" section.
   * A DOI absent from this map (or an unknown/empty type) leaves the existing
   * OpenAlex-only routing unchanged. Optional + fail-soft (empty = no override).
   */
  orcidWorkTypes?: Record<string, string>;
  /** ISO timestamp; caller supplies for determinism/testing. */
  now: string;
  /** Previous canonical object, to preserve curation + display on re-sync. */
  previous?: CanonicalCv | null;
  /** Editorial roles from OEP (optional; empty = no editorial section). */
  editorialRoles?: EditorialRole[];
  /** Self-asserted employment history from ORCID (Positions section). */
  employments?: OrcidPosition[];
  /** Self-asserted funding/grants from ORCID (Grants section). */
  fundings?: OrcidFunding[];
  /** ORCID invited positions — merged into the Positions section. */
  invitedPositions?: OrcidPosition[];
  /** ORCID education + qualification records (Education section). */
  education?: OrcidPosition[];
  /** ORCID distinctions (Awards & Honors section). */
  distinctions?: OrcidPosition[];
  /** ORCID memberships + services (Service section). */
  service?: OrcidPosition[];
  /** ORCID peer-review activity, aggregated by venue (Peer Review section). */
  peerReviews?: OrcidPeerReviewGroup[];
  /** DataCite datasets/software outputs (Datasets + Software sections, split by type). */
  dataciteOutputs?: DataciteOutput[];
  /** Whether DataCite answered: only then does OpenAIRE's entry take over from that of a
   *  deposit missing from its outputs (withdrawn, or past the page of records it is asked for). */
  dataciteAnswered?: boolean;
  /** OpenAIRE datasets & software (ORCID-matched; merged into Datasets, dedup by DOI). */
  openaireOutputs?: OpenaireOutput[];
  /** DBLP conference papers (ORCID-matched; the Conference Presentations section). */
  dblpConferencePapers?: DblpConferencePaper[];
  /** Crossref Grant Linking System grants (ORCID-matched; merged into Grants). */
  crossrefGrants?: CrossrefGrant[];
  /** DOI-bearing open peer reviews from Crossref (ORCID-matched; merged into
   *  Peer Review as individual citation entries beside the ORCID per-venue counts). */
  crossrefPeerReviews?: CrossrefPeerReview[];
  /**
   * National funder grants (UKRI/NIH/NSF), matched by NAME + organization (no
   * ORCID). Surfaced in Grants as REVIEW CANDIDATES — hidden by default with a
   * "name-matched" review flag, never auto-included.
   */
  nationalGrants?: FunderGrant[];
  /**
   * Clinical trials where the account holder is an investigator, matched by NAME
   * + organization (no ORCID). The Clinical Trials section — REVIEW CANDIDATES,
   * hidden by default with a "name-matched" review flag, never auto-included.
   */
  clinicalTrials?: ExternalTrial[];
  /**
   * Patents where the account holder is an inventor (EPO OPS), matched by NAME +
   * applicant organization. The Patents section — REVIEW CANDIDATES, hidden by
   * default with a "name-matched" review flag, never auto-included.
   */
  patents?: PatentRecord[];
}
