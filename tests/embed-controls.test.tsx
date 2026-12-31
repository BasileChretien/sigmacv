// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import PublishControls from "@/components/PublishControls";
import { buildCanonicalCv } from "@/lib/canonical/build";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { resolveEmbedding } from "@/lib/cv/embedConsent";
import { NO_INSTITUTION_PAGE } from "@/lib/cv/institutionConsent";
import { SUPPORTED_LOCALES } from "@/lib/i18n";
import { embedControlsStrings } from "@/lib/i18n/embedControls";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

/**
 * "Let other websites show a section of my CV": the fifth consent. It must be
 * off by default, open to no website when turned on, store only whole valid
 * lists, make "any website" a choice of its own, and never disturb the others.
 */

const s = embedControlsStrings("en-US");
const SITE = "https://www.unicaen.fr";
const fetchMock = vi.fn();
const onPublishStateChange = vi.fn();

const cv: CanonicalCv = buildCanonicalCv({
  id: "cv_embed_controls",
  resolved: {
    orcid: "0000-0002-7483-2489",
    authorIds: ["A5001069481", "A5136414971"],
    displayName: 'Ada "Test" Lovelace',
  } as never,
  works: worksFixture as unknown as OpenAlexWork[],
  now: "2026-06-02T00:00:00.000Z",
} as never);

/** The server: resolves a request as the real setter does (`resolveEmbedding`),
 *  and answers the whole state. */
let stored: { allowEmbedding: boolean; embedOrigins: string[] };

function show(over: Partial<typeof stored> = {}, props: Record<string, unknown> = {}) {
  stored = { allowEmbedding: false, embedOrigins: [], ...over };
  return render(
    <PublishControls
      initialPublished
      initialSlug="ada-x7"
      initialIndexable
      initialListUnderAffiliation
      initialAffiliationRorId="04chrp450"
      initialEmbedding={stored}
      cv={cv}
      locale="en-US"
      publicContact={{ email: false, phone: false, location: false }}
      onPublicContactChange={vi.fn()}
      onPublishStateChange={onPublishStateChange}
      {...props}
    />,
  );
}
const click = async (el: HTMLElement) => {
  await act(async () => {
    fireEvent.click(el);
  });
};
const lastBody = () => JSON.parse(fetchMock.mock.lastCall![1].body as string);
const list = () => screen.getByLabelText(/One address per line/) as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(list(), { target: { value } });
const code = () => (screen.getByTestId("embed-code") as HTMLTextAreaElement).value;

beforeEach(() => {
  fetchMock.mockReset();
  onPublishStateChange.mockReset();
  fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    stored = resolveEmbedding(body.published, stored, {
      allow: body.allowEmbedding,
      origins: body.embedOrigins,
    });
    return {
      ok: true,
      json: async () => ({
        published: body.published,
        publicSlug: "ada-x7",
        indexable: body.indexable,
        listUnderAffiliation: body.listUnderAffiliation,
        affiliationRorId: "04chrp450",
        ...NO_INSTITUTION_PAGE,
        ...stored,
      }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the switch", () => {
  it("is off by default, says what it shows, and hides its options", () => {
    show();
    expect((screen.getByLabelText(s.allow) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText(s.body)).toBeTruthy();
    expect(screen.queryByText(s.websites)).toBeNull();
  });

  it("is not offered before the page is published", () => {
    show({}, { initialPublished: false, initialSlug: null });
    expect(screen.queryByLabelText(s.allow)).toBeNull();
  });

  it("turns on for no website, sends only its own field, and tells the host", async () => {
    show();
    await click(screen.getByLabelText(s.allow));
    expect(lastBody()).toEqual({
      published: true,
      indexable: true,
      listUnderAffiliation: true,
      allowEmbedding: true,
    });
    expect((screen.getByLabelText(s.onlyListed) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(s.noneYet)).toBeTruthy();
    expect(onPublishStateChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ embedding: { allowEmbedding: true, embedOrigins: [] } }),
    );
  });

  it("turns off, leaving the list to the server", async () => {
    show({ allowEmbedding: true, embedOrigins: [SITE] });
    await click(screen.getByLabelText(s.allow));
    expect(lastBody()).toMatchObject({ allowEmbedding: false });
    expect(lastBody()).not.toHaveProperty("embedOrigins");
    expect(screen.queryByText(s.websites)).toBeNull();
  });

  it("stays as it was when the server refuses", async () => {
    show();
    fetchMock.mockResolvedValue({ ok: false });
    await click(screen.getByLabelText(s.allow));
    expect((screen.getByLabelText(s.allow) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

describe("the websites", () => {
  it("saves the list only on Save, normalised, and shows what was stored", async () => {
    show({ allowEmbedding: true });
    type("www.unicaen.fr/staff/ada\n\nlab.example.org");
    expect(fetchMock).not.toHaveBeenCalled();
    await click(screen.getByText(s.saveList));
    expect(lastBody().embedOrigins).toEqual([SITE, "https://lab.example.org"]);
    expect(lastBody()).not.toHaveProperty("allowEmbedding");
    expect(list().value).toBe(`${SITE}\nhttps://lab.example.org`);
    expect(screen.getByText(s.saved)).toBeTruthy();
    expect(screen.queryByText(s.noneYet)).toBeNull();
  });

  it("names a wrong line and sends nothing, then clears the error on edit", async () => {
    show({ allowEmbedding: true, embedOrigins: [SITE] });
    type(`${SITE}\nhttp://plain.org`);
    await click(screen.getByText(s.saveList));
    expect(screen.getByRole("alert").textContent).toBe(
      "This is not an https:// website address: http://plain.org",
    );
    expect(list().getAttribute("aria-invalid")).toBe("true");
    expect(fetchMock).not.toHaveBeenCalled();
    type(SITE);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses more than ten", async () => {
    show({ allowEmbedding: true });
    type(Array.from({ length: 11 }, (_, i) => `s${i}.example.org`).join("\n"));
    await click(screen.getByText(s.saveList));
    expect(screen.getByRole("alert").textContent).toBe("List 10 websites at most.");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not claim a save the server refused", async () => {
    show({ allowEmbedding: true });
    type(SITE);
    fetchMock.mockResolvedValue({ ok: false });
    await click(screen.getByText(s.saveList));
    expect(screen.queryByText(s.saved)).toBeNull();
    expect(list().value).toBe(SITE);
  });

  it("makes any website a choice of its own, and going back narrows at once", async () => {
    show({ allowEmbedding: true, embedOrigins: [SITE] });
    await click(screen.getByLabelText(s.anyWebsite));
    expect(lastBody().embedOrigins).toEqual(["*"]);
    expect(screen.queryByText(s.listLabel)).toBeNull();
    await click(screen.getByLabelText(s.onlyListed));
    expect(lastBody().embedOrigins).toEqual([SITE]);
  });

  it("goes back to the saved list, never to what was typed without Save", async () => {
    show({ allowEmbedding: true });
    type("typed.example.org");
    await click(screen.getByLabelText(s.anyWebsite));
    await click(screen.getByLabelText(s.onlyListed));
    expect(lastBody().embedOrigins).toEqual([]);
    // What was typed is still there to save.
    expect(list().value).toBe("typed.example.org");
    await click(screen.getByText(s.saveList));
    type("other.example.org");
    await click(screen.getByLabelText(s.anyWebsite));
    await click(screen.getByLabelText(s.onlyListed));
    expect(lastBody().embedOrigins).toEqual(["https://typed.example.org"]);
  });

  it("goes back to no website when any website was already stored on opening", async () => {
    show({ allowEmbedding: true, embedOrigins: ["*"] });
    await click(screen.getByLabelText(s.onlyListed));
    expect(lastBody().embedOrigins).toEqual([]);
  });

  it("forgets any website when the switch goes off, and opens to none when it is on again", async () => {
    show({ allowEmbedding: true, embedOrigins: ["*"] });
    await click(screen.getByLabelText(s.allow));
    await click(screen.getByLabelText(s.allow));
    expect((screen.getByLabelText(s.onlyListed) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(s.noneYet)).toBeTruthy();
  });

  it("never shows the stored any-website mark as a list entry", () => {
    show({ allowEmbedding: true, embedOrigins: ["*"] });
    expect((screen.getByLabelText(s.anyWebsite) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText(/One address per line/)).toBeNull();
  });
});

describe("the code to paste", () => {
  it("frames the chosen section and length, with the name escaped", () => {
    show({ allowEmbedding: true, embedOrigins: [SITE] });
    expect(code()).toContain(`src="${window.location.origin}/p/ada-x7/embed?section=publications"`);
    expect(code()).toContain("Ada &quot;Test&quot; Lovelace");
    fireEvent.change(screen.getByLabelText(s.howMany), { target: { value: "5" } });
    expect(code()).toContain("section=publications&amp;limit=5");
    expect(screen.getByText(s.open).getAttribute("href")).toBe(
      "/p/ada-x7/embed?section=publications&limit=5",
    );
  });

  it("offers a written section, without a length", () => {
    const base = cv.sections.find((x) => x.type === "publications")!;
    const written = {
      ...cv,
      sections: [
        base,
        {
          ...base,
          id: "statement:1:2",
          type: "statement",
          title: "My research",
          items: [],
          body: "Text.",
        },
      ],
    } as unknown as CanonicalCv;
    show({ allowEmbedding: true, embedOrigins: [SITE] }, { cv: written });
    fireEvent.change(screen.getByLabelText(s.section), { target: { value: "statement:1:2" } });
    expect(code()).toContain("section=statement%3A1%3A2");
    expect(code()).not.toContain("limit");
    expect(screen.queryByLabelText(s.howMany)).toBeNull();
  });

  it("says so when the public page has nothing to show", () => {
    const empty = { ...cv, sections: cv.sections.map((x) => ({ ...x, visible: false })) };
    show({ allowEmbedding: true, embedOrigins: [SITE] }, { cv: empty });
    expect(screen.getByText(s.noSection)).toBeTruthy();
    expect(screen.queryByTestId("embed-code")).toBeNull();
  });

  it("copies the code, and stays quiet when the clipboard is unavailable", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    show({ allowEmbedding: true, embedOrigins: [SITE] });
    await click(screen.getByText(s.copy));
    expect(writeText).toHaveBeenCalledWith(code());
    expect(screen.getByText(s.copied)).toBeTruthy();
    cleanup();
    writeText.mockRejectedValue(new Error("no"));
    show({ allowEmbedding: true, embedOrigins: [SITE] });
    await click(screen.getByText(s.copy));
    expect(screen.queryByText(s.copied)).toBeNull();
  });
});

describe("the wording", () => {
  it("is complete in ten languages, with every placeholder and falls back to English", () => {
    for (const loc of SUPPORTED_LOCALES) {
      const x = embedControlsStrings(loc);
      for (const [k, v] of Object.entries(x)) expect(v.length, `${loc}.${k}`).toBeGreaterThan(0);
      for (const v of [x.listLabel, x.tooMany, x.first]) expect(v, loc).toContain("{n}");
      expect(x.notAWebsite, loc).toContain("{site}");
      expect(x.body, loc).toContain("SigmaCV");
      if (loc !== "en-US") expect(x.allow).not.toBe(s.allow);
    }
    expect(embedControlsStrings("xx-XX")).toEqual(s);
  });
});
