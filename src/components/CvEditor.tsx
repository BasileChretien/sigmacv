"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { confirmAllMisattributed } from "@/lib/canonical/curate";
import { hasUnfilledNarrativeModules } from "@/lib/ai/sections";
import { asLocale } from "@/lib/i18n";
import { editorUi } from "@/lib/i18n/editorUi";
import CvHealthPanel, { type CvHealthCategory } from "./CvHealthPanel";
import ProfilePanel from "./ProfilePanel";
import SectionsList, { type SectionsListHandle } from "./SectionsList";
import StyleControls from "./StyleControls";
import WorklistPanel from "./WorklistPanel";
import { DepositChipsContext, type DepositChips } from "./depositChipContext";
import { depositChips } from "@/lib/archiving/depositChips";
import { isoToday } from "@/lib/archiving/depositNow";
import type { DepositBasis } from "@/lib/archiving/depositRoutes";
import { toCrosswalk, type FunderRow } from "@/lib/funders/join";

/** The task clusters of the subdivided ("regions") editor layout. The fourth,
 *  "openAccess", holds the owner worklist — help with depositing closed papers,
 *  not curation of the CV — and exists for the owner only: the anonymous preview
 *  keeps the first three. */
type EditorPart = "content" | "design" | "profile" | "openAccess";
const EDITOR_PARTS: readonly EditorPart[] = ["profile", "design", "content", "openAccess"];
const PREVIEW_PARTS: readonly EditorPart[] = EDITOR_PARTS.filter((p) => p !== "openAccess");

/** A stable empty crosswalk (a fresh `[]` per render would defeat the worklist's memo). */
const NO_FUNDER_CROSSWALK: readonly FunderRow[] = [];

interface CvEditorProps {
  cv: CanonicalCv;
  availableStyles: string[];
  /** Interface language (independent of the CV's own rendered language). */
  uiLocale: string;
  onChange: (next: CanonicalCv) => void;
  /** A DOI-claimed work was added server-side; replace the CV with the saved one.
   *  Always supplied by CvWorkspace; optional so tests can omit it. */
  onClaimAdded?: (cv: CanonicalCv) => void;
  /**
   * Panel layout. `"classic"` (default) is the original single-scroll stack —
   * unchanged behaviour and DOM. `"regions"` subdivides the panel into Content /
   * Design / Profile parts with a persistent "needs attention" strip; opt-in so
   * the live editor can adopt it by flipping this one prop.
   */
  variant?: "classic" | "regions";
  /** No-login preview mode: hides the account-only add-by-DOI / import-.bib
   *  panels (they save server-side) and the owner worklist. Curation/styling
   *  stay fully available. */
  anonymous?: boolean;
  /** The OpenAlex funder crosswalk rows for the funders printed on the owner's
   *  works (owner-only, loaded by the page) — what the worklist joins the
   *  owner's grants through. Default: none (award-number matches only). */
  funderCrosswalk?: readonly FunderRow[];
  /** ISO-3166 code of the owner's current affiliation (owner-only, loaded by the
   *  page) — the worklist's deposit routes can follow it instead of each paper's. */
  currentAffiliationCountry?: string;
}

/** Imperative surface CvWorkspace uses to drive the sync banner's "jump to item". */
export interface CvEditorHandle {
  jumpToItem: (itemId: string) => void;
  /** Deep-link from the Publish menu: switch to the Design part and reveal +
   *  scroll to the Public-page-style group. */
  jumpToPublicStyle: () => void;
  /** Open one part of the regions layout and put the focus on its tab. */
  openPart: (part: "content" | "design") => void;
}

const CvEditor = forwardRef<CvEditorHandle, CvEditorProps>(function CvEditor(
  {
    cv,
    availableStyles,
    uiLocale,
    onChange,
    onClaimAdded = () => {},
    variant = "classic",
    anonymous = false,
    funderCrosswalk = NO_FUNDER_CROSSWALK,
    currentAffiliationCountry,
  },
  ref,
) {
  // Editor chrome follows the INTERFACE language; the CV's own language is
  // cv.display.locale, edited via the "CV language" picker inside StyleControls.
  const locale = asLocale(uiLocale);
  const eu = editorUi(locale);

  // A funder-CV model can add empty narrative modules (R4RI / Résumé for
  // Researchers). While any is still blank, draw the writer to the Content region
  // (and, once there, to the specific empty sections — see SectionsList).
  const hasEmptyNarrative = hasUnfilledNarrativeModules(cv);

  // The sections list owns the curation + duplicate-review state; the editor only
  // needs a handle to it so the (out-of-list) CV-health panel can jump to a
  // flagged item. In the regions layout that jump must first switch to the
  // Content part so the target row is mounted + laid out before it scrolls.
  const sectionsRef = useRef<SectionsListHandle>(null);

  // Open on the first part (Profile) so the segmented control opens on its
  // leading tab; a CV-health jump still routes to Content (where the rows live).
  const [activePart, setActivePart] = useState<EditorPart>("profile");
  const tablistRef = useRef<HTMLDivElement>(null);
  // Bumped by jumpToPublicStyle() to (re)trigger the reveal effect below.
  const [publicStyleFocusTick, setPublicStyleFocusTick] = useState(0);
  // A new object per request, so asking for the same part twice focuses it twice.
  const [partToFocus, setPartToFocus] = useState<{ part: EditorPart } | null>(null);

  // The deposit routes' basis — each paper's affiliation, or the owner's
  // current one — lives here so the chips on the publication rows and the
  // worklist's actions read ONE choice. The chips exist for the owner only:
  // the anonymous preview computes none and provides no context, so no row
  // can show one (`depositChipContext.ts`).
  const [depositBasis, setDepositBasis] = useState<DepositBasis>("paper");
  const crosswalk = useMemo(() => toCrosswalk(funderCrosswalk), [funderCrosswalk]);
  // One date for the chips and the worklist's rows, fixed for the mount: the
  // two must never disagree, and a day rolling over mid-session is a reload away.
  const [today] = useState(isoToday);
  const chips = useMemo(
    () =>
      anonymous
        ? null
        : depositChips(
            cv,
            { basis: depositBasis, currentCountry: currentAffiliationCountry, crosswalk },
            today,
          ),
    [anonymous, cv, depositBasis, currentAffiliationCountry, crosswalk, today],
  );
  // The reverse jump: a chip opens the Open access tab at that work's worklist
  // row. The panel is always mounted (only hidden), so one frame after the tab
  // switch the row is laid out; the panel's disclosure is opened in case the
  // owner had folded it. A fresh object per jump re-runs the effect even for
  // the row already focused.
  const [worklistFocus, setWorklistFocus] = useState<{ itemId: string } | null>(null);
  const jumpToWorklist = useCallback((itemId: string) => {
    setActivePart("openAccess");
    setWorklistFocus({ itemId });
  }, []);
  useEffect(() => {
    if (!worklistFocus) return;
    const frame = window.requestAnimationFrame(() => {
      const row = [...document.querySelectorAll<HTMLElement>("[data-worklist-item]")].find(
        (el) => el.dataset.worklistItem === worklistFocus.itemId,
      );
      if (!row) return;
      const panel = row.closest<HTMLDetailsElement>("details.cv-worklist");
      if (panel) panel.open = true;
      // A row inside a fold of the panel (the second or third list): open it too.
      const fold = row.closest<HTMLDetailsElement>("details");
      if (fold && fold !== panel) fold.open = true;
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [worklistFocus]);
  const depositChipsValue = useMemo<DepositChips | null>(
    () => (chips ? { chips, jumpToWorklist } : null),
    [chips, jumpToWorklist],
  );

  // A placeholder line in the preview links to `#cv-edit=<sectionId>` (see
  // CvPreview's sandbox note): open the Content part at that section, then clear
  // the fragment so the next click on the same placeholder fires again.
  useEffect(() => {
    const onHash = () => {
      const m = /^#cv-edit=(.+)$/.exec(window.location.hash);
      if (!m) return;
      // A malformed %-escape in a typed or shared URL makes decodeURIComponent
      // throw; treat it as no section, but still clear the fragment.
      let sectionId: string | null = null;
      try {
        sectionId = decodeURIComponent(m[1]!);
      } catch {
        sectionId = null;
      }
      if (sectionId) {
        setActivePart("content");
        sectionsRef.current?.jumpToSection(sectionId);
      }
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // A jump to a specific item (the sync banner in CvWorkspace, the owner
  // worklist's rows) routes through the Content part first so the target row is
  // mounted before it scrolls.
  const jumpToItem = (itemId: string) => {
    setActivePart("content");
    sectionsRef.current?.jumpToItem(itemId);
  };
  useImperativeHandle(ref, () => ({
    jumpToItem,
    // Deep-link from the Publish menu: open the Design part, then (in the effect
    // below, once that panel is visible) reveal + scroll to the public-style group.
    jumpToPublicStyle: () => {
      setActivePart("design");
      setPublicStyleFocusTick((n) => n + 1);
    },
    openPart: (part) => {
      setActivePart(part);
      setPartToFocus({ part });
    },
  }));

  // Focus the tab openPart() asked for. In an effect, because on a phone the host
  // brings the editor pane back in the same update, and until that is rendered
  // the tab is hidden and cannot take the focus.
  useEffect(() => {
    if (!partToFocus) return;
    const tab = tablistRef.current?.querySelector<HTMLButtonElement>(
      `#cv-part-tab-${partToFocus.part}`,
    );
    tab?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    tab?.focus({ preventScroll: true });
  }, [partToFocus]);

  // Reveal + scroll to the public-page-style group after a jumpToPublicStyle().
  // The Design panel is always mounted (toggled via `hidden`), so we wait one
  // frame for it to become visible, then locate the public-style group by the one
  // radiogroup that uses `aria-label` (the document-template gallery uses
  // `aria-labelledby`), open its <details> — which lazy-loads its thumbnails via
  // the existing onToggle — and scroll it into view. Reset to 0 so a later manual
  // visit to Design doesn't re-trigger the scroll.
  useEffect(() => {
    if (publicStyleFocusTick === 0 || activePart !== "design") return;
    const raf = requestAnimationFrame(() => {
      const gallery = document.querySelector(".template-gallery[aria-label]");
      if (gallery) {
        const group = gallery.closest("details.cv-style-group");
        if (group instanceof HTMLDetailsElement) group.open = true;
        (group ?? gallery).scrollIntoView({ behavior: "smooth", block: "start" });
      }
      setPublicStyleFocusTick(0);
    });
    return () => cancelAnimationFrame(raf);
  }, [publicStyleFocusTick, activePart]);

  const profilePanel = <ProfilePanel cv={cv} locale={locale} onChange={onChange} />;
  // The owner worklist ("Affiliations & open access"): its rows jump to the
  // sections list. In the regions layout it has its own "Open access" tab — it
  // is help with depositing papers, not curation of the CV — opened at once
  // (the tab is the disclosure) and never blank; in the classic layout it sits
  // collapsed above the sections and vanishes when empty, as before. OWNER-ONLY:
  // the no-login preview shows a visitor someone else's public record, who must
  // not see it — and it reads nothing an anonymous caller could consent to anyway.
  const worklistPanel = anonymous ? null : (
    <WorklistPanel
      cv={cv}
      locale={locale}
      funderCrosswalk={funderCrosswalk}
      currentAffiliationCountry={currentAffiliationCountry}
      depositBasis={depositBasis}
      onDepositBasisChange={setDepositBasis}
      today={today}
      onJump={jumpToItem}
      defaultOpen={variant === "regions"}
      whenEmpty={
        variant === "regions" ? (
          <p className="muted cv-worklist-empty">{eu.openAccessEmpty}</p>
        ) : undefined
      }
    />
  );
  const sectionsList = (
    <DepositChipsContext.Provider value={depositChipsValue}>
      <SectionsList
        ref={sectionsRef}
        cv={cv}
        locale={locale}
        onChange={onChange}
        onClaimAdded={onClaimAdded}
        anonymous={anonymous}
      />
    </DepositChipsContext.Provider>
  );

  if (variant === "classic") {
    return (
      <div className="cv-editor">
        {profilePanel}
        <StyleControls
          cv={cv}
          availableStyles={availableStyles}
          locale={locale}
          onChange={onChange}
          anonymous={anonymous}
        />
        <CvHealthPanel
          cv={cv}
          locale={locale}
          onResolve={(cat) => sectionsRef.current?.resolveHealth(cat)}
          onConfirmAllMisattributed={() => onChange(confirmAllMisattributed(cv))}
          ownerInsights={!anonymous}
        />
        {worklistPanel}
        {sectionsList}
      </div>
    );
  }

  // ── Regions layout ──────────────────────────────────────────────────────────
  const partLabel = (p: EditorPart): string =>
    p === "content"
      ? eu.regionContent
      : p === "design"
        ? eu.regionDesign
        : p === "openAccess"
          ? eu.regionOpenAccess
          : eu.regionProfile;
  // The tabs on offer: the owner's four, or the preview's three (no worklist).
  const parts = anonymous ? PREVIEW_PARTS : EDITOR_PARTS;

  /** A CV-health jump always lands in the Content part (where the rows live). */
  const jumpToHealth = (cat: CvHealthCategory) => {
    setActivePart("content");
    sectionsRef.current?.resolveHealth(cat);
  };

  // WAI-ARIA Tabs keyboard model: arrows move + activate (roving tabindex), with
  // Home/End to the ends. Focus follows selection so it's a single-tab-stop strip.
  const onTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const idx = parts.indexOf(activePart);
    let next = idx;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (idx + 1) % parts.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp")
      next = (idx - 1 + parts.length) % parts.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = parts.length - 1;
    else return;
    e.preventDefault();
    const target = parts[next]!;
    setActivePart(target);
    tablistRef.current?.querySelector<HTMLButtonElement>(`#cv-part-tab-${target}`)?.focus();
  };

  return (
    <div className="cv-editor cv-editor--regions">
      {/* Persistent "needs your attention" strip — always visible, never trapped
          inside a part. Renders nothing when there is nothing to act on. */}
      <CvHealthPanel
        cv={cv}
        locale={locale}
        onResolve={jumpToHealth}
        onConfirmAllMisattributed={() => onChange(confirmAllMisattributed(cv))}
        ownerInsights={!anonymous}
      />

      <div className="cv-part-tabs" role="tablist" aria-label={eu.regionsAria} ref={tablistRef}>
        {parts.map((p) => {
          const selected = activePart === p;
          // Pulse the Content tab when a funder-CV model has added narrative modules
          // that are still empty — but only while the user is elsewhere, to draw them
          // in. Once they're on Content, the empty sections themselves carry the cue.
          const attention = p === "content" && !selected && hasEmptyNarrative;
          return (
            <button
              key={p}
              type="button"
              role="tab"
              id={`cv-part-tab-${p}`}
              aria-selected={selected}
              aria-controls={`cv-part-panel-${p}`}
              tabIndex={selected ? 0 : -1}
              className={`cv-part-tab${selected ? " is-active" : ""}${
                attention ? " is-attention" : ""
              }`}
              onClick={() => setActivePart(p)}
              onKeyDown={onTabKeyDown}
            >
              {partLabel(p)}
            </button>
          );
        })}
      </div>

      <div
        className="cv-region"
        role="tabpanel"
        id="cv-part-panel-content"
        aria-labelledby="cv-part-tab-content"
        hidden={activePart !== "content"}
      >
        {sectionsList}
      </div>
      {anonymous ? null : (
        <div
          className="cv-region"
          role="tabpanel"
          id="cv-part-panel-openAccess"
          aria-labelledby="cv-part-tab-openAccess"
          hidden={activePart !== "openAccess"}
        >
          {worklistPanel}
        </div>
      )}
      <div
        className="cv-region"
        role="tabpanel"
        id="cv-part-panel-design"
        aria-labelledby="cv-part-tab-design"
        hidden={activePart !== "design"}
      >
        <StyleControls
          cv={cv}
          availableStyles={availableStyles}
          locale={locale}
          onChange={onChange}
          grouped
          anonymous={anonymous}
        />
      </div>
      <div
        className="cv-region"
        role="tabpanel"
        id="cv-part-panel-profile"
        aria-labelledby="cv-part-tab-profile"
        hidden={activePart !== "profile"}
      >
        {profilePanel}
      </div>
    </div>
  );
});

export default CvEditor;
