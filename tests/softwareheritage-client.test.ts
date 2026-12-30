import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchSoftwareHeritageArchival,
  isRepositoryUrl,
  SOFTWARE_HERITAGE_BUDGET_MS,
} from "@/lib/softwareheritage/client";

function res(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("isRepositoryUrl", () => {
  it("accepts GitHub/GitLab/Codeberg/Bitbucket https URLs", () => {
    expect(isRepositoryUrl("https://github.com/user/repo")).toBe(true);
    expect(isRepositoryUrl("https://www.github.com/user/repo")).toBe(true);
    expect(isRepositoryUrl("https://gitlab.com/user/repo")).toBe(true);
    expect(isRepositoryUrl("https://codeberg.org/user/repo")).toBe(true);
    expect(isRepositoryUrl("http://bitbucket.org/user/repo")).toBe(true);
  });

  it("rejects other hosts, malformed URLs, and undefined", () => {
    expect(isRepositoryUrl("https://zenodo.org/record/1")).toBe(false);
    expect(isRepositoryUrl("not a url")).toBe(false);
    expect(isRepositoryUrl(undefined)).toBe(false);
    expect(isRepositoryUrl("")).toBe(false);
    expect(isRepositoryUrl("ftp://github.com/user/repo")).toBe(false);
  });
});

describe("fetchSoftwareHeritageArchival", () => {
  it("parses the documented shape: snapshot + date", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res({ snapshot: "a".repeat(40), date: "2024-01-15T00:00:00Z" })),
    );
    const result = await fetchSoftwareHeritageArchival("https://github.com/user/repo");
    expect(result).toMatchObject({ swhid: `swh:1:snp:${"a".repeat(40)}` });
    expect(result).toMatchObject({ archivedAt: "2024-01-15T00:00:00.000Z" });
  });

  it("tolerates snapshot_id / target alternate field names", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res({ snapshot_id: "b".repeat(40) })),
    );
    const result = await fetchSoftwareHeritageArchival("https://github.com/user/repo");
    expect(result).toMatchObject({ swhid: `swh:1:snp:${"b".repeat(40)}` });
    expect(result).not.toHaveProperty("archivedAt");
  });

  it("tolerates a nested snapshot.id object", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res({ snapshot: { id: "c".repeat(40) } })),
    );
    const result = await fetchSoftwareHeritageArchival("https://github.com/user/repo");
    expect(result).toMatchObject({ swhid: `swh:1:snp:${"c".repeat(40)}` });
  });

  it("returns null for a 404 (not archived) without treating it as an error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res({}, 404)),
    );
    expect(await fetchSoftwareHeritageArchival("https://github.com/user/repo")).toBeNull();
  });

  it("returns null for a non-repository-host URL without making a call", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await fetchSoftwareHeritageArchival("https://example.com/foo")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("returns null when the snapshot id isn't 40-hex", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res({ snapshot: "not-hex" })),
    );
    expect(await fetchSoftwareHeritageArchival("https://github.com/user/repo")).toBeNull();
  });

  it("returns null on a malformed (non-object) response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res(null)),
    );
    expect(await fetchSoftwareHeritageArchival("https://github.com/user/repo")).toBeNull();
  });

  it("fails soft on an address that cannot be encoded", async () => {
    vi.stubGlobal("fetch", vi.fn());
    expect(await fetchSoftwareHeritageArchival("https://github.com/u/\ud800")).toBeNull();
  });

  it("fails soft on a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    expect(await fetchSoftwareHeritageArchival("https://github.com/user/repo")).toBeNull();
  });

  it("ignores an unparsable date, still returning the swhid", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res({ snapshot: "d".repeat(40), date: "not-a-date" })),
    );
    const result = await fetchSoftwareHeritageArchival("https://github.com/user/repo");
    expect(result).toMatchObject({ swhid: `swh:1:snp:${"d".repeat(40)}` });
    expect(result).not.toHaveProperty("archivedAt");
  });

  it("returns null when the body exceeds the byte cap", async () => {
    const huge = "x".repeat(30_000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(huge)),
    );
    expect(await fetchSoftwareHeritageArchival("https://github.com/user/repo")).toBeNull();
  });
});

// 2026-12-28: the service was down, and each sync waited 37 s for it (3 tries of 12 s).
describe("fetchSoftwareHeritageArchival — time limit", () => {
  const REPO = "https://github.com/user/repo";

  /** A server that never answers: the request ends only when it is aborted. */
  const hang = () =>
    vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );

  /** How long a lookup takes to give up, in ms of fake time. */
  async function timeToGiveUp(deadline?: number): Promise<number> {
    const startedAt = Date.now();
    const lookup = fetchSoftwareHeritageArchival(REPO, deadline).then((result) => {
      expect(result).toBeNull();
      return Date.now() - startedAt;
    });
    await vi.runAllTimersAsync();
    return lookup;
  }

  it("gives up on a server that does not answer once the budget is spent", async () => {
    vi.useFakeTimers();
    const f = hang();
    vi.stubGlobal("fetch", f);
    expect(await timeToGiveUp()).toBe(SOFTWARE_HERITAGE_BUDGET_MS);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("gives up at the caller's deadline when that comes first", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", hang());
    expect(await timeToGiveUp(Date.now() + 1_000)).toBe(1_000);
  });

  // Next's data cache makes a second request for a URL wait for the first one, whatever
  // the second one's signal says: another CV of the same scheduled run can be the first.
  it("gives up on time while another request for the same repository is stuck, and lets that one finish", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    let answer: (r: Response) => void = () => undefined;
    const f = vi.fn((_url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return new Promise<Response>((resolve) => {
        if (signals.length === 1) answer = resolve;
      });
    });
    vi.stubGlobal("fetch", f);
    const first = fetchSoftwareHeritageArchival(REPO, Date.now() + 60_000);
    const startedAt = Date.now();
    const second = fetchSoftwareHeritageArchival(REPO, Date.now() + 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await second).toBeNull();
    expect(Date.now() - startedAt).toBe(1_000);
    expect(signals[0]!.aborted).toBe(false);
    answer(res({ snapshot: "f".repeat(40) }));
    expect(await first).toEqual({ swhid: `swh:1:snp:${"f".repeat(40)}` });
  });

  it("gives up on an answer whose body stalls", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(new ReadableStream({ start: () => undefined }))),
    );
    expect(await timeToGiveUp()).toBe(SOFTWARE_HERITAGE_BUDGET_MS);
  });

  it.each([429, 503])(
    "says so, without asking again, when a %i asks for a longer wait than the budget",
    async (status) => {
      vi.useFakeTimers();
      const f = vi.fn(async () => new Response("", { status, headers: { "retry-after": "60" } }));
      vi.stubGlobal("fetch", f);
      const lookup = fetchSoftwareHeritageArchival(REPO);
      await vi.runAllTimersAsync();
      expect(await lookup).toBe("rate-limited");
      expect(f).toHaveBeenCalledTimes(1);
    },
  );

  it("still tries again after a brief server error", async () => {
    vi.useFakeTimers();
    const f = vi
      .fn()
      .mockResolvedValueOnce(res({}, 503))
      .mockResolvedValueOnce(res({ snapshot: "e".repeat(40) }));
    vi.stubGlobal("fetch", f);
    const lookup = fetchSoftwareHeritageArchival(REPO);
    await vi.runAllTimersAsync();
    expect(await lookup).toEqual({ swhid: `swh:1:snp:${"e".repeat(40)}` });
  });
});
