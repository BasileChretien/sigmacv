import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CROSSREF_BATCH_SIZE,
  CROSSREF_LOAD_BUDGET_MS,
  createCrossrefLookup,
  workFor,
} from "@/lib/crossref/works";
import { createListSlots } from "@/lib/crossref/listSlots";

const MAILTO = "ci@example.org";

/** Stub `fetch`; `answer` sees the parsed URL and the DOIs of a batch (none for a single). */
function stubFetch(answer: (url: URL, dois: string[]) => Response | Promise<Response>) {
  const f = vi.fn(async (input: URL | string) => {
    const url = new URL(String(input));
    const filter = url.searchParams.get("filter") ?? "";
    return answer(url, filter ? filter.split(",").map((x) => x.replace(/^doi:/, "")) : []);
  });
  vi.stubGlobal("fetch", f);
  return { f, urls: () => f.mock.calls.map((c) => new URL(String(c[0]))) };
}
const list = (items: unknown) => new Response(JSON.stringify({ message: { items } }));
/** A lookup that asks for any number of works together, to see what a batch does. */
const batching = () => createCrossrefLookup(MAILTO, createListSlots(), { few: 0 });
const load = (dois: string[]) => batching().load(dois);
const many = (n: number) => Array.from({ length: n }, (_, i) => `10.1234/w${i}`);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("createCrossrefLookup", () => {
  it("asks the list route for every DOI at once, with every field the readers use", async () => {
    const { urls } = stubFetch((url) =>
      url.searchParams.has("filter")
        ? list([{ DOI: "10.1234/A", volume: "1" }, "junk", {}])
        : new Response("", { status: 404 }),
    );
    const works = await load(["https://doi.org/10.1234/A", "10.1234/b", "10.1234/a"]);
    expect(urls().filter((u) => u.searchParams.has("filter"))).toHaveLength(1);
    const url = urls()[0]!;
    expect(url.pathname).toBe("/works");
    expect(url.searchParams.get("filter")).toBe("doi:10.1234/a,doi:10.1234/b");
    expect(url.searchParams.get("rows")).toBe("2");
    expect(url.searchParams.get("select")).toBe(
      "DOI,container-title,volume,issue,page,ISSN,publisher,abstract,relation,updated-by,author",
    );
    expect(url.searchParams.get("mailto")).toBe(MAILTO);
    // A record for the DOI Crossref holds, null for the one it answered without.
    expect(workFor(works, "10.1234/A")).toMatchObject({ volume: "1" });
    expect(workFor(works, "10.1234/b")).toBeNull();
  });

  it("splits a long list into batches", async () => {
    const { urls } = stubFetch((_url, dois) => list(dois.map((DOI) => ({ DOI }))));
    const works = await load(many(CROSSREF_BATCH_SIZE * 2 + 1));
    expect(urls().map((u) => u.searchParams.get("rows"))).toEqual(["100", "100", "1"]);
    expect(works.size).toBe(CROSSREF_BATCH_SIZE * 2 + 1);
  });

  it("requests a DOI once per build, even when Crossref did not answer for it", async () => {
    const { f } = stubFetch((_url, dois) =>
      dois.includes("10.1234/down")
        ? new Response("", { status: 403 })
        : list(dois.map((DOI) => ({ DOI }))),
    );
    const lookup = batching();
    expect(workFor(await lookup.load(["10.1234/down"]), "10.1234/down")).toBeUndefined();
    const again = await lookup.load(["10.1234/down", "10.1234/new"]);
    expect(f).toHaveBeenCalledTimes(2);
    expect([...again.keys()]).toEqual(["10.1234/new"]);
  });

  it("asks one by one for the few works a first load did not name", async () => {
    const { urls } = stubFetch((url, dois) =>
      url.searchParams.has("filter")
        ? list(dois.map((DOI) => ({ DOI })))
        : new Response(JSON.stringify({ message: { DOI: "10.1234/late", volume: "7" } })),
    );
    const lookup = createCrossrefLookup(MAILTO);
    await lookup.load(many(20));
    // A list query takes seconds whatever it holds; a single record, a fraction of one.
    const works = await lookup.load([...many(20), "10.1234/late"]);
    expect(urls().map((u) => u.pathname)).toEqual(["/works", "/works/10.1234%2Flate"]);
    expect(workFor(works, "10.1234/late")).toMatchObject({ volume: "7" });
    // Many are still asked together.
    await lookup.load(Array.from({ length: 11 }, (_, i) => `10.1234/more${i}`));
    expect(urls()[2]!.searchParams.get("rows")).toBe("11");
  });

  it("asks one by one for a small CV's works too, 8 a second at most", async () => {
    vi.useFakeTimers();
    const at: number[] = [];
    const { urls } = stubFetch((url) => {
      at.push(Date.now());
      return new Response(JSON.stringify({ message: { DOI: url.pathname.slice(7) } }));
    });
    const pending = createCrossrefLookup(MAILTO).load(many(10));
    await vi.runAllTimersAsync();
    expect((await pending).size).toBe(10);
    expect(urls().some((u) => u.searchParams.has("filter"))).toBe(false);
    expect(at.slice(1).map((t, i) => t - at[i]!)).toEqual(Array(9).fill(125));
  });

  it("asks for 4 single records a second while a list query of the build is out", async () => {
    vi.useFakeTimers();
    const at: number[] = [];
    stubFetch(() => {
      at.push(Date.now());
      return new Response("", { status: 404 });
    });
    const slots = createListSlots();
    const byOrcid = slots(() => new Promise((r) => setTimeout(r, 5_000)));
    const pending = createCrossrefLookup(MAILTO, slots).load(many(4));
    await vi.runAllTimersAsync();
    await Promise.all([pending, byOrcid]);
    expect(at.slice(1).map((t, i) => t - at[i]!)).toEqual([250, 250, 250]);
  });

  it("asks the list route, which leaves fields out, for a record too large on its own", async () => {
    const { urls } = stubFetch((url) =>
      url.searchParams.has("filter")
        ? list([{ DOI: "10.1234/big", volume: "3" }])
        : new Response("x".repeat(2_000_001)),
    );
    const works = await createCrossrefLookup(MAILTO).load(["10.1234/big"]);
    expect(workFor(works, "10.1234/big")).toMatchObject({ volume: "3" });
    expect(urls()).toHaveLength(2);
  });

  it("asks no list for a too large record past the budget, or that a list left out", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const big = (late: number) =>
      stubFetch((url) => {
        if (url.searchParams.has("filter")) return list([]);
        vi.setSystemTime(Date.now() + late);
        return new Response("x".repeat(2_000_001));
      });
    const lists = (s: ReturnType<typeof big>) =>
      s.urls().filter((u) => u.searchParams.has("filter")).length;
    const late = big(CROSSREF_LOAD_BUDGET_MS);
    await createCrossrefLookup(MAILTO).load(["10.1234/big"]);
    expect(lists(late)).toBe(0);
    // The list route does not know an alias: asking it again would answer the same.
    const alias = big(0);
    expect(workFor(await load(["10.1234/old"]), "10.1234/old")).toBeUndefined();
    expect(lists(alias)).toBe(1);
  });

  it("requests no single record once the budget is spent, even one waiting its turn", async () => {
    vi.useFakeTimers();
    const start = Date.now();
    const at: number[] = [];
    stubFetch((_url, dois) => {
      if (dois.length > 0) return list([]);
      at.push(Date.now() - start);
      return new Response("", { status: 404 });
    });
    const pending = load(many(300));
    await vi.runAllTimersAsync();
    await pending;
    expect(at.length).toBeGreaterThan(200);
    expect(Math.max(...at)).toBeLessThan(CROSSREF_LOAD_BUDGET_MS);
  });

  it("asks for 3 single records at once at most", async () => {
    vi.useFakeTimers();
    let running = 0;
    let most = 0;
    stubFetch(async () => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, 2_000));
      running -= 1;
      return new Response("", { status: 404 });
    });
    const pending = createCrossrefLookup(MAILTO).load(many(9));
    await vi.runAllTimersAsync();
    expect((await pending).size).toBe(9);
    expect(most).toBe(3);
  });

  it("does not ask Crossref for a DOI another agency registered", async () => {
    const { f, urls } = stubFetch((_url, dois) => list(dois.map((DOI) => ({ DOI }))));
    const lookup = batching();
    const works = await lookup.load(["https://doi.org/10.5281/Zenodo.1", "10.48550/arxiv.1"]);
    expect(f).not.toHaveBeenCalled();
    // Crossref holds none of them, which is an answer: the works count as checked.
    expect(workFor(works, "10.5281/zenodo.1")).toBeNull();
    expect(workFor(works, "10.48550/arXiv.1")).toBeNull();
    // A longer prefix that begins alike is someone else's.
    await lookup.load(["10.52810/a", "10.5281/zenodo.2"]);
    expect(urls()[0]!.searchParams.get("filter")).toBe("doi:10.52810/a");
  });

  it("stops waiting after `waitMs` for all its loads, with what has been answered", async () => {
    vi.useFakeTimers();
    const { f } = stubFetch(async (_url, dois) => {
      const slow = dois.includes("10.1234/w0");
      await new Promise((r) => setTimeout(r, slow ? 11_000 : 3_000));
      return list(dois.map((DOI) => ({ DOI })));
    });
    const start = Date.now();
    const lookup = createCrossrefLookup(MAILTO, createListSlots(), { waitMs: 10_000 });
    const first = lookup.load(many(CROSSREF_BATCH_SIZE + 20)).then((works) => {
      expect(Date.now() - start).toBe(10_000);
      return works;
    });
    await vi.advanceTimersByTimeAsync(10_000);
    const works = await first;
    expect(works.size).toBe(20);
    expect(workFor(works, "10.1234/w0")).toBeUndefined();
    // Nothing is asked for that nobody would wait for.
    expect((await lookup.load(["10.1234/new"])).size).toBe(0);
    expect(f).toHaveBeenCalledTimes(2);
    // An answer that comes meanwhile serves the passes that follow.
    await vi.advanceTimersByTimeAsync(2_000);
    expect((await lookup.load(["10.1234/w0"])).size).toBe(1);
  });

  it("does not count the time between two loads", async () => {
    vi.useFakeTimers();
    stubFetch(() => new Response("", { status: 404 }));
    const lookup = createCrossrefLookup(MAILTO, createListSlots(), { waitMs: 10_000 });
    await lookup.load(["10.1234/a"]);
    await vi.advanceTimersByTimeAsync(15_000);
    const later = lookup.load(["10.1234/b"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await later).size).toBe(1);
  });

  it("does not wait longer than the answer takes", async () => {
    vi.useFakeTimers();
    stubFetch(() => new Response("", { status: 404 }));
    const lookup = createCrossrefLookup(MAILTO, createListSlots(), { waitMs: 10_000 });
    expect((await lookup.load(["10.1234/a"])).size).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("shares its slots with the build's other list queries, and its budget starts with its turn", async () => {
    vi.useFakeTimers();
    let running = 0;
    let most = 0;
    const query = async <T>(answer: T): Promise<T> => {
      most = Math.max(most, ++running);
      await new Promise((r) => setTimeout(r, CROSSREF_LOAD_BUDGET_MS - 1));
      running -= 1;
      return answer;
    };
    stubFetch((_url, dois) => query(list(dois.map((DOI) => ({ DOI })))));
    vi.spyOn(AbortController.prototype, "abort").mockImplementation(() => {});
    const slots = createListSlots();
    const others = [slots(() => query("grants")), slots(() => query("reviews"))];
    const loading = createCrossrefLookup(MAILTO, slots).load(many(CROSSREF_BATCH_SIZE * 2));
    await vi.runAllTimersAsync();
    expect(await Promise.all(others)).toEqual(["grants", "reviews"]);
    expect((await loading).size).toBe(CROSSREF_BATCH_SIZE * 2);
    expect(most).toBe(2);
  });

  it("frees a slot when the query it held fails", async () => {
    const slots = createListSlots(1);
    await expect(slots(() => Promise.reject(new Error("down")))).rejects.toThrow("down");
    expect(await slots(async () => "next")).toBe("next");
  });

  it("makes no request without a well-formed DOI, which is never a pending answer", async () => {
    const { f } = stubFetch(() => list([]));
    const works = await load(["not-a-doi", ""]);
    expect(f).not.toHaveBeenCalled();
    expect(workFor(works, "not-a-doi")).toBeNull();
  });

  it("fetches a DOI with a comma, which a filter cannot carry, on its own and whole", async () => {
    const { urls } = stubFetch((url) =>
      url.searchParams.has("filter")
        ? list([])
        : new Response(JSON.stringify({ message: { DOI: "10.1234/a,b", volume: "9" } })),
    );
    const works = await load(["10.1234/a,b", "10.1234/c"]);
    const single = urls().find((u) => !u.searchParams.has("filter"))!;
    expect(single.pathname).toBe("/works/10.1234%2Fa%2Cb");
    // The single-record route refuses `select`.
    expect(single.searchParams.has("select")).toBe(false);
    expect(workFor(works, "10.1234/a,b")).toMatchObject({ volume: "9" });
  });

  it("asks on its own for a DOI the batch left out, which may be another record's alias", async () => {
    const { urls } = stubFetch((url) => {
      if (url.searchParams.has("filter")) return list([{ DOI: "10.1234/a" }]);
      return url.pathname.endsWith("old")
        ? new Response(JSON.stringify({ message: { DOI: "10.5678/new", volume: "9" } }))
        : new Response("", { status: url.pathname.endsWith("none") ? 404 : 403 });
    });
    const works = await load(["10.1234/a", "10.1234/old", "10.1234/none", "10.1234/down"]);
    expect(urls()).toHaveLength(4);
    expect(workFor(works, "10.1234/old")).toMatchObject({ DOI: "10.5678/new", volume: "9" });
    expect(workFor(works, "10.1234/none")).toBeNull();
    expect(workFor(works, "10.1234/down")).toBeUndefined();
  });

  it("asks one by one when Crossref refuses a batch", async () => {
    stubFetch((url) => {
      if (url.searchParams.has("filter")) return new Response("bad", { status: 400 });
      if (url.pathname.endsWith("gone")) return new Response("", { status: 404 });
      if (url.pathname.endsWith("odd")) return new Response("", { status: 400 });
      if (url.pathname.endsWith("shut")) return new Response("", { status: 403 });
      return new Response(JSON.stringify({ message: { volume: "2" } }));
    });
    const works = await load(["10.1234/ok", "10.1234/gone", "10.1234/odd", "10.1234/shut"]);
    expect(workFor(works, "10.1234/ok")).toEqual({ volume: "2" });
    expect(workFor(works, "10.1234/gone")).toBeNull();
    expect(workFor(works, "10.1234/odd")).toBeNull();
    expect(workFor(works, "10.1234/shut")).toBeUndefined();
  });

  it("asks again without the author lists when they make a batch too large", async () => {
    const { urls } = stubFetch((url) =>
      url.searchParams.get("select")!.includes("author")
        ? new Response("x".repeat(8_000_001))
        : list([{ DOI: "10.1234/a", volume: "4" }]),
    );
    const works = await load(["10.1234/a"]);
    expect(urls()).toHaveLength(2);
    expect(workFor(works, "10.1234/a")).toMatchObject({ volume: "4" });
  });

  it("leaves the works unanswered on malformed JSON, an odd shape or a network error", async () => {
    vi.useFakeTimers();
    const answers: Array<() => Response> = [
      () => new Response("<html>"),
      () => new Response("[]"),
      () => list("nope"),
      () => {
        throw new Error("offline");
      },
    ];
    for (const answer of answers) {
      stubFetch(answer);
      const pending = load(["10.1234/a"]);
      await vi.runAllTimersAsync();
      expect((await pending).size).toBe(0);
    }
  });

  it("starts no further batch once the budget is spent", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { f } = stubFetch((_url, dois) => {
      vi.setSystemTime(Date.now() + CROSSREF_LOAD_BUDGET_MS);
      return list(dois.map((DOI) => ({ DOI })));
    });
    const works = await load(many(CROSSREF_BATCH_SIZE * 4));
    expect(f.mock.calls.length).toBeLessThan(4);
    expect(works.size).toBeLessThan(CROSSREF_BATCH_SIZE * 4);
  });
});
