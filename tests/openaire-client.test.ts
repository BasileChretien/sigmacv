import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Mock the token exchange so no network/credential is needed.
const { getTokenMock } = vi.hoisted(() => ({ getTokenMock: vi.fn() }));
vi.mock("@/lib/openaire/auth", () => ({ getOpenaireAccessToken: getTokenMock }));

import { fetchOpenaireOutputs } from "@/lib/openaire/client";

const ORCID = "0000-0002-7483-2489";

/** An author as the v3 answer carries one, with how sure OpenAIRE is of the iD. */
const author = (value: string, scheme: string) => ({
  fullName: "A. Person",
  pid: { id: { scheme, value }, provenance: null },
});
const CONFIRMED = [author(ORCID, "orcid")];

function dataset(id: string, fields: Record<string, unknown>): Record<string, unknown> {
  return { id, type: "dataset", authors: CONFIRMED, ...fields };
}

beforeEach(() => {
  getTokenMock.mockResolvedValue("access-token");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchOpenaireOutputs", () => {
  it("returns [] for an empty ORCID without fetching", async () => {
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    expect(await fetchOpenaireOutputs("")).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it("fetches datasets + software by authorId on the v3 address, maps + dedups by id", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: unknown) => {
        const u = new URL(String(url));
        urls.push(u.toString());
        const type = u.searchParams.get("type");
        const results =
          type === "dataset"
            ? [
                dataset("oa::1", {
                  mainTitle: "Open Editors Plus 2026: Editorial Board Composition",
                  publicationDate: "2026-04-08",
                  publisher: "Zenodo",
                  pids: [{ scheme: "doi", value: "10.5281/zenodo.19468383" }],
                }),
                dataset("oa::1", { mainTitle: "dup", pids: [] }), // dup id dropped
                dataset("oa::2", { pids: [] }), // no title dropped
                dataset("oa::4", {
                  mainTitle: "Handle-only dataset",
                  pids: [{ scheme: "handle", value: "11234/x" }],
                }),
                null, // non-object element → mapProduct returns null
                dataset(999 as unknown as string, { mainTitle: "Numeric id" }), // non-string id → null
                dataset("oa::5", { mainTitle: "No pids field" }), // pids missing → non-array branch
              ]
            : type === "software"
              ? [
                  {
                    id: "oa::3",
                    mainTitle: "My research tool",
                    type: "software",
                    authors: CONFIRMED,
                    publicationDate: "2023-01-15",
                    publisher: "GitHub",
                    pids: [{ scheme: "doi", value: "10.5281/zenodo.999" }],
                  },
                ]
              : [];
        return new Response(JSON.stringify({ results }), { status: 200 });
      }),
    );

    const out = await fetchOpenaireOutputs(`https://orcid.org/${ORCID}`);
    const base = "https://api.openaire.eu/graph/v3/research-products";
    expect(urls.sort()).toEqual([
      `${base}?authorId=${ORCID}&type=dataset&pageSize=100`,
      `${base}?authorId=${ORCID}&type=software&pageSize=100`,
    ]);
    expect(out).toEqual([
      {
        openaireId: "oa::1",
        title: "Open Editors Plus 2026: Editorial Board Composition",
        type: "dataset",
        doi: "10.5281/zenodo.19468383",
        year: 2026,
        publisher: "Zenodo",
      },
      {
        openaireId: "oa::4",
        title: "Handle-only dataset",
        type: "dataset",
        doi: undefined,
        year: undefined,
        publisher: undefined,
      },
      {
        openaireId: "oa::5",
        title: "No pids field",
        type: "dataset",
        doi: undefined,
        year: undefined,
        publisher: undefined,
      },
      {
        openaireId: "oa::3",
        title: "My research tool",
        type: "software",
        doi: "10.5281/zenodo.999",
        year: 2023,
        publisher: "GitHub",
      },
    ]);
  });

  it("keeps only the products whose iD OpenAIRE holds as confirmed", async () => {
    // v3 also matches an iD read in another source's metadata ("orcid_pending"), which
    // v1 did not: 457 datasets on ORCID's own example iD.
    const other = author("0000-0001-5109-3700", "orcid");
    const results = [
      dataset("oa::pending", { mainTitle: "P", authors: [author(ORCID, "orcid_pending")] }),
      dataset("oa::someone-else", {
        mainTitle: "S",
        authors: [other, author(ORCID, "orcid_pending")],
      }),
      dataset("oa::no-authors", { mainTitle: "N", authors: null }),
      dataset("oa::no-pid", { mainTitle: "Q", authors: [{ fullName: "X", pid: null }, null] }),
      dataset("oa::kept", { mainTitle: "K", authors: [other, author(ORCID, "orcid")] }),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: unknown) => {
        const type = new URL(String(url)).searchParams.get("type");
        return new Response(JSON.stringify({ results: type === "dataset" ? results : [] }));
      }),
    );
    expect((await fetchOpenaireOutputs(ORCID)).map((o) => o.openaireId)).toEqual(["oa::kept"]);
  });

  /** The client's answer when the dataset search answers `body` and software nothing. */
  async function askedForDatasets(body: Record<string, unknown>) {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: unknown) => {
        const type = new URL(String(url)).searchParams.get("type");
        return new Response(JSON.stringify(type === "dataset" ? body : { results: [] }));
      }),
    );
    const onFailure = vi.fn();
    const ids = (await fetchOpenaireOutputs(ORCID, onFailure)).map((o) => o.openaireId);
    return { ids, reported: onFailure.mock.calls.length };
  }

  it("reports a list cut at the page size as incomplete, and still returns what it holds", async () => {
    // A confirmed product may be on the page not read: its stored entry must be kept.
    const results = [dataset("oa::1", { mainTitle: "One" })];
    expect(await askedForDatasets({ header: { numFound: 101 }, results })).toEqual({
      ids: ["oa::1"],
      reported: 1,
    });
    expect(await askedForDatasets({ header: { numFound: 1 }, results })).toEqual({
      ids: ["oa::1"],
      reported: 0,
    });
  });

  it("reports an answer whose authors it cannot read, instead of taking it for an empty list", async () => {
    const authors = [{ fullName: "A. Person", pid: { scheme: "orcid", value: ORCID } }];
    const results = [dataset("oa::1", { mainTitle: "One", authors })];
    expect(await askedForDatasets({ results })).toEqual({ ids: [], reported: 1 });
  });

  it("still returns software results when the dataset fetch fails to parse", async () => {
    // A dataset HTML error page → JSON.parse throws inside fetchOutputsOfType.
    // With per-fetch isolation, the (valid) software results must still survive
    // instead of being discarded by a Promise.all reject short-circuit.
    vi.stubGlobal(
      "fetch",
      vi.fn((url: unknown) => {
        const type = new URL(String(url)).searchParams.get("type");
        if (type === "dataset") return new Response("<html>503</html>", { status: 200 });
        return new Response(
          JSON.stringify({
            results: [
              {
                id: "oa::sw",
                type: "software",
                authors: CONFIRMED,
                mainTitle: "Survives",
                pids: [],
              },
            ],
          }),
          { status: 200 },
        );
      }),
    );
    const out = await fetchOpenaireOutputs(ORCID);
    expect(out).toEqual([
      {
        openaireId: "oa::sw",
        title: "Survives",
        type: "software",
        doi: undefined,
        year: undefined,
        publisher: undefined,
      },
    ]);
  });

  it("works anonymously when no access token is available", async () => {
    getTokenMock.mockResolvedValue(null);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Response(JSON.stringify({ results: [] }), { status: 200 })),
    );
    expect(await fetchOpenaireOutputs(ORCID)).toEqual([]);
  });

  it("fails soft when the token exchange itself throws", async () => {
    getTokenMock.mockRejectedValue(new Error("token down"));
    const spy = vi.fn();
    vi.stubGlobal("fetch", spy);
    expect(await fetchOpenaireOutputs(ORCID)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
  });

  it("fails soft on non-OK and on thrown fetch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Response("err", { status: 500 })),
    );
    expect(await fetchOpenaireOutputs(ORCID)).toEqual([]);
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw new Error("network down");
      }),
    );
    expect(await fetchOpenaireOutputs(ORCID)).toEqual([]);
  });
});
