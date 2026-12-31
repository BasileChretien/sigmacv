/** Publishing: the public page and the separate opt-ins that hang off it. */
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { absoluteUrl } from "@/lib/siteUrl";
import { pingIndexNow } from "@/lib/cv/indexNow";
import { invalidatePublicPage, purgeInstitutionPages } from "@/lib/cv/publicPageCache";
import {
  institutionPageState,
  resolveInstitutionConsent,
  resolveReconciliationShare,
  visibleCurrentRorIds,
  type InstitutionConsentColumns,
  type InstitutionPageRequest,
  type InstitutionPageState,
} from "@/lib/cv/institutionConsent";
import { resolveEmbedding, type EmbeddingRequest } from "@/lib/cv/embedConsent";
import { applyOaiDeletions } from "@/lib/cv/oaiDeletions";
import { applySetCrossings, readSetFloor } from "@/lib/cv/oaiSetFloor";
import { harvestRecord, harvestWrite } from "@/lib/cv/oaiState";
import { safeParseCanonicalCv } from "@/lib/canonical/schema";
import { cvSlug } from "@/lib/render/slug";
import { affiliationSetName, aggregatesColumn, currentRorKey } from "@/lib/cv/cvColumns";
import { CvNotFoundError } from "@/lib/cv/cvErrors";

// ─── Living public page ──────────────────────────────────────────────────────

/** Publish state; the institution-page part (`InstitutionPageState`) is a
 *  FOURTH separate consent, pinned to ticked ROR ids (see `institutionConsent.ts`). */
export interface PublishState extends InstitutionPageState {
  published: boolean;
  publicSlug: string | null;
  /** Whether the published page opts in to search-engine indexing. */
  indexable: boolean;
  /** Whether the CV opts in to the OAI-PMH `ror:<id>` affiliation set. A
   *  SEPARATE consent from `indexable` (which it requires). */
  listUnderAffiliation: boolean;
  /** The bare ROR id of the visible current position the CV would be listed
   *  under, or null when none resolves (the opt-in is then not offered). */
  affiliationRorId: string | null;
  /** Whether other websites may show one section of the public page in an
   *  iframe (`/p/<slug>/embed`). A FIFTH separate consent: off by default,
   *  cleared on unpublish, independent of indexing (see `embedConsent.ts`). */
  allowEmbedding: boolean;
  /** The sites allowed to frame it; empty = none, `["*"]` = any https site. */
  embedOrigins: string[];
}

const NO_CONSENT: InstitutionConsentColumns = { showOnInstitutionPage: false, consentedRorIds: [] };

export async function getPublishState(userId: string): Promise<PublishState> {
  const row = await prisma.cv.findUnique({
    where: { userId },
    select: {
      published: true,
      publicSlug: true,
      publicIndexable: true,
      listUnderAffiliation: true,
      currentRorId: true,
      showOnInstitutionPage: true,
      consentedRorIds: true,
      shareReconciliationRows: true,
      allowEmbedding: true,
      embedOrigins: true,
      document: true,
    },
  });
  const published = row?.published ?? false;
  const publicIndexable = row?.publicIndexable ?? false;
  const parsed = row ? safeParseCanonicalCv(row.document) : null;
  return {
    published,
    publicSlug: row?.publicSlug ?? null,
    indexable: publicIndexable,
    listUnderAffiliation: row?.listUnderAffiliation ?? false,
    affiliationRorId: row?.currentRorId ?? null,
    allowEmbedding: row?.allowEmbedding ?? false,
    embedOrigins: row?.embedOrigins ?? [],
    ...institutionPageState(
      parsed?.success ? parsed.data : null,
      row
        ? { showOnInstitutionPage: row.showOnInstitutionPage, consentedRorIds: row.consentedRorIds }
        : NO_CONSENT,
      {
        published,
        publicIndexable,
        shareReconciliationRows: row?.shareReconciliationRows ?? false,
      },
    ),
  };
}

/** Publish/unpublish the public page; mints a stable slug on first publish.
 *  `indexable` is a SEPARATE opt-in (default false) — unpublishing always
 *  clears it, and it can only be true while published. `listUnderAffiliation`
 *  is a THIRD, separate opt-in (the OAI-PMH affiliation set): it requires
 *  indexing AND a ROR-resolved visible current position, and is cleared with
 *  either — the set key is re-derived from the stored document here, so the
 *  decision is made on what the CV says now, not on a stale column.
 *  `institutionPage` is a FOURTH, separate opt-in (the public institution
 *  page), PINNED to the ROR ids the owner ticks: validated against the stored
 *  document's visible current positions (an unknown id throws
 *  `InstitutionConsentError`), cleared with indexing like the OAI listing, and
 *  — unlike the OAI key — never re-derived: omitted here, the stored choice is
 *  kept as-is, so a lapsed id survives to be re-asked rather than moved (and an
 *  already-stored id may be re-posted, so keeping a lapsed one while ticking a
 *  new affiliation is a valid request). `shareReconciliationRows` is the
 *  SECOND institution opt-in (the per-work reconciliation export): it stands
 *  only while the institution-page consent stands — cleared with it, and so
 *  with indexing and on unpublish (`resolveReconciliationShare`); omitted, the
 *  stored value is kept (subject to the same rule). `embedding` is a FIFTH,
 *  separate opt-in (other websites may show one section in an iframe): it
 *  stands only while published, does not depend on indexing, and each of its
 *  fields omitted keeps the stored value, except that "any website" is
 *  cleared when embedding ends; an invalid site throws `EmbedOriginError` before anything is written (`resolveEmbedding`). */
export async function setPublishState(
  userId: string,
  published: boolean,
  indexable = false,
  listUnderAffiliation = false,
  institutionPage?: InstitutionPageRequest,
  shareReconciliationRows?: boolean,
  embedding?: EmbeddingRequest,
): Promise<PublishState> {
  const row = await prisma.cv.findUnique({ where: { userId } });
  if (!row) throw new CvNotFoundError();
  const embed = resolveEmbedding(
    published,
    { allowEmbedding: row.allowEmbedding, embedOrigins: row.embedOrigins },
    embedding,
  );

  const parsed = safeParseCanonicalCv(row.document);
  const cv = parsed.success ? parsed.data : null;
  let slug = row.publicSlug;
  if (published && !slug) {
    const name = parsed.success ? parsed.data.owner.displayName : "cv";
    // Capability URL: a readable name plus an UNGUESSABLE 80-bit random suffix.
    // The old `row.id.slice(0,8)` exposed a time-ordered CUID prefix that, given
    // a known name + approximate signup time, narrowed enumeration — a privacy
    // risk for a tool keyed to real researcher identities.
    slug = `${cvSlug(name)}-${randomBytes(10).toString("hex")}`;
  }

  const publicIndexable = published && indexable;
  const currentRorId = cv ? currentRorKey(cv) : null;
  const currentAffiliationName = cv ? affiliationSetName(cv) : null;
  const listed = publicIndexable && listUnderAffiliation && currentRorId !== null;
  const stored: InstitutionConsentColumns = {
    showOnInstitutionPage: row.showOnInstitutionPage,
    consentedRorIds: row.consentedRorIds,
  };
  const requested = institutionPage
    ? resolveInstitutionConsent(
        institutionPage,
        cv ? visibleCurrentRorIds(cv) : [],
        stored.consentedRorIds,
      )
    : stored;
  const consent = publicIndexable ? requested : NO_CONSENT;
  const shareRows = resolveReconciliationShare(
    consent,
    row.shareReconciliationRows,
    shareReconciliationRows,
  );
  const now = new Date();
  const nextRow = {
    published,
    publicIndexable,
    publicSlug: slug,
    listUnderAffiliation: listed,
    currentRorId,
  };
  const floor = await readSetFloor(row.id, row, nextRow);
  const harvest = harvestWrite(
    nextRow,
    cv,
    row,
    () => harvestRecord(row, cv, now, floor.openBefore),
    now,
    floor.openAfter,
    floor.servedBeforeIn,
  );
  const updated = await prisma.cv.update({
    where: { userId },
    data: {
      published,
      publicSlug: slug,
      publicIndexable,
      listUnderAffiliation: listed,
      currentRorId,
      currentAffiliationName,
      visibleCurrentRorIds: cv ? visibleCurrentRorIds(cv) : [],
      institutionAggregates: aggregatesColumn(cv),
      ...consent,
      shareReconciliationRows: shareRows,
      ...embed,
      ...harvest.columns,
    },
    select: {
      published: true,
      publicSlug: true,
      publicIndexable: true,
      listUnderAffiliation: true,
      currentRorId: true,
    },
  });
  // Drop any cached render so unpublish/publish/index changes take effect at
  // once (the public route caches rendered pages for a short TTL).
  if (updated.publicSlug) invalidatePublicPage(updated.publicSlug);
  // Withdrawn (or out of its set): harvesters running deltas are told.
  await applyOaiDeletions(harvest, now);
  await applySetCrossings(floor, row.id, now);
  // Every institution page this CV was, or is now, consented to: a withdrawal
  // (explicit, or via indexing / unpublish) must be visible at once, not
  // within the TTL. Cheap — at most a handful of ids, usually none.
  purgeInstitutionPages([...stored.consentedRorIds, ...consent.consentedRorIds]);
  // Newly live AND indexable: nudge IndexNow (Bing/Yandex) to crawl now rather
  // than wait for sitemap rediscovery. Fire-and-forget — pingIndexNow is
  // fail-soft and no-ops outside production, so it never blocks or breaks publish.
  if (updated.published && updated.publicIndexable && updated.publicSlug) {
    void pingIndexNow([absoluteUrl(`p/${updated.publicSlug}`)]);
  }
  return {
    published: updated.published,
    publicSlug: updated.publicSlug,
    indexable: updated.publicIndexable,
    listUnderAffiliation: updated.listUnderAffiliation,
    affiliationRorId: updated.currentRorId,
    ...embed,
    ...institutionPageState(cv, consent, {
      published: updated.published,
      publicIndexable: updated.publicIndexable,
      shareReconciliationRows: shareRows,
    }),
  };
}
