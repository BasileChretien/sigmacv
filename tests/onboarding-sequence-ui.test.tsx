// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CvWorkspace from "@/components/CvWorkspace";
import { COACHMARK_DISMISS_KEY } from "@/components/DisambiguationCoachmark";
import { CanonicalCvSchema, type CanonicalCv } from "@/lib/canonical/schema";
import { NO_INSTITUTION_PAGE } from "@/lib/cv/institutionConsent";
import type { SyncReport } from "@/lib/cv/syncReport";
import { researchPanelStrings } from "@/lib/i18n/researchPanel";
import { snapshotStrings } from "@/lib/i18n/snapshots";

afterEach(cleanup);
beforeEach(() => window.localStorage.clear());

function makeCv(): CanonicalCv {
  return CanonicalCvSchema.parse({
    schemaVersion: 2,
    id: "cv1",
    owner: { orcid: "0000-0002-7483-2489", openAlexAuthorIds: [], displayName: "Basile Chrétien" },
    display: {},
    sections: [
      {
        id: "publications",
        type: "publications",
        title: "Publications",
        visible: true,
        order: 0,
        items: [
          {
            id: "W1",
            source: "openalex",
            sourceId: "https://openalex.org/W1",
            csl: { id: "W1", type: "article-journal", title: "A paper" },
            included: true,
            notMine: false,
            order: 0,
            authoredBySelf: true,
            selfNameVariants: ["Chrétien"],
            meta: { year: 2020 },
          },
        ],
      },
    ],
    provenance: { generatedAt: "2026-06-11T00:00:00.000Z", sources: ["openalex"] },
  });
}

const CHANGED_REPORT: SyncReport = {
  syncedAt: "2026-06-16T10:00:00.000Z",
  initial: false,
  addedTotal: 2,
  removedTotal: 0,
  added: [{ sectionType: "publications", itemId: "W1", title: "A paper" }],
  reviewCandidates: 0,
};

const baseProps = {
  initialCv: makeCv(),
  initialSyncReport: CHANGED_REPORT,
  availableStyles: ["apa"],
  userName: "Basile Chrétien",
  researchEnabled: false,
  published: false,
  publicSlug: null,
  publicIndexable: false,
  signOutAction: async () => {},
};

describe("CvWorkspace — onboarding prompts show one at a time", () => {
  it("shows only the sync-report banner first (coachmark + nudge held back)", async () => {
    render(<CvWorkspace {...baseProps} />);
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    expect(document.querySelector(".coachmark")).toBeNull();
    expect(document.querySelector(".publish-nudge")).toBeNull();
  });

  it("advances sync-report → coachmark, then stops (no publish nudge in onboarding)", async () => {
    render(<CvWorkspace {...baseProps} />);
    // 1) sync report → dismiss → coachmark appears
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Dismiss"));
    await waitFor(() => expect(document.querySelector(".coachmark")).toBeTruthy());
    expect(document.querySelector(".sync-report-banner")).toBeNull();
    expect(document.querySelector(".publish-nudge")).toBeNull();

    // 2) coachmark → dismiss → no further prompt; the publish nudge is no longer
    //    part of onboarding (it now fires after a successful export instead).
    fireEvent.click(screen.getByText("Got it"));
    await waitFor(() => expect(document.querySelector(".coachmark")).toBeNull());
    expect(document.querySelector(".publish-nudge")).toBeNull();
  });
});

describe("CvWorkspace — the institution ask is last, and never stacks", () => {
  const NAGOYA = { rorId: "04chrp450", name: "Nagoya University" };
  /** Live, indexable page + a ROR-linked current position not yet listed. */
  const listable = {
    ...baseProps,
    initialSyncReport: { ...CHANGED_REPORT, addedTotal: 0, removedTotal: 0, added: [] },
    published: true,
    publicSlug: "ada-x7",
    publicIndexable: true,
    publicAffiliationRorId: NAGOYA.rorId,
    publicInstitutionPage: {
      ...NO_INSTITUTION_PAGE,
      currentAffiliations: [NAGOYA],
      visibleCurrentRorIds: [NAGOYA.rorId],
    },
  };
  const askCard = () => screen.queryByRole("region", { name: /list yourself under/i });

  it("waits for the coachmark, then asks", async () => {
    render(<CvWorkspace {...listable} />);
    // The coachmark is the higher-priority step: the ask waits.
    await waitFor(() => expect(document.querySelector(".coachmark")).toBeTruthy());
    expect(askCard()).toBeNull();
    fireEvent.click(screen.getByText("Got it"));
    await waitFor(() => expect(askCard()).not.toBeNull());
  });

  it("never opens the research panel by itself, and waits while the person has it open", async () => {
    window.localStorage.setItem(COACHMARK_DISMISS_KEY, "1");
    render(<CvWorkspace {...listable} researchEnabled />);
    // The study is open, yet nothing about it shows up on its own: the ask is free.
    await waitFor(() => expect(askCard()).not.toBeNull());
    expect(screen.queryByRole("dialog")).toBeNull();
    // The person opens the panel from the editor's link: the ask steps back…
    const rp = researchPanelStrings("en-US");
    fireEvent.click(screen.getByRole("button", { name: rp.entry }));
    const dialog = await screen.findByRole("dialog");
    expect(askCard()).toBeNull();
    // …and comes back once the panel is closed.
    fireEvent.click(within(dialog).getByRole("button", { name: rp.close }));
    await waitFor(() => expect(askCard()).not.toBeNull());
  });

  it("never stacks on a freeze request carried in the URL", async () => {
    window.localStorage.setItem(COACHMARK_DISMISS_KEY, "1");
    window.history.replaceState(null, "", "/cv?freeze=erc&preset=hiring");
    render(<CvWorkspace {...listable} />);
    await waitFor(() =>
      expect(document.querySelector('[data-testid="freeze-request"]')).toBeTruthy(),
    );
    expect(askCard()).toBeNull();
    fireEvent.click(screen.getByText(snapshotStrings("en-US").requestDismiss));
    await waitFor(() => expect(askCard()).not.toBeNull());
    window.history.replaceState(null, "", "/cv");
  });
});

describe("CvWorkspace — publish nudge fires after a document export", () => {
  const realFetch = global.fetch;
  const realCreate = (URL as { createObjectURL?: unknown }).createObjectURL;
  const realRevoke = (URL as { revokeObjectURL?: unknown }).revokeObjectURL;

  beforeEach(() => {
    // Stub the export download plumbing (jsdom implements neither).
    (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => "blob:mock";
    (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
    global.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/cv/export/")) {
        return {
          ok: true,
          blob: async () => new Blob(["%PDF"], { type: "application/pdf" }),
          headers: {
            get: (h: string) =>
              h === "Content-Disposition" ? 'attachment; filename="cv.pdf"' : null,
          },
        } as unknown as Response;
      }
      // Live-preview (and anything else) — best-effort, return empty html.
      return {
        ok: true,
        json: async () => ({ html: "" }),
        headers: { get: () => null },
      } as unknown as Response;
    }) as typeof fetch;
  });

  afterEach(() => {
    global.fetch = realFetch;
    (URL as { createObjectURL?: unknown }).createObjectURL = realCreate;
    (URL as { revokeObjectURL?: unknown }).revokeObjectURL = realRevoke;
  });

  it("surfaces the publish nudge after a successful PDF export, when unpublished", async () => {
    // Quiet the onboarding prompts so the nudge isn't held back: no sync changes,
    // coachmark already dismissed.
    window.localStorage.setItem(COACHMARK_DISMISS_KEY, "1");
    render(
      <CvWorkspace
        {...baseProps}
        initialSyncReport={{ ...CHANGED_REPORT, addedTotal: 0, removedTotal: 0, added: [] }}
      />,
    );
    // Nudge is hidden until an export arms it.
    await waitFor(() => expect(document.querySelector(".export-btn")).toBeTruthy());
    expect(document.querySelector(".publish-nudge")).toBeNull();

    fireEvent.click(document.querySelector(".export-btn") as HTMLButtonElement);

    await waitFor(() => expect(document.querySelector(".publish-nudge")).toBeTruthy(), {
      timeout: 3000,
    });
  });

  it("does NOT arm the nudge for a raw-data export (e.g. JSON)", async () => {
    window.localStorage.setItem(COACHMARK_DISMISS_KEY, "1");
    render(
      <CvWorkspace
        {...baseProps}
        initialSyncReport={{ ...CHANGED_REPORT, addedTotal: 0, removedTotal: 0, added: [] }}
      />,
    );
    await waitFor(() => expect(document.querySelector(".export-format")).toBeTruthy());
    // Switch the format to a non-document export, then export.
    fireEvent.change(document.querySelector(".export-format") as HTMLSelectElement, {
      target: { value: "json" },
    });
    fireEvent.click(document.querySelector(".export-btn") as HTMLButtonElement);

    // Give the export round-trip time to settle, then assert the nudge stayed away.
    await new Promise((r) => setTimeout(r, 200));
    expect(document.querySelector(".publish-nudge")).toBeNull();
  });
});

describe("CvWorkspace — the email updates are offered last, and once", () => {
  const offer = () => document.querySelector(".digest-prompt");

  it("waits for the coachmark, and a No is remembered", async () => {
    const props = { ...baseProps, initialSyncReport: null };
    const { unmount } = render(<CvWorkspace {...props} />);
    await waitFor(() => expect(document.querySelector(".coachmark")).toBeTruthy());
    expect(offer()).toBeNull();
    fireEvent.click(screen.getByText("Got it"));
    await waitFor(() => expect(offer()).toBeTruthy());
    fireEvent.click(screen.getByText("No, thanks"));
    await waitFor(() => expect(offer()).toBeNull());
    unmount();
    render(<CvWorkspace {...props} />);
    await waitFor(() => expect(document.querySelector(".cv-workspace")).toBeTruthy());
    expect(offer()).toBeNull();
  });

  it("is not made to someone who has them, and a yes shows in the account menu", async () => {
    window.localStorage.setItem(COACHMARK_DISMISS_KEY, "1");
    const props = { ...baseProps, initialSyncReport: null };
    const { unmount } = render(<CvWorkspace {...props} digestOptIn />);
    await waitFor(() => expect(document.querySelector(".cv-workspace")).toBeTruthy());
    expect(offer()).toBeNull();
    unmount();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) })),
    );
    render(<CvWorkspace {...props} />);
    fireEvent.click(await screen.findByText("Email me"));
    await screen.findByText(/Email updates are on/);
    fireEvent.click(screen.getByText("Close"));
    fireEvent.click(document.querySelector(".account-trigger")!);
    expect((screen.getByLabelText("Email updates") as HTMLInputElement).checked).toBe(true);
    vi.unstubAllGlobals();
  });
});
