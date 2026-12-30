// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CvWorkspace from "@/components/CvWorkspace";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addSection, removeItem, removeSection, updateOwner } from "@/lib/canonical/curate";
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
      <button onClick={() => onChange(updateOwner(cv, { displayName: "Before" }))}>undo</button>
      <button onClick={() => onChange(removeItem(cv, cv.sections[0]!.id, "typed"))}>delete</button>
      <button onClick={() => onChange(holding("typed", "manual"))}>add</button>
      <button onClick={() => onChange(removeSection(cv, initialCv.sections[0]!.id))}>
        remove section
      </button>
      <button onClick={() => onChange(addSection(cv, initialCv.sections[0]!.type))}>
        add section
      </button>
      <button onClick={() => onChange(cv)}>no-op edit</button>
    </>
  ),
}));

/** Comfortably past the workspace's 1.5 s autosave delay. */
const PAST_AUTOSAVE_MS = 2_000;

interface PendingSave {
  displayName: string;
  notes: string | undefined;
  itemIds: string[];
  succeed: () => Promise<void>;
  fail: () => Promise<void>;
}

/** Every PATCH /api/cv made so far; each stays in flight until the test ends it. */
let saves: PendingSave[] = [];

/** How many syncs were asked for. */
let syncs = 0;

/** Ends the sync in flight with the document the server built. */
let endSync: (cv: CanonicalCv) => Promise<void> = async () => {};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const edit = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const savedNames = () => saves.map((s) => s.displayName);
const statusLine = () => document.querySelector(".tb-status")?.textContent ?? "";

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

/** The CV with one work in it; every such work has the same DOI. */
function holding(id: string, source: "manual" | "openalex"): CanonicalCv {
  const [first, ...others] = initialCv.sections;
  const work = {
    id,
    source,
    sourceId: id,
    authoredBySelf: true,
    selfNameVariants: [],
    included: true,
    order: 0,
    csl: { id, type: "article-journal", title: "Shared", DOI: "10.1/x" },
    meta: {},
  } as unknown as CanonicalCv["sections"][number]["items"][number];
  return { ...initialCv, sections: [{ ...first!, items: [work] }, ...others] };
}

function renderWorkspace({ autoSync = false, cv = initialCv } = {}) {
  render(
    <CvWorkspace
      initialCv={cv}
      availableStyles={["apa"]}
      userName="Ada Lovelace"
      researchEnabled={false}
      published={false}
      publicSlug={null}
      publicIndexable={false}
      signOutAction={async () => {}}
      autoSyncOnLoad={autoSync}
    />,
  );
}

beforeEach(() => {
  saves = [];
  syncs = 0;
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/cv/sync") {
        syncs += 1;
        return new Promise<Response>((resolve) => {
          endSync = (cv) => act(async () => resolve(json({ cv })));
        });
      }
      if (url !== "/api/cv" || init?.method !== "PATCH") return Promise.resolve(json({}));
      const { document: saved } = JSON.parse(String(init.body)) as { document: CanonicalCv };
      return new Promise<Response>((resolve) => {
        const end = (response: Response) => act(async () => resolve(response));
        saves.push({
          displayName: saved.owner.displayName,
          notes: saved.notes,
          itemIds: saved.sections.flatMap((s) => s.items.map((it) => it.id)),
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

describe("CvWorkspace — a sync that ends while the owner edits", () => {
  /** What the sync found, told apart by a field no edit here touches. */
  const synced: CanonicalCv = { ...initialCv, notes: "from the sync" };
  /** The same when the server had already stored "edit 1". */
  const withFirstEdit = updateOwner(synced, { displayName: "First edit" });

  it("keeps an edit the server had not seen, and saves it with what the sync found", async () => {
    renderWorkspace({ autoSync: true });
    edit("edit 1");
    await endSync(synced);
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit"]);
    expect(saves[0]!.notes).toBe("from the sync");
  });

  it("keeps an edit whose save reached the server too late for the sync", async () => {
    renderWorkspace({ autoSync: true });
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    await saves[0]!.succeed();
    await endSync(synced);
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "First edit"]);
    expect(saves[1]!.notes).toBe("from the sync");
  });

  it("keeps an edit undone after the sync had taken it in", async () => {
    renderWorkspace({ autoSync: true });
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    await saves[0]!.succeed();
    edit("undo");
    await endSync(withFirstEdit);
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "Before"]);
    expect(saves[1]!.notes).toBe("from the sync");
  });

  it("keeps an edit undone while its save was still in flight", async () => {
    renderWorkspace({ autoSync: true });
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    edit("undo");
    await endSync(withFirstEdit);
    await saves[0]!.succeed();
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "Before"]);
    expect(saves[1]!.notes).toBe("from the sync");
  });

  it("does not end while a save is in flight, so a second sync cannot bring back its edit", async () => {
    renderWorkspace({ autoSync: true });
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    edit("undo");
    await endSync(synced);
    expect(statusLine()).not.toContain(t("en-US", "syncedStatus"));
    await saves[0]!.succeed();
    expect(statusLine()).toContain(t("en-US", "syncedStatus"));
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "Before"]);
  });

  it("ends when the save in flight fails, and keeps the edit", async () => {
    renderWorkspace({ autoSync: true });
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    await endSync(synced);
    await saves[0]!.fail();
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "First edit"]);
    expect(saves[1]!.notes).toBe("from the sync");
  });

  it("keeps a work found with the DOI of an entry deleted and saved before the server looked", async () => {
    renderWorkspace({ autoSync: true, cv: holding("typed", "manual") });
    edit("delete");
    await wait(PAST_AUTOSAVE_MS);
    await saves[0]!.succeed();
    await endSync(holding("W9", "openalex"));
    await wait(PAST_AUTOSAVE_MS);
    expect(saves.map((s) => s.itemIds)).toEqual([[], ["W9"]]);
  });

  it("starts after the save in flight, so an entry that save holds is not added twice", async () => {
    renderWorkspace();
    edit("add");
    await wait(PAST_AUTOSAVE_MS);
    edit(t("en-US", "resync"));
    await wait(0);
    expect(syncs).toBe(0);
    expect(screen.getByRole("button", { name: t("en-US", "resyncing") })).toBeTruthy();
    await saves[0]!.succeed();
    expect(syncs).toBe(1);
    await endSync(holding("W9", "openalex"));
    await wait(PAST_AUTOSAVE_MS);
    expect(saves.map((s) => s.itemIds)).toEqual([["typed"]]);
  });

  it("starts even when the save in flight fails, and keeps the edit", async () => {
    renderWorkspace();
    edit("edit 1");
    await wait(PAST_AUTOSAVE_MS);
    edit(t("en-US", "resync"));
    await saves[0]!.fail();
    expect(syncs).toBe(1);
    await endSync(synced);
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["First edit", "First edit"]);
    expect(saves[1]!.notes).toBe("from the sync");
  });

  describe("when a section is removed, then added again", () => {
    const removeAndAdd = () => {
      edit("remove section");
      edit("add section");
    };
    const lastSaved = async () => {
      await endSync(holding("W9", "openalex"));
      await wait(PAST_AUTOSAVE_MS);
      return saves.at(-1)!.itemIds;
    };

    it("leaves out the work found for a typed entry it held, during a sync", async () => {
      renderWorkspace({ autoSync: true, cv: holding("typed", "manual") });
      removeAndAdd();
      expect(await lastSaved()).toEqual([]);
    });

    it("leaves it out just before a sync", async () => {
      renderWorkspace({ cv: holding("typed", "manual") });
      removeAndAdd();
      edit(t("en-US", "resync"));
      expect(await lastSaved()).toEqual([]);
    });

    it("leaves it out while the save before a sync is in flight", async () => {
      renderWorkspace({ cv: holding("typed", "manual") });
      edit("edit 1");
      await wait(PAST_AUTOSAVE_MS);
      removeAndAdd();
      edit(t("en-US", "resync"));
      await saves[0]!.succeed();
      expect(await lastSaved()).toEqual([]);
    });
  });

  it("does not take what was saved elsewhere for something the owner removed here", async () => {
    renderWorkspace({ autoSync: true });
    const elsewhere = { ...synced, owner: { ...synced.owner, displayName: "Elsewhere" } };
    await endSync(elsewhere);
    edit("no-op edit");
    await wait(PAST_AUTOSAVE_MS);
    expect(savedNames()).toEqual(["Elsewhere"]);
  });

  it("saves nothing when nothing was edited", async () => {
    renderWorkspace({ autoSync: true });
    await endSync(synced);
    await wait(10 * PAST_AUTOSAVE_MS);
    expect(saves).toHaveLength(0);
    expect(statusLine()).toContain(t("en-US", "syncedStatus"));
  });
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
