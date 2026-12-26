// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import CvWorkspace from "@/components/CvWorkspace";
import { NEXT_STEPS_DISMISS_KEY } from "@/components/NextSteps";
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
  it("shows only the sync-report banner first (next steps + nudge held back)", async () => {
    render(<CvWorkspace {...baseProps} />);
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    expect(document.querySelector(".next-steps")).toBeNull();
    expect(document.querySelector(".publish-nudge")).toBeNull();
  });

  it("advances sync-report → next steps, then stops (no publish nudge in onboarding)", async () => {
    render(<CvWorkspace {...baseProps} />);
    // 1) sync report → dismiss → next steps appears
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    fireEvent.click(screen.getByLabelText("Dismiss"));
    await waitFor(() => expect(document.querySelector(".next-steps")).toBeTruthy());
    expect(document.querySelector(".sync-report-banner")).toBeNull();
    expect(document.querySelector(".publish-nudge")).toBeNull();

    // 2) next steps → dismiss → no further prompt; the publish nudge is no longer
    //    part of onboarding (it now fires after a successful export instead).
    fireEvent.click(screen.getByText("Close"));
    await waitFor(() => expect(document.querySelector(".next-steps")).toBeNull());
    expect(document.querySelector(".publish-nudge")).toBeNull();
  });
});

describe("CvWorkspace — the first-visit steps", () => {
  const firstVisit = { ...baseProps, initialSyncReport: { ...CHANGED_REPORT, initial: true } };
  const card = () => document.querySelector<HTMLElement>(".next-steps");

  it("come before the first import's own report", async () => {
    render(<CvWorkspace {...firstVisit} />);
    await waitFor(() => expect(card()).toBeTruthy());
    expect(document.querySelector(".sync-report-banner")).toBeNull();
    fireEvent.click(screen.getByText("Close"));
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    expect(card()).toBeNull();
  });

  it("open the place where each step is done", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<CvWorkspace {...firstVisit} />);
    await waitFor(() => expect(card()).toBeTruthy());
    const tab = (part: string) => document.querySelector(`#cv-part-tab-${part}`);
    fireEvent.click(screen.getByText("See my entries"));
    expect(tab("content")?.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByText("Open Design"));
    expect(tab("design")?.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tab("design"));
    fireEvent.click(screen.getByText("Go to download"));
    expect(document.activeElement).toBe(document.querySelector(".export-btn"));
    expect(document.querySelector(".export-split.publish-toggle-highlight")).toBeTruthy();
  });

  it("focus the format list while the export button is disabled by a sync", async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(() => new Promise<Response>(() => {})) as typeof fetch;
    try {
      render(<CvWorkspace {...firstVisit} autoSyncOnLoad />);
      await waitFor(() => expect(card()).toBeTruthy());
      const button = document.querySelector<HTMLButtonElement>(".export-btn");
      await waitFor(() => expect(button?.disabled).toBe(true));
      fireEvent.click(screen.getByText("Go to download"));
      expect(document.activeElement).toBe(document.querySelector(".export-format"));
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("do not hold back the import report when storage cannot be read", async () => {
    const read = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      render(<CvWorkspace {...firstVisit} />);
      await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
      expect(card()).toBeNull();
    } finally {
      read.mockRestore();
    }
  });

  it("name what needs a decision, and ask nothing when nothing does", async () => {
    const { unmount } = render(<CvWorkspace {...firstVisit} />);
    await waitFor(() => expect(card()?.textContent).toContain("Nothing stands out"));
    expect(card()?.textContent).toContain("“Not mine”");
    unmount();
    const cv = makeCv();
    const [section] = cv.sections;
    const flagged = {
      ...cv,
      sections: [
        {
          ...section!,
          items: section!.items.map((i) => ({
            ...i,
            meta: { ...i.meta, reviewFlag: "likely-misattributed" as const },
          })),
        },
      ],
    };
    render(<CvWorkspace {...firstVisit} initialCv={flagged} />);
    await waitFor(() => expect(card()?.textContent).toContain("need your decision: 1"));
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

  it("waits for the next steps, then asks", async () => {
    render(<CvWorkspace {...listable} />);
    // The next steps is the higher-priority step: the ask waits.
    await waitFor(() => expect(document.querySelector(".next-steps")).toBeTruthy());
    expect(askCard()).toBeNull();
    fireEvent.click(screen.getByText("Close"));
    await waitFor(() => expect(askCard()).not.toBeNull());
  });

  it("never opens the research panel by itself, and waits while the person has it open", async () => {
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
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
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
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
    // next steps already dismissed.
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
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

  it("shows it to a new user too, in place of the prompts still open", async () => {
    render(<CvWorkspace {...baseProps} />);
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    fireEvent.click(document.querySelector(".export-btn") as HTMLButtonElement);
    await waitFor(() => expect(document.querySelector(".publish-nudge")).toBeTruthy());
    expect(document.querySelector(".sync-report-banner")).toBeNull();
    // Answered, it gives way to the banner; the first-visit steps are done.
    fireEvent.click(screen.getByText("Not now"));
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    expect(window.localStorage.getItem(NEXT_STEPS_DISMISS_KEY)).toBe("1");
  });

  it("leaves the open prompts alone when the nudge was already answered", async () => {
    window.localStorage.setItem("sigmacv:publish-nudge-dismissed-v2", "1");
    render(<CvWorkspace {...baseProps} />);
    await waitFor(() => expect(document.querySelector(".sync-report-banner")).toBeTruthy());
    fireEvent.click(document.querySelector(".export-btn") as HTMLButtonElement);
    await waitFor(() => expect(window.localStorage.getItem(NEXT_STEPS_DISMISS_KEY)).toBe("1"));
    expect(document.querySelector(".publish-nudge")).toBeNull();
    expect(document.querySelector(".sync-report-banner")).toBeTruthy();
  });

  it("ends the first-visit steps on a funder format, without offering a page", async () => {
    render(<CvWorkspace {...baseProps} initialSyncReport={{ ...CHANGED_REPORT, initial: true }} />);
    await waitFor(() => expect(document.querySelector(".next-steps")).toBeTruthy());
    fireEvent.change(document.querySelector(".export-format") as HTMLSelectElement, {
      target: { value: "erc" },
    });
    fireEvent.click(document.querySelector(".export-btn") as HTMLButtonElement);
    await waitFor(() => expect(document.querySelector(".next-steps")).toBeNull());
    expect(document.querySelector(".publish-nudge")).toBeNull();
  });

  it("does NOT arm the nudge for a raw-data export (e.g. JSON)", async () => {
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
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

  it("waits for the next steps, and a No is remembered", async () => {
    const props = { ...baseProps, initialSyncReport: null };
    const { unmount } = render(<CvWorkspace {...props} />);
    await waitFor(() => expect(document.querySelector(".next-steps")).toBeTruthy());
    expect(offer()).toBeNull();
    fireEvent.click(screen.getByText("Close"));
    await waitFor(() => expect(offer()).toBeTruthy());
    fireEvent.click(screen.getByText("No, thanks"));
    await waitFor(() => expect(offer()).toBeNull());
    unmount();
    render(<CvWorkspace {...props} />);
    await waitFor(() => expect(document.querySelector(".cv-workspace")).toBeTruthy());
    expect(offer()).toBeNull();
  });

  it("is not made to someone who has them, and a yes shows in the account menu", async () => {
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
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

  it("gives way to the page offer after an export, before and after a yes", async () => {
    window.localStorage.setItem(NEXT_STEPS_DISMISS_KEY, "1");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ ok: true }),
        blob: async () => new Blob(["x"]),
        headers: new Headers(),
      })),
    );
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const nudge = () => document.querySelector(".publish-nudge");
    const exportPdf = () =>
      fireEvent.click(document.querySelector(".export-btn") as HTMLButtonElement);
    const props = { ...baseProps, initialSyncReport: null };

    const { unmount } = render(<CvWorkspace {...props} />);
    await waitFor(() => expect(offer()).toBeTruthy());
    exportPdf();
    await waitFor(() => expect(nudge()).toBeTruthy());
    expect(offer()).toBeNull();
    fireEvent.click(screen.getByText("Not now"));
    await waitFor(() => expect(offer()).toBeTruthy());
    unmount();

    // Accepted, the offer still asks for an address: that step gives way too.
    window.localStorage.removeItem("sigmacv:publish-nudge-dismissed-v2");
    render(<CvWorkspace {...props} />);
    fireEvent.click(await screen.findByText("Email me"));
    await screen.findByText(/Email updates are on/);
    exportPdf();
    await waitFor(() => expect(nudge()).toBeTruthy());
    expect(offer()).toBeNull();
    fireEvent.click(screen.getByText("Not now"));
    await screen.findByText(/Email updates are on/);
    vi.unstubAllGlobals();
  });
});
