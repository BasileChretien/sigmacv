"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { withLaterEdits } from "@/lib/canonical/mergeEdits";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { safeParseSyncReport, type SyncReport } from "@/lib/cv/syncReport";
import { embeddingFromResponse, type EmbeddingColumns } from "@/lib/cv/embedConsent";
import type { PublishSnapshot } from "@/lib/cv/institutionPrompt";
import { NO_INSTITUTION_PAGE, type InstitutionPageState } from "@/lib/cv/institutionConsent";
import type { FunderRow } from "@/lib/funders/join";
import { updateDisplay } from "@/lib/canonical/curate";
import { asLocale, t, type Locale } from "@/lib/i18n";
import { editorUi } from "@/lib/i18n/editorUi";
import { researchPanelStrings } from "@/lib/i18n/researchPanel";
import { trackEvent } from "@/lib/analytics/track";

const UI_LOCALE_KEY = "sigmacv:uiLocale";
const PREVIEW_LAYOUT_KEY = "sigmacv:previewLayout";
type PreviewLayout = "split" | "stacked";
// Persist the working document this long after edits settle. Longer than the
// live-preview debounce (350 ms) so a burst of edits coalesces into one write,
// keeping us well under the save rate limit (120/hour). The manual Save button
// stays as an immediate-save fallback.
const AUTOSAVE_DELAY_MS = 1500;
import { selectOnboardingStep, type OnboardingStep } from "@/lib/onboardingSequence";
import { isPromptDismissed, shouldOfferInstitutionPrompt } from "@/lib/cv/institutionPrompt";
import { isIndexingPromptDismissed, shouldOfferIndexingPrompt } from "@/lib/cv/indexingPrompt";
import CvEditor, { type CvEditorHandle } from "./CvEditor";
import CvPreview from "./CvPreview";
import type { DigestSettings } from "./DigestAddress";
import DigestPrompt, { DIGEST_PROMPT_DISMISS_KEY } from "./DigestPrompt";
import NextSteps, {
  isNextStepsDismissed,
  dismissNextSteps,
  type NextStepAction,
} from "./NextSteps";
import FreezeRequestBanner from "./FreezeRequestBanner";
import InstitutionListingPrompt from "./InstitutionListingPrompt";
import IndexingPrompt from "./IndexingPrompt";
import PublishNudge, { isPublishNudgeDismissed } from "./PublishNudge";
import PopoverGroup from "./PopoverGroup";
import ResearchParticipationPanel from "./ResearchParticipationPanel";
import SyncReportBanner, { SYNC_REPORT_DISMISS_KEY } from "./SyncReportBanner";
import TopBar, { type ExportFormat } from "./TopBar";

// Exporting one of these "finished document" formats is the signal that the CV
// is curated and presentable — the right moment to surface the publish nudge.
// The raw data formats (json/bibtex/…) and grant-CV exports don't imply that.
const DOCUMENT_EXPORT_FORMATS: ReadonlySet<ExportFormat> = new Set<ExportFormat>([
  "pdf",
  "html",
  "docx",
  "latex",
  "markdown",
]);

/** Funder formats: a finished document too, so they end the first-visit steps, but
 *  no sign that the CV itself is ready for a public page. */
const GRANT_CV_EXPORT_FORMATS: ReadonlySet<ExportFormat> = new Set<ExportFormat>([
  "biosketch",
  "erc",
  "msca",
  "nsf",
  "jsps",
]);

/** How long a control the next steps point at stays highlighted. */
const HIGHLIGHT_MS = 1800;

/** A stable empty crosswalk (a fresh `[]` per render would defeat the worklist's memo). */
const NO_FUNDER_CROSSWALK: readonly FunderRow[] = [];

interface CvWorkspaceProps {
  initialCv: CanonicalCv | null;
  /** The OpenAlex funder crosswalk rows for the funders on the owner's works,
   *  loaded server-side beside the CV (owner-only); the worklist's funder join
   *  reads them. Static for the page's life — a re-sync warms the table, the
   *  next open reads it. */
  funderCrosswalk?: readonly FunderRow[];
  /** ISO-3166 code of the owner's current affiliation (the Institution table, loaded
   *  server-side) for the worklist's deposit routes. */
  currentAffiliationCountry?: string;
  /** The persisted "what changed" report of the last sync (null = none yet). */
  initialSyncReport?: SyncReport | null;
  /** True when the server's first auto-sync threw — show a retryable error
   *  state instead of the "no CV yet" empty state. */
  initialSyncFailed?: boolean;
  /** Freshness-gated "sync on connect": when the server flags the CV as stale
   *  on this open (> ~12h since the last sync), refresh in the background once
   *  after mount. The cached CV renders immediately; the banner updates after. */
  autoSyncOnLoad?: boolean;
  availableStyles: string[];
  userName: string;
  /** Re-sync digest email opt-in (account toggle). */
  digestOptIn?: boolean;
  /** User-set digest notification address (pending or confirmed), if any. */
  digestContactEmail?: string | null;
  /** Whether that address was confirmed via the emailed link. */
  digestContactEmailVerified?: boolean;
  /** Auth.js login email (fallback digest delivery; often null for ORCID). */
  accountEmail?: string | null;
  /** Whether study 2026-0310 takes participants (RESEARCH_LOGGING_ENABLED). While
   *  false the editor link does not exist, and the panel is reachable only by
   *  someone holding a consent (below). */
  researchEnabled: boolean;
  /** The account holds a research consent (current or earlier version). Keeps
   *  the account-menu entry, and with it the way to stop, while the study is
   *  closed: withdrawing must stay as easy as consenting (GDPR Art. 7(3)). */
  researchConsent?: boolean;
  published: boolean;
  publicSlug: string | null;
  publicIndexable: boolean;
  /** The OAI-PMH affiliation-listing opt-in (separate from indexing) and the
      ROR key it would list under (null → the opt-in is not offered). */
  publicListUnderAffiliation?: boolean;
  publicAffiliationRorId?: string | null;
  /** Institution-page consent (pinned ROR ids + the picker + the re-ask). */
  publicInstitutionPage?: InstitutionPageState;
  /** Which other websites may show a section of the CV (off by default). */
  publicEmbedding?: EmbeddingColumns;
  signOutAction: () => Promise<void>;
}

async function apiFetch(url: string, method: "POST" | "PATCH", body?: unknown): Promise<unknown> {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data;
}

/** The publish-state shape the workspace mirrors (a GET /api/cv/publish answer). */
interface PublishStateResponse extends InstitutionPageState {
  published: boolean;
  publicSlug: string | null;
  indexable: boolean;
  listUnderAffiliation: boolean;
  affiliationRorId: string | null;
}

function isPublishState(data: unknown): data is PublishStateResponse {
  if (!data || typeof data !== "object") return false;
  const d = data as Record<string, unknown>;
  return (
    typeof d.published === "boolean" &&
    typeof d.indexable === "boolean" &&
    typeof d.listUnderAffiliation === "boolean" &&
    typeof d.showOnInstitutionPage === "boolean" &&
    Array.isArray(d.consentedRorIds) &&
    Array.isArray(d.currentAffiliations) &&
    Array.isArray(d.visibleCurrentRorIds) &&
    Array.isArray(d.lapsedRorIds) &&
    typeof d.shareReconciliationRows === "boolean"
  );
}

export default function CvWorkspace({
  initialCv,
  funderCrosswalk = NO_FUNDER_CROSSWALK,
  currentAffiliationCountry,
  initialSyncReport = null,
  initialSyncFailed = false,
  autoSyncOnLoad = false,
  availableStyles,
  userName,
  digestOptIn = false,
  digestContactEmail = null,
  digestContactEmailVerified = false,
  accountEmail = null,
  researchEnabled,
  researchConsent = false,
  published,
  publicSlug,
  publicIndexable,
  publicListUnderAffiliation = false,
  publicAffiliationRorId = null,
  publicInstitutionPage = NO_INSTITUTION_PAGE,
  publicEmbedding,
  signOutAction,
}: CvWorkspaceProps) {
  const [cv, setCv] = useState<CanonicalCv | null>(initialCv);
  const [syncReport, setSyncReport] = useState<SyncReport | null>(initialSyncReport);
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // True when a sync (the server's first auto-sync, or a manual retry) failed and
  // we have no CV to show — drives the distinct, retryable error state.
  const [syncError, setSyncError] = useState(initialSyncFailed);
  const [status, setStatus] = useState("");
  // Outcome of the current status message, so the top bar can show a green/red
  // dot instead of the same neutral one for both "Saved." and "Sync failed."
  const [statusKind, setStatusKind] = useState<"ok" | "error" | "">("");
  const showStatus = useCallback((message: string, kind: "ok" | "error" | "" = "") => {
    setStatus(message);
    setStatusKind(message ? kind : "");
  }, []);
  // Owned here, as the account menu forgets its own state when it closes and the
  // one-time offer below changes the same settings.
  const [digest, setDigest] = useState<DigestSettings>({
    optIn: digestOptIn,
    contactEmail: digestContactEmail,
    contactEmailVerified: digestContactEmailVerified,
  });
  const [exportFormat, setExportFormat] = useState<ExportFormat>("pdf");
  // True while an export is being produced + downloaded (the PDF render is the
  // slow one) so the Export button can disable + show progress instead of looking
  // frozen and inviting re-clicks.
  const [exporting, setExporting] = useState(false);
  // Armed after a successful document export (when the CV is presentable) to
  // surface the publish nudge. Resets on reload so we never nag — only a fresh
  // export re-arms it, and dismissal persists per browser inside the nudge.
  const [exportNudgeArmed, setExportNudgeArmed] = useState(false);
  // Which pane is visible on narrow screens (both show side-by-side on desktop).
  const [pane, setPane] = useState<"editor" | "preview">("editor");
  // Which surface the preview renders: the document (export) render, or the
  // living public page (which applies the chosen animated publicStyle).
  const [previewSurface, setPreviewSurface] = useState<"document" | "public">("document");
  // Desktop-only: editor and preview side-by-side (default) or stacked
  // (editor above preview). A client preference (localStorage), not part of the
  // CV; ignored on mobile, where the pane tabs take over.
  const [previewLayout, setPreviewLayout] = useState<PreviewLayout>("split");
  // Publish state is owned here (seeded from the server props) so toggling it in
  // the Publish menu updates the top-bar indicator and the publish nudge live,
  // rather than going stale until the next page load.
  const [publishState, setPublishState] = useState<PublishSnapshot>({
    published,
    slug: publicSlug,
    indexable: publicIndexable,
    listUnderAffiliation: publicListUnderAffiliation,
    affiliationRorId: publicAffiliationRorId,
    institutionPage: publicInstitutionPage,
    embedding: publicEmbedding,
  });

  // The institution-page picker (and the OAI set key) are derived from the
  // STORED document, and the consent is validated against it — so after a save
  // or a sync the publish state can be stale (a position edited moments ago is
  // not yet offered). Re-read it after each successful write; PublishControls
  // re-seeds from these props on its next open. Best-effort: a failure or an
  // unexpected shape leaves the current state in place.
  const refreshPublishState = useCallback(async () => {
    try {
      const res = await fetch("/api/cv/publish");
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (!isPublishState(data)) return;
      setPublishState({
        published: data.published,
        slug: data.publicSlug,
        indexable: data.indexable,
        listUnderAffiliation: data.listUnderAffiliation,
        affiliationRorId: data.affiliationRorId,
        institutionPage: {
          showOnInstitutionPage: data.showOnInstitutionPage,
          consentedRorIds: data.consentedRorIds,
          currentAffiliations: data.currentAffiliations,
          visibleCurrentRorIds: data.visibleCurrentRorIds,
          lapsedRorIds: data.lapsedRorIds,
          shareReconciliationRows: data.shareReconciliationRows,
        },
        ...embeddingFromResponse(data),
      });
    } catch {
      /* best-effort */
    }
  }, []);

  // Refs let the debounced auto-save read the latest document and avoid
  // overlapping writes without re-creating the debounce timer on every keystroke.
  const cvRef = useRef(cv);
  cvRef.current = cv;
  const savingRef = useRef(false);
  // What the server may hold, oldest first: the last document it is known to have
  // stored, then every one sent since. They tell an edit from what a sync brings.
  // Between them, each version that removed a section: added again, a section no longer
  // shows that what it held was removed.
  const sentRef = useRef<CanonicalCv[]>(initialCv ? [initialCv] : []);
  const syncRunningRef = useRef(false);
  const saveInFlightRef = useRef<Promise<unknown> | null>(null);
  // The document whose save last failed: the auto-save must not retry it.
  const failedSaveRef = useRef<CanonicalCv | null>(null);
  // Lets the sync banner jump the editor to a "to review" item across components.
  const editorRef = useRef<CvEditorHandle>(null);

  // INTERFACE language — independent of the CV's own (rendered) language. It's a
  // client preference (localStorage), not part of the CV document. Initial value
  // mirrors the CV's language so first paint is sensible; a saved choice (read
  // after mount to avoid hydration mismatch) overrides it.
  const [uiLocale, setUiLocale] = useState<Locale>(asLocale(initialCv?.display.locale));
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(UI_LOCALE_KEY);
      if (saved) setUiLocale(asLocale(saved));
    } catch {
      /* storage unavailable — keep the default */
    }
  }, []);
  const changeUiLocale = useCallback((value: string) => {
    const next = asLocale(value);
    setUiLocale(next);
    try {
      window.localStorage.setItem(UI_LOCALE_KEY, next);
    } catch {
      /* non-fatal */
    }
  }, []);

  // Restore the saved preview layout after mount (avoids a hydration mismatch).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PREVIEW_LAYOUT_KEY);
      if (saved === "split" || saved === "stacked") setPreviewLayout(saved);
    } catch {
      /* storage unavailable — keep the default */
    }
  }, []);
  const changePreviewLayout = useCallback((next: PreviewLayout) => {
    setPreviewLayout(next);
    try {
      window.localStorage.setItem(PREVIEW_LAYOUT_KEY, next);
    } catch {
      /* non-fatal */
    }
  }, []);

  // Debounced live preview whenever the document changes.
  useEffect(() => {
    if (!cv) {
      setPreviewHtml("");
      return;
    }
    setPreviewLoading(true);
    const handle = setTimeout(async () => {
      try {
        const data = (await apiFetch("/api/cv/preview", "POST", {
          document: cv,
          surface: previewSurface,
        })) as { html?: string };
        setPreviewHtml(data.html ?? "");
      } catch {
        // Preview is best-effort; leave the previous render in place.
      } finally {
        setPreviewLoading(false);
      }
    }, 350);
    return () => clearTimeout(handle);
  }, [cv, previewSurface]);

  const update = useCallback(
    (next: CanonicalCv) => {
      // Picking an animated public style flips the preview to the public page so
      // the choice is visible (it never shows on the document/export render).
      const prev = cvRef.current;
      if (
        prev &&
        next.display.publicStyle !== prev.display.publicStyle &&
        next.display.publicStyle !== "match"
      ) {
        setPreviewSurface("public");
      }
      const nextIds = new Set(next.sections.map((s) => s.id));
      if (prev?.sections.some((s) => !nextIds.has(s.id))) {
        sentRef.current = [...sentRef.current, next];
      }
      setCv(next);
      setDirty(true);
      showStatus("");
    },
    [showStatus],
  );

  // A DOI-claimed work is appended + SAVED server-side, so adopt the returned CV
  // and stay clean (no pending save) rather than marking the doc dirty.
  const handleClaimAdded = useCallback(
    (next: CanonicalCv) => {
      sentRef.current = syncRunningRef.current ? [...sentRef.current, next] : [next];
      setCv(next);
      setDirty(false);
      showStatus(t(uiLocale, "savedStatus"), "ok");
    },
    [uiLocale, showStatus],
  );

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!cv || savingRef.current) return false;
    const snapshot = cv;
    savingRef.current = true;
    sentRef.current = [...sentRef.current, snapshot];
    setSaving(true);
    showStatus("");
    try {
      const request = apiFetch("/api/cv", "PATCH", { document: snapshot });
      saveInFlightRef.current = request;
      await request;
      failedSaveRef.current = null;
      if (!syncRunningRef.current) {
        const stored = sentRef.current.lastIndexOf(snapshot);
        sentRef.current = stored < 0 ? [snapshot] : sentRef.current.slice(stored);
      }
      // Only report the document as saved if nothing was edited while the save
      // was in flight; otherwise the auto-save persists the newer one next.
      if (cvRef.current === snapshot) {
        setDirty(false);
        showStatus(t(uiLocale, "savedStatus"), "ok");
      }
      void refreshPublishState();
      return true;
    } catch (err) {
      // Leave the document dirty so the Save button + navigate-away guard still
      // protect the edit; do not auto-retry in a loop.
      failedSaveRef.current = snapshot;
      showStatus(err instanceof Error ? err.message : t(uiLocale, "saveFailed"), "error");
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [cv, uiLocale, showStatus, refreshPublishState]);

  // Keep a stable handle to the latest save callback so the debounce effect
  // below doesn't reset its timer every time `cv`/`uiLocale` change.
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;

  // Auto-save: persist a short while after edits settle. Re-scheduled on every
  // edit (debounce), and when a save ends, so an edit made while it was in flight
  // is saved in turn. A successful save clears `dirty` when nothing was edited
  // meanwhile (which short-circuits this effect); a failed save, automatic or
  // not, leaves it dirty without auto-retrying — the next edit, or the Save
  // button, re-triggers it.
  useEffect(() => {
    if (!cv || !dirty || saving || cv === failedSaveRef.current) return;
    const handle = setTimeout(() => {
      void handleSaveRef.current();
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(handle);
  }, [cv, dirty, saving]);

  // Guard against losing unsaved edits (or an in-flight save) on navigate-away.
  useEffect(() => {
    if (!dirty && !saving) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty, saving]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    showStatus("");
    try {
      // The sync then starts from what that save holds: applied to the answer again,
      // an entry just added would come back beside the work the sync replaced it with.
      if (savingRef.current) await saveInFlightRef.current?.catch(() => undefined);
      syncRunningRef.current = true;
      const data = (await apiFetch("/api/cv/sync", "POST")) as {
        cv: CanonicalCv;
        report?: unknown;
      };
      // A save still in flight may put its older document over the synced one: wait for it,
      // so that what is on screen is saved over it.
      await saveInFlightRef.current?.catch(() => undefined);
      // A sync takes seconds, and runs by itself when the editor opens: what was
      // edited meanwhile stays, and the auto-save stores it.
      const sent = sentRef.current;
      const next = cvRef.current ? withLaterEdits(data.cv, [...sent, cvRef.current]) : data.cv;
      sentRef.current = [data.cv];
      cvRef.current = next;
      setCv(next);
      // Shape-validated: a report the client can't parse degrades to "none".
      setSyncReport(safeParseSyncReport(data.report));
      // A save sent meanwhile may also have replaced what the sync stored.
      setDirty(next !== data.cv || sent.length > 1);
      setSyncError(false);
      showStatus(t(uiLocale, "syncedStatus"), "ok");
      void refreshPublishState();
    } catch (err) {
      showStatus(err instanceof Error ? err.message : t(uiLocale, "syncFailed"), "error");
      // With no CV on screen, a transient status line is easy to miss and looks
      // like "you have no works" — surface a distinct, retryable error instead.
      if (!cvRef.current) setSyncError(true);
    } finally {
      syncRunningRef.current = false;
      setSyncing(false);
    }
  }, [uiLocale, showStatus, refreshPublishState]);

  // Freshness-gated background "sync on connect": when the server flags the CV as
  // stale on this open (> ~12h), refresh from the sources once after mount. The
  // cached CV is already on screen; the "what's new" banner appears when it lands.
  // The ref guards against React's dev double-invoke.
  const autoSyncRan = useRef(false);
  useEffect(() => {
    if (autoSyncRan.current || !autoSyncOnLoad || !initialCv) return;
    autoSyncRan.current = true;
    void handleSync();
  }, [autoSyncOnLoad, initialCv, handleSync]);

  // ── Onboarding sequencer ────────────────────────────────────────────────
  // The first-run prompts (the "what changed" sync banner, the next steps, the
  // publish nudge) used to stack and overwhelm. Show ONE at a
  // time, highest-priority first; dismissing the active one reveals the next.
  const hasPublications = !!cv?.sections.some(
    (s) => (s.type === "publications" || s.type === "preprints") && s.items.length > 0,
  );
  const [onboardingTick, setOnboardingTick] = useState(0);
  const [activeOnboarding, setActiveOnboarding] = useState<OnboardingStep | null>(null);
  const advanceOnboarding = useCallback(() => setOnboardingTick((n) => n + 1), []);
  // Two things that are NOT sequencer steps but must not be stacked on: the
  // research panel, which only the person opens (it never opens by itself),
  // and a freeze request carried in the URL, which reports its own visibility.
  const [researchOpen, setResearchOpen] = useState(false);
  const openResearch = useCallback(() => setResearchOpen(true), []);
  const closeResearch = useCallback(() => setResearchOpen(false), []);
  // The open study is reachable by all; a closed one only by those who can stop.
  const researchReachable = researchEnabled || researchConsent;
  const [freezeRequestOpen, setFreezeRequestOpen] = useState(false);
  // A yes to one of the two page asks leaves its confirmation on screen: the
  // offer of the email updates, which would replace it, waits for another visit.
  const [pageAskAnswered, setPageAskAnswered] = useState(false);
  const answerPublishPrompt = useCallback((next: typeof publishState) => {
    setPageAskAnswered(true);
    setPublishState(next);
  }, []);
  useEffect(() => {
    const read = (key: string): string | null => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    };
    const nextSteps = hasPublications && !isNextStepsDismissed();
    setActiveOnboarding(
      selectOnboardingStep({
        // On a first visit the next steps say what to do with the entries; the
        // first import's report (counts, and per-source review links) follows
        // once they are closed.
        syncReport:
          !!syncReport &&
          !(syncReport.initial && nextSteps) &&
          (syncReport.addedTotal > 0 || syncReport.removedTotal > 0) &&
          read(SYNC_REPORT_DISMISS_KEY) !== syncReport.syncedAt,
        nextSteps,
        indexing:
          !researchOpen &&
          !freezeRequestOpen &&
          shouldOfferIndexingPrompt(publishState, isIndexingPromptDismissed(publishState.slug)),
        institution:
          !researchOpen &&
          !freezeRequestOpen &&
          shouldOfferInstitutionPrompt(
            publishState,
            isPromptDismissed(publishState.institutionPage.visibleCurrentRorIds),
          ),
        digest:
          !researchOpen &&
          !freezeRequestOpen &&
          !pageAskAnswered &&
          !digest.optIn &&
          read(DIGEST_PROMPT_DISMISS_KEY) !== "1",
      }),
    );
    // onboardingTick re-reads localStorage after a dismissal advances the queue.
  }, [
    syncReport,
    hasPublications,
    onboardingTick,
    publishState,
    researchOpen,
    freezeRequestOpen,
    pageAskAnswered,
    digest.optIn,
  ]);

  // An export is the person's own signal that the CV is presentable, and the
  // offer that answers it is only on time right then. So it goes before whatever
  // onboarding prompt is still open, which returns once the offer is answered.
  const nudgeShowing = exportNudgeArmed && !publishState.published;
  const shownOnboarding = nudgeShowing ? null : activeOnboarding;

  const handleExport = useCallback(async () => {
    // Export uses the SAVED document — don't download a stale file if the
    // save failed.
    if (dirty) {
      const ok = await handleSave();
      if (!ok) return;
    }
    // Cookieless product signal: which export format. No personal/CV data.
    trackEvent("Export", { format: exportFormat });
    // Fetch the file as a blob (rather than navigating to it) so the button can
    // show progress during the slow PDF render AND a failure surfaces in-app
    // instead of dumping a raw API error page in the tab.
    setExporting(true);
    showStatus("");
    try {
      const res = await fetch(`/api/cv/export/${exportFormat}`);
      if (!res.ok) throw new Error(`export failed: ${res.status}`);
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const named = /filename="?([^";]+)"?/.exec(disposition);
      const filename = named?.[1]?.trim() || `cv.${exportFormat}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      // Just exported a finished document and the page isn't live yet — this is
      // the moment to offer a living public page (the nudge self-hides once
      // published or dismissed; raw data/grant-CV exports don't arm it).
      const isDocument = DOCUMENT_EXPORT_FORMATS.has(exportFormat);
      if (isDocument || GRANT_CV_EXPORT_FORMATS.has(exportFormat)) {
        // The CV is finished: the first-visit steps have done their work.
        dismissNextSteps();
        advanceOnboarding();
      }
      if (isDocument) {
        if (!publishState.published && !isPublishNudgeDismissed()) setExportNudgeArmed(true);
      }
    } catch {
      showStatus(t(uiLocale, "exportFailed"), "error");
    } finally {
      setExporting(false);
    }
  }, [
    dirty,
    handleSave,
    exportFormat,
    showStatus,
    uiLocale,
    publishState.published,
    advanceOnboarding,
  ]);

  // Deep-link from the Publish menu to the public-page-style picker: on a phone,
  // make sure the editor pane (not the preview) is showing, then jump the editor
  // to the Design part and reveal that group.
  const handleEditPublicStyle = useCallback(() => {
    setPane("editor");
    editorRef.current?.jumpToPublicStyle();
  }, []);

  // The first-visit steps open the place where each one is done.
  const highlightTimer = useRef<number | undefined>(undefined);
  const handleNextStep = useCallback((action: NextStepAction) => {
    if (action === "export") {
      // The button is disabled during a save or a sync, and then cannot take the
      // focus; the format list beside it always can.
      const button = document.querySelector<HTMLButtonElement>(".export-btn:enabled");
      (button ?? document.querySelector<HTMLElement>(".export-format"))?.focus();
      // Browsers draw no focus ring after a click, so point at the controls too.
      // Taking the class off first replays the pulse on a second click.
      const controls = document.querySelector<HTMLElement>(".export-split");
      if (!controls) return;
      window.clearTimeout(highlightTimer.current);
      controls.classList.remove("publish-toggle-highlight");
      void controls.offsetWidth;
      controls.classList.add("publish-toggle-highlight");
      highlightTimer.current = window.setTimeout(
        () => controls.classList.remove("publish-toggle-highlight"),
        HIGHLIGHT_MS,
      );
      return;
    }
    setPane("editor");
    editorRef.current?.openPart(action === "design" ? "design" : "content");
  }, []);

  return (
    <div className="cv-page" lang={uiLocale}>
      <a href="#cv-main" className="skip-link">
        {t(uiLocale, "skipToContent")}
      </a>
      {researchReachable && researchOpen ? (
        <ResearchParticipationPanel uiLocale={uiLocale} onClose={closeResearch} />
      ) : null}
      {/* PopoverGroup keeps one menu open at a time and renders the shared
          dismiss scrim as a sibling of the bar (so the bar stays clickable
          above it, the preview iframe is covered below it). */}
      <PopoverGroup>
        <TopBar
          userName={userName}
          locale={uiLocale}
          status={status}
          statusKind={statusKind}
          saving={saving}
          syncing={syncing}
          dirty={dirty}
          hasCv={!!cv}
          onSync={handleSync}
          onSave={handleSave}
          exportFormat={exportFormat}
          onExportFormatChange={setExportFormat}
          onExport={handleExport}
          exporting={exporting}
          onChangeLocale={changeUiLocale}
          published={publishState.published}
          publicSlug={publishState.slug}
          publicIndexable={publishState.indexable}
          publicListUnderAffiliation={publishState.listUnderAffiliation}
          publicAffiliationRorId={publishState.affiliationRorId}
          publicInstitutionPage={publishState.institutionPage}
          publicEmbedding={publishState.embedding}
          cv={cv}
          publicContact={
            cv?.display.publicContact ?? { email: false, phone: false, location: false }
          }
          onPublicContactChange={(next) => {
            if (cv) update(updateDisplay(cv, { publicContact: next }));
          }}
          readerViewEnabled={cv?.display.allowReaderMode ?? false}
          onPublishStateChange={setPublishState}
          onEditPublicStyle={handleEditPublicStyle}
          onOpenResearch={researchReachable ? openResearch : undefined}
          digestOptIn={digest.optIn}
          digestContactEmail={digest.contactEmail}
          digestContactEmailVerified={digest.contactEmailVerified}
          onDigestChange={setDigest}
          accountEmail={accountEmail}
          signOutAction={signOutAction}
        />
      </PopoverGroup>

      {cv ? (
        <>
          {/* A stateless freeze request in the URL (/cv?freeze=…): shows what the
              link asks for and offers the one-click freeze; nothing is sent back. */}
          <FreezeRequestBanner
            locale={uiLocale}
            published={publishState.published}
            slug={publishState.slug}
            onVisibilityChange={setFreezeRequestOpen}
          />
          <SyncReportBanner
            report={syncReport}
            locale={uiLocale}
            suppressed={shownOnboarding !== "syncReport"}
            onDismissed={advanceOnboarding}
            onFocusItem={(id) => editorRef.current?.jumpToItem(id)}
            cv={cv}
          />
          <NextSteps
            cv={cv}
            locale={uiLocale}
            show={hasPublications}
            suppressed={shownOnboarding !== "nextSteps"}
            onAction={handleNextStep}
            onDismissed={advanceOnboarding}
          />
          {/* Fires after a successful document export (armed in handleExport)
              and takes the place of any onboarding prompt still open, so the
              two never stack. */}
          <PublishNudge
            published={publishState.published}
            locale={uiLocale}
            suppressed={!nudgeShowing}
            onDismissed={() => setExportNudgeArmed(false)}
          />
          {/* The one-time institution ask — OWNER ONLY (this workspace never
              renders for the anonymous preview). Appears once the page is live
              and indexable and a current position is linked to a ROR record the
              CV is not yet listed under; nothing pre-ticked, nothing decided by
              silence. It is a late step of the onboarding sequencer, whose
              condition also covers the open research panel and a freeze
              request — so it never stacks with any of them. */}
          <IndexingPrompt
            locale={uiLocale}
            state={publishState}
            suppressed={
              shownOnboarding !== "indexing" &&
              (shownOnboarding !== null || researchOpen || freezeRequestOpen)
            }
            onDismissed={advanceOnboarding}
            onPublishStateChange={answerPublishPrompt}
          />
          <InstitutionListingPrompt
            locale={uiLocale}
            state={publishState}
            suppressed={shownOnboarding !== "institution"}
            onPublishStateChange={answerPublishPrompt}
          />
          {/* The email updates, offered once, after every other prompt. */}
          <DigestPrompt
            settings={digest}
            accountEmail={accountEmail}
            locale={uiLocale}
            suppressed={shownOnboarding !== "digest"}
            yielding={nudgeShowing || (shownOnboarding !== null && shownOnboarding !== "digest")}
            onSettingsChange={setDigest}
            onDismissed={advanceOnboarding}
          />
          {/* Mobile-only pane switch: on a phone the two panes stack and only
              the active one shows, so you don't scroll past the whole editor to
              reach the preview. On desktop both panes show and these hide. */}
          <div
            className="pane-tabs"
            aria-label={`${editorUi(uiLocale).tabEditor} / ${editorUi(uiLocale).tabPreview}`}
          >
            <button
              type="button"
              className={`pane-tab${pane === "editor" ? " is-active" : ""}`}
              aria-pressed={pane === "editor"}
              onClick={() => setPane("editor")}
            >
              {editorUi(uiLocale).tabEditor}
            </button>
            <button
              type="button"
              className={`pane-tab${pane === "preview" ? " is-active" : ""}`}
              aria-pressed={pane === "preview"}
              onClick={() => setPane("preview")}
            >
              {editorUi(uiLocale).tabPreview}
            </button>
          </div>
          {/* Desktop-only: choose whether the editor and preview sit side by side
              or stacked (editor above preview). Hidden on mobile, where the pane
              tabs above govern the single-pane view. */}
          <div className="layout-toggle" role="group" aria-label={editorUi(uiLocale).layoutLabel}>
            <button
              type="button"
              className={`layout-toggle-btn${previewLayout === "split" ? " is-active" : ""}`}
              aria-pressed={previewLayout === "split"}
              onClick={() => changePreviewLayout("split")}
            >
              {editorUi(uiLocale).layoutSideBySide}
            </button>
            <button
              type="button"
              className={`layout-toggle-btn${previewLayout === "stacked" ? " is-active" : ""}`}
              aria-pressed={previewLayout === "stacked"}
              onClick={() => changePreviewLayout("stacked")}
            >
              {editorUi(uiLocale).layoutStacked}
            </button>
          </div>
          <div
            className="cv-workspace"
            id="cv-main"
            data-active-pane={pane}
            data-layout={previewLayout}
          >
            <section className="cv-workspace-pane" data-pane="editor">
              <CvEditor
                ref={editorRef}
                cv={cv}
                availableStyles={availableStyles}
                uiLocale={uiLocale}
                onChange={update}
                onClaimAdded={handleClaimAdded}
                variant="regions"
                funderCrosswalk={funderCrosswalk}
                currentAffiliationCountry={currentAffiliationCountry}
              />
              {/* The study's entry in the editor: one small static link at the
                  foot of the pane, the same every visit (no badge, no prompt).
                  It invites taking part, so it goes when the study closes. */}
              {researchEnabled ? (
                <p className="research-entry">
                  <button type="button" className="link-btn" onClick={openResearch}>
                    {researchPanelStrings(uiLocale).entry}
                  </button>
                </p>
              ) : null}
            </section>
            <section className="cv-workspace-pane" data-pane="preview">
              {/* Toggle the preview between the document (export) render and the
                  living public page (which applies the chosen animated style). */}
              <div
                className="preview-surface"
                role="group"
                aria-label={editorUi(uiLocale).previewSurfaceLabel}
              >
                <span className="preview-surface-label">
                  {editorUi(uiLocale).previewSurfaceLabel}
                </span>
                <button
                  type="button"
                  className={`preview-surface-btn${previewSurface === "document" ? " is-active" : ""}`}
                  aria-pressed={previewSurface === "document"}
                  onClick={() => setPreviewSurface("document")}
                >
                  {editorUi(uiLocale).previewSurfaceDocument}
                </button>
                <button
                  type="button"
                  className={`preview-surface-btn${previewSurface === "public" ? " is-active" : ""}`}
                  aria-pressed={previewSurface === "public"}
                  onClick={() => setPreviewSurface("public")}
                >
                  {editorUi(uiLocale).previewSurfacePublic}
                </button>
              </div>
              <CvPreview
                html={previewHtml}
                loading={previewLoading}
                locale={uiLocale}
                pageFormat={cv.display.pageFormat}
                editable
              />
            </section>
          </div>
        </>
      ) : syncError ? (
        <div className="cv-empty cv-empty-error container" id="cv-main" role="alert">
          <h2>{t(uiLocale, "syncErrorTitle")}</h2>
          <p className="muted">{t(uiLocale, "syncErrorBody")}</p>
          <button type="button" className="btn btn-primary" onClick={handleSync} disabled={syncing}>
            {syncing ? t(uiLocale, "resyncing") : t(uiLocale, "syncRetry")}
          </button>
        </div>
      ) : (
        <div className="cv-empty container" id="cv-main">
          <h2>{t(uiLocale, "emptyTitle")}</h2>
          <p className="muted">{t(uiLocale, "emptyBody")}</p>
          <button type="button" className="btn btn-primary" onClick={handleSync} disabled={syncing}>
            {syncing ? t(uiLocale, "resyncing") : t(uiLocale, "syncFromOpenAlex")}
          </button>
        </div>
      )}
    </div>
  );
}
