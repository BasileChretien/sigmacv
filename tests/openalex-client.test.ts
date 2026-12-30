import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({
  OPENALEX_MAILTO: "test@example.org",
  OPENALEX_API_KEY: undefined as string | undefined,
}));
vi.mock("@/lib/env", () => ({ getEnv: () => env }));

import { fetchAuthorsByOrcid, fetchWorkByDoi, fetchWorksByAuthorIds } from "@/lib/openalex/client";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  env.OPENALEX_API_KEY = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchAuthorsByOrcid", () => {
  it("queries /authors with a bare orcid filter + polite mailto", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [{ id: "https://openalex.org/A1" }] }));
    const authors = await fetchAuthorsByOrcid("https://orcid.org/0000-0002-7483-2489");
    expect(authors).toHaveLength(1);
    const url = new URL(fetchMock.mock.calls[0]![0].toString());
    expect(url.pathname).toBe("/authors");
    expect(url.searchParams.get("filter")).toBe("orcid:0000-0002-7483-2489");
    expect(url.searchParams.get("mailto")).toBe("test@example.org");
  });

  it("throws on a non-OK response", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 429));
    await expect(fetchAuthorsByOrcid("0000-0002-7483-2489")).rejects.toThrow(/OpenAlex/);
  });
});

describe("the OpenAlex API key", () => {
  const headersOf = (call: number) => new Headers(fetchMock.mock.calls[call]![1].headers);

  it("travels in the Authorization header, never in the URL", async () => {
    env.OPENALEX_API_KEY = "test-key";
    fetchMock.mockResolvedValue(jsonResponse({ results: [] }));
    await fetchAuthorsByOrcid("0000-0002-7483-2489");
    expect(headersOf(0).get("authorization")).toBe("Bearer test-key");
    expect(fetchMock.mock.calls[0]![0].toString()).not.toContain("test-key");
  });

  it("is not sent when there is none", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [] }));
    await fetchAuthorsByOrcid("0000-0002-7483-2489");
    expect(headersOf(0).has("authorization")).toBe(false);
  });

  it("falls back to no key when OpenAlex refuses it, and logs that without the key", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    env.OPENALEX_API_KEY = "revoked-key";
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ error: "Invalid API key" }, 401))
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: "https://openalex.org/A1" }] }));
    expect(await fetchAuthorsByOrcid("0000-0002-7483-2489")).toHaveLength(1);
    expect(headersOf(1).has("authorization")).toBe(false);
    expect(JSON.stringify(error.mock.calls)).toContain("openalex.key_refused");
    expect(JSON.stringify(error.mock.calls)).not.toContain("revoked-key");
  });

  it("stops sending a refused key for a while", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    env.OPENALEX_API_KEY = "revoked-key-2";
    fetchMock.mockImplementation((_url, init) =>
      Promise.resolve(
        new Headers(init.headers).has("authorization")
          ? jsonResponse({}, 401)
          : jsonResponse({ results: [] }),
      ),
    );
    await fetchAuthorsByOrcid("0000-0002-7483-2489");
    await fetchAuthorsByOrcid("0000-0002-7483-2489");
    expect(fetchMock).toHaveBeenCalledTimes(3); // refused, without, without
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11 * 60_000);
    await fetchAuthorsByOrcid("0000-0002-7483-2489");
    expect(fetchMock).toHaveBeenCalledTimes(5); // tried again, then without
  });

  it("ignores a key no header can carry, and never logs it", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse({ results: [] })));
    for (const bad of ["abc\u201d", "abc\ndef", "two words"]) {
      env.OPENALEX_API_KEY = bad;
      await fetchAuthorsByOrcid("0000-0002-7483-2489");
      expect(headersOf(fetchMock.mock.calls.length - 1).has("authorization")).toBe(false);
      expect(JSON.stringify(error.mock.calls)).not.toContain(JSON.stringify(bad).slice(1, -1));
    }
    expect(JSON.stringify(error.mock.calls)).toContain("openalex.key_malformed");
  });

  it("does not ask twice when a request without a key is refused", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 401));
    await expect(fetchAuthorsByOrcid("0000-0002-7483-2489")).rejects.toThrow(/401/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("fetchWorksByAuthorIds", () => {
  it("returns [] for no author ids (no request)", async () => {
    expect(await fetchWorksByAuthorIds([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads numbered pages until it has the count, and OR-joins author ids", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: "W1" }], meta: { count: 2 } }))
      .mockResolvedValueOnce(jsonResponse({ results: [{ id: "W2" }], meta: { count: 2 } }));
    const works = await fetchWorksByAuthorIds(["A1", "A2"]);
    expect(works.map((w) => w.id)).toEqual(["W1", "W2"]);
    const firstUrl = new URL(fetchMock.mock.calls[0]![0].toString());
    expect(firstUrl.searchParams.get("filter")).toBe("author.id:A1|A2");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const pages = fetchMock.mock.calls.map((c) => new URL(c[0].toString()).searchParams);
    expect(pages.map((p) => p.get("page"))).toEqual(["1", "2"]);
    // A cursor past the first page is a 401 without a key.
    expect(pages.some((p) => p.has("cursor"))).toBe(false);
  });

  // Numbered pages are offsets: one served from a cache, or a list that moved
  // between two of them, would drop a work from the CV without a word.
  it("reads the pages in a fixed order, and never from the cache", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [{ id: "W1" }], meta: { count: 1 } }));
    await fetchWorksByAuthorIds(["A1"]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(new URL(url.toString()).searchParams.get("sort")).toBe("publication_date:desc");
    expect(init.cache).toBe("no-store");
    expect(init.next).toBeUndefined();
  });

  const pages = (...reads: string[][]) => {
    for (const ids of reads) {
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ results: ids.map((id) => ({ id })), meta: { count: 4 } }),
      );
    }
  };

  it("reads the list again when it moved under it, and keeps each work once", async () => {
    // W0 arrived between the two pages, pushing W1 onto the second one.
    pages(["W1", "W2"], ["W2", "W3"], ["W0", "W1"], ["W2", "W3"]);
    const works = await fetchWorksByAuthorIds(["A1"]);
    expect(works.map((w) => w.id).sort()).toEqual(["W0", "W1", "W2", "W3"]);
  });

  it("warns when a second read still misses works", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    pages(["W1", "W2"], [], ["W1", "W2"], []);
    expect(await fetchWorksByAuthorIds(["A1"])).toHaveLength(2);
    expect(JSON.stringify(warn.mock.calls)).toContain("openalex.works_incomplete");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("reads one page when the answer carries no count", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ results: [{ id: "W1" }] }));
    expect(await fetchWorksByAuthorIds(["A1"])).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops at maxPages and warns rather than truncating silently", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValue(jsonResponse({ results: [{ id: "W1" }], meta: { count: 400 } }));
    const works = await fetchWorksByAuthorIds(["A1"], 1);
    expect(works).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalled();
  });
});

describe("fetchWorkByDoi", () => {
  it("fetches /works/doi:{bare} for a valid DOI and returns the work", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ id: "https://openalex.org/W42", doi: "10.1/x" }));
    const work = await fetchWorkByDoi("https://doi.org/10.1234/ABC");
    expect(work?.id).toBe("https://openalex.org/W42");
    const url = new URL(fetchMock.mock.calls[0]![0].toString());
    expect(url.pathname).toBe("/works/doi:10.1234/abc");
    expect(url.searchParams.get("mailto")).toBe("test@example.org");
  });

  it("returns null without a request for a malformed DOI", async () => {
    expect(await fetchWorkByDoi("not-a-doi")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns null (not throw) when OpenAlex has no record (404)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValue(jsonResponse({}, 404));
    expect(await fetchWorkByDoi("10.1234/missing")).toBeNull();
  });
});
