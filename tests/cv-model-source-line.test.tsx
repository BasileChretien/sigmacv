// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import CvModelSourceLine from "@/components/CvModelSourceLine";
import {
  cvModelSourceDueOn,
  cvModelSources,
  type CvModelSource,
} from "@/lib/canonical/cvModelSources";
import { editorUi } from "@/lib/i18n/editorUi";

// A model whose two documents were read, and fall due, on different days: the
// live table may at any time hold none.
const { TWO_DAYS } = vi.hoisted(() => ({
  TWO_DAYS: [
    {
      document: "Call A",
      url: "https://funder.example/a",
      lastVerified: "2026-10-16",
      recheckBy: "2027-07-01",
    },
    {
      document: "Call B",
      url: "https://funder.example/b",
      lastVerified: "2027-01-02",
      recheckBy: "2027-12-15",
    },
  ],
}));
vi.mock("@/lib/canonical/cvModelSources", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/canonical/cvModelSources")>();
  return {
    ...real,
    cvModelSources: (id: string): readonly CvModelSource[] =>
      id === "two-days" ? TWO_DAYS : real.cvModelSources(id),
  };
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const READ_ON = new Date("2026-10-20T09:00:00Z");

describe("CvModelSourceLine", () => {
  it("renders nothing for a model never read against a funder document", () => {
    const { container } = render(
      <CvModelSourceLine modelId="nih" locale="en-US" strings={editorUi("en-US")} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("links each funder document, joined the locale's way, with the day it was read", () => {
    vi.useFakeTimers({ now: READ_ON });
    render(<CvModelSourceLine modelId="anr" locale="en-US" strings={editorUi("en-US")} />);
    const docs = cvModelSources("anr");
    for (const d of docs) {
      expect(screen.getByRole("link", { name: d.document }).getAttribute("href")).toBe(d.url);
    }
    const line = screen.getByText(/Checked against/);
    expect(line.textContent).toBe(
      `Checked against ${docs[0]!.document} and ${docs[1]!.document} on October 16, 2026.`,
    );
  });

  it("follows the locale's word order, list joining and date format", () => {
    vi.useFakeTimers({ now: READ_ON });
    render(<CvModelSourceLine modelId="frm" locale="fr-FR" strings={editorUi("fr-FR")} />);
    const [first, second] = cvModelSources("frm");
    expect(screen.getByText(/Vérifié d’après/).textContent).toBe(
      `Vérifié d’après ${first!.document} et ${second!.document} le 16 octobre 2026.`,
    );
  });

  it.each([
    [
      "none is due",
      "2027-01-03",
      "Checked against Call A on October 16, 2026. Checked against Call B on January 2, 2027.",
    ],
    [
      "only the first is due",
      "2027-07-01",
      "Checked against Call A on October 16, 2026. The funder may have changed its rules since. " +
        "Checked against Call B on January 2, 2027.",
    ],
    [
      "both are due",
      "2027-12-15",
      "Checked against Call A on October 16, 2026. The funder may have changed its rules since. " +
        "Checked against Call B on January 2, 2027. The funder may have changed its rules since.",
    ],
  ])("gives each document its own reading day when %s", (_case, today, text) => {
    vi.useFakeTimers({ now: new Date(`${today}T09:00:00Z`) });
    render(<CvModelSourceLine modelId="two-days" locale="en-US" strings={editorUi("en-US")} />);
    expect(screen.getByText(/Checked against/).textContent).toBe(text);
    expect(screen.getByRole("link", { name: "Call B" }).getAttribute("href")).toBe(
      "https://funder.example/b",
    );
  });

  it("says the funder may have changed its rules once the reading is due", () => {
    vi.useFakeTimers({
      now: new Date(`${cvModelSourceDueOn(cvModelSources("anr")[0]!)}T08:00:00Z`),
    });
    render(<CvModelSourceLine modelId="anr" locale="en-US" strings={editorUi("en-US")} />);
    expect(screen.getByText(/Checked against/).textContent).toMatch(
      /The funder may have changed its rules since\.$/,
    );
  });
});
