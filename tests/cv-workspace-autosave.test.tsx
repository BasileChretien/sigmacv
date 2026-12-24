// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CvWorkspace from "@/components/CvWorkspace";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { updateOwner } from "@/lib/canonical/curate";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { t } from "@/lib/i18n";

// The autosave belongs to the workspace, not to the editor's controls: a stub
// editor with one button per edit keeps these tests on the save timing.
vi.mock("@/components/CvEditor", () => ({
  default: ({ cv, onChange }: { cv: CanonicalCv; onChange: (next: CanonicalCv) => void }) => (
    <>
      <button onClick={() => onChange(updateOwner(cv, { displayName: "First edit" }))}>
        edit 1
      </button>
      <button onClick={() => onChange(updateOwner(cv, { displayName: "Second edit" }))}>
        edit 2
      </button>
      <button onClick={() => onChange(cv)}>no-op edit</button>
    </>
  ),
}));

/** Comfortably past the workspace's 1.5 s autosave delay. */
const PAST_AUTOSAVE_MS = 2_000;

interface PendingSave {
  displayName: string;
  succeed: () => Promise<void>;
  fail: () => Promise<void>;
}

/** Every PATCH /api/cv made so far; each stays in flight until the test ends it. */
let saves: PendingSave[] = [];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const edit = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const savedNames = () => saves.map((s) => s.displayName);
const statusLine = () => document.querySelector(".tb-status")?.textContent ?? "";

function renderWorkspace() {
  const initialCv = buildCanonicalCv({
    id: "autosave",
    resolved: {
      orcid: "0000-0002-1825-0097",
      authorIds: ["A1"],
      displayName: "Before",
      metrics: {},
    },
    works: [],
    now: "2026-06-02T00:00:00.000Z",
  });
  render(
    <CvWorkspace
      initialCv={initialCv}
      availableStyles={["apa"]}
      userName="Ada Lovelace"
      researchEnabled={false}
      published={false}
      publicSlug={null}
      publicIndexable={false}
      signOutAction={async () => {}}
    />,
  );
}

beforeEach(() => {
  saves = [];
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (url !== "/api/cv" || init?.method !== "PATCH") return Promise.resolve(json({}));
      const { document: saved } = JSON.parse(String(init.body)) as { document: CanonicalCv };
      return new Promise<Response>((resolve) => {
        const end = (response: Response) => act(async () => resolve(response));
        saves.push({
          displayName: saved.owner.displayName,
          succeed: () => end(json({ ok: true })),
          fail: () => end(json({ error: "Server is down" }, 500)),
        });
      });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CvWorkspace — autosave", () => {
  it("saves an edit made during a slow save, once that save ends", async () => {
    renderWorkspace();
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit"]);

    edit("edit 2");
    await wait(PAST_AUTOSAVE_MS);
    // The first save is still running: writes never overlap.
    expect(savedNames()).toEqual(["First edit"]);

    await saves[0]!.succeed();
    // The newer edit is not stored yet, so nothing may say that it is.
    expect(statusLine()).not.toContain(t("en-US", "savedStatus"));

    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "Second edit"]);
    await saves[1]!.succeed();
    expect(statusLine()).toContain(t("en-US", "savedStatus"));

    await wait(10 * PAST_AUTOSAVE_MS);
    expect(saves).toHaveLength(2);
  });

  it("does not retry a failed save by itself, and saves again at the next edit", async () => {
    renderWorkspace();
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    await saves[0]!.fail();
    expect(statusLine()).toContain("Server is down");

    await wait(10 * PAST_AUTOSAVE_MS);
    expect(saves).toHaveLength(1);

    edit("edit 2");
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "Second edit"]);
  });

  it("does not retry by itself after a click on Save that fails", async () => {
    renderWorkspace();
    edit("edit 1");
    fireEvent.click(screen.getByRole("button", { name: t("en-US", "save") }));
    await saves[0]!.fail();

    await wait(10 * PAST_AUTOSAVE_MS);
    expect(saves).toHaveLength(1);
  });

  it("tries an edit made during a save that fails once, not in a loop", async () => {
    renderWorkspace();
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    edit("edit 2");
    await wait(PAST_AUTOSAVE_MS);
    await saves[0]!.fail();

    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "Second edit"]);
    await saves[1]!.fail();
    await wait(10 * PAST_AUTOSAVE_MS);
    expect(saves).toHaveLength(2);
  });

  it("settles after a change that leaves the saved document as it was", async () => {
    renderWorkspace();
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    await saves[0]!.succeed();

    edit("no-op edit");
    await wait(PAST_AUTOSAVE_MS);
    await saves[1]!.succeed();
    expect(statusLine()).toContain(t("en-US", "savedStatus"));
  });
});
