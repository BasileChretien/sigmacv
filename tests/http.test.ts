import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resilientFetch } from "@/lib/http";

function res(status: number, headers: Record<string, string> = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    text: async () => "ok",
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("resilientFetch", () => {
  it('forwards cache: "no-store" to fetch and omits an undefined next (no data-cache entry)', async () => {
    const f = vi.fn(async () => res(200));
    vi.stubGlobal("fetch", f);
    await resilientFetch("https://x.test", { retries: 0, cache: "no-store", next: undefined });
    const init = (f.mock.calls as unknown as unknown[][])[0]![1] as Record<string, unknown>;
    expect(init.cache).toBe("no-store");
    expect("next" in init).toBe(false);
    // …and the other way round: a revalidate hint is forwarded, with no cache key.
    f.mockClear();
    await resilientFetch("https://x.test", { retries: 0, next: { revalidate: 60 } });
    const init2 = (f.mock.calls as unknown as unknown[][])[0]![1] as Record<string, unknown>;
    expect(init2.next).toEqual({ revalidate: 60 });
    expect("cache" in init2).toBe(false);
  });

  it("returns a successful response without retrying", async () => {
    const f = vi.fn(async () => res(200));
    vi.stubGlobal("fetch", f);
    const r = await resilientFetch("https://x.test", { retries: 2 });
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("retries on a 5xx then succeeds", async () => {
    let n = 0;
    const f = vi.fn(async () => (++n < 2 ? res(503) : res(200)));
    vi.stubGlobal("fetch", f);
    const r = await resilientFetch("https://x.test", { retries: 2 });
    expect(r.status).toBe(200);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("returns the last response when 5xx retries are exhausted", async () => {
    const f = vi.fn(async () => res(500));
    vi.stubGlobal("fetch", f);
    const r = await resilientFetch("https://x.test", { retries: 1 });
    expect(r.status).toBe(500);
    expect(f).toHaveBeenCalledTimes(2); // initial + 1 retry
  });

  it("retries on a network error then throws after exhaustion", async () => {
    const f = vi.fn(async () => {
      throw new Error("ECONNRESET");
    });
    vi.stubGlobal("fetch", f);
    await expect(resilientFetch("https://x.test", { retries: 1 })).rejects.toThrow(/ECONNRESET/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("fails, rather than hangs, when fetch throws before returning a promise", async () => {
    vi.stubGlobal("fetch", () => {
      throw new Error("bad address");
    });
    await expect(resilientFetch("https://x.test", { retries: 0 })).rejects.toThrow("bad address");
  });

  it("fails, rather than hangs, on a response it cannot read", async () => {
    const f = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => setTimeout(() => r({ status: 503 }), 30)))
      .mockImplementationOnce(() => new Promise((r) => setTimeout(() => r(res(500)), 60)));
    vi.stubGlobal("fetch", f);
    const pending = resilientFetch("https://x.test", { retries: 0, secondAfterMs: 5 });
    await expect(pending).rejects.toThrow(TypeError);
  });

  it("honors Retry-After on 429", async () => {
    let n = 0;
    const f = vi.fn(async () => (++n < 2 ? res(429, { "retry-after": "0" }) : res(200)));
    vi.stubGlobal("fetch", f);
    const r = await resilientFetch("https://x.test", { retries: 1 });
    expect(r.status).toBe(200);
  });

  it("caps a single Retry-After wait at 30 s (a 3600 s header waits 30 s, not an hour)", async () => {
    vi.useFakeTimers();
    let n = 0;
    const f = vi.fn(async () => (++n < 2 ? res(429, { "retry-after": "3600" }) : res(200)));
    vi.stubGlobal("fetch", f);
    const pending = resilientFetch("https://x.test", { retries: 1 });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(f).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(f).toHaveBeenCalledTimes(2);
    expect((await pending).status).toBe(200);
  });

  it("times out a hung request", async () => {
    const f = vi.fn(
      (_url: string | URL, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          (init.signal as AbortSignal).addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
          );
        }),
    );
    vi.stubGlobal("fetch", f);
    await expect(resilientFetch("https://x.test", { retries: 0, timeoutMs: 30 })).rejects.toThrow();
  });

  describe("secondAfterMs", () => {
    type Answer = { after: number; status?: number; headers?: Record<string, string> };

    /** Answers the n-th request as told, and records when each was sent and cancelled. */
    function server(...answers: Answer[]) {
      const t0 = Date.now();
      const sent: number[] = [];
      const inits: RequestInit[] = [];
      const f = vi.fn((_url: string | URL, init: RequestInit) => {
        const { after, status = 200, headers } = answers[sent.length]!;
        sent.push(Date.now() - t0);
        inits.push(init);
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(
            () => (status ? resolve(res(status, headers)) : reject(new Error("network"))),
            after,
          );
          init.signal!.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(new Error("aborted"));
          });
        });
      });
      vi.stubGlobal("fetch", f);
      return { sent, inits };
    }

    async function ask(opts: Parameters<typeof resilientFetch>[1] = {}) {
      const t0 = Date.now();
      const pending = resilientFetch("https://x.test", { secondAfterMs: 2_000, ...opts }).then(
        (r) => ({ status: r.status as number | string, waited: Date.now() - t0 }),
        (e: Error) => ({ status: e.message, waited: Date.now() - t0 }),
      );
      await vi.runAllTimersAsync();
      return pending;
    }

    beforeEach(() => vi.useFakeTimers());

    it("takes the second answer, and lets the first request finish for the data cache", async () => {
      const { inits, sent } = server({ after: 9_000 }, { after: 500 });
      expect(await ask()).toEqual({ status: 200, waited: 2_500 });
      expect(inits.map((i) => i.signal!.aborted)).toEqual([false, false]);
      expect(sent).toEqual([0, 2_000]);
    });

    it("still ends that first request at the timeout", async () => {
      const { inits } = server({ after: 60_000 }, { after: 500 });
      expect(await ask({ timeoutMs: 10_000 })).toEqual({ status: 200, waited: 2_500 });
      expect(inits.map((i) => i.signal!.aborted)).toEqual([true, false]);
    });

    it("cancels the second request when the first answers", async () => {
      const { inits } = server({ after: 3_000 }, { after: 9_000 });
      expect(await ask()).toEqual({ status: 200, waited: 3_000 });
      expect(inits.map((i) => i.signal!.aborted)).toEqual([false, true]);
    });

    it("keeps the second request out of the data cache, where it would wait for the first", async () => {
      const { inits } = server({ after: 9_000 }, { after: 500 });
      await ask({ next: { revalidate: 3600 } });
      expect(inits[0]).toMatchObject({ next: { revalidate: 3600 } });
      expect(inits[1]).toMatchObject({ cache: "no-store" });
      expect("next" in inits[1]!).toBe(false);
    });

    it("waits for the other request when one of the two fails", async () => {
      server({ after: 9_000 }, { after: 500, status: 500 });
      expect(await ask()).toEqual({ status: 200, waited: 9_000 });
      server({ after: 3_000, status: 0 }, { after: 4_000 });
      expect(await ask()).toEqual({ status: 200, waited: 6_000 });
    });

    it("fails once both have failed", async () => {
      server({ after: 3_000, status: 0 }, { after: 500, status: 500 });
      expect(await ask({ retries: 0 })).toEqual({ status: "network", waited: 3_000 });
      server({ after: 3_000, status: 503 }, { after: 500, status: 0 });
      expect(await ask({ retries: 0 })).toEqual({ status: 503, waited: 3_000 });
    });

    it("does not drop the first request because the second is refused", async () => {
      for (const status of [403, 429]) {
        const { sent } = server({ after: 5_000 }, { after: 500, status });
        expect(await ask()).toEqual({ status: 200, waited: 5_000 });
        expect(sent).toHaveLength(2);
      }
    });

    it("takes a refusal of the request itself at once", async () => {
      server({ after: 3_000, status: 400 }, { after: 9_000 });
      expect(await ask()).toEqual({ status: 400, waited: 3_000 });
    });

    it("sends no second request while waiting as the server asked", async () => {
      const wait = { "retry-after": "5" };
      const { sent } = server({ after: 100, status: 429, headers: wait }, { after: 9_000 });
      expect(await ask()).toEqual({ status: 200, waited: 14_100 });
      expect(sent).toEqual([0, 5_100]);
    });

    it("keeps the wait the server asked for when the other request fails later", async () => {
      const refusal = { status: 503, headers: { "retry-after": "10" } };
      for (const other of [{ status: 0 }, { status: 500 }]) {
        const { sent } = server(
          { after: 3_000, ...refusal },
          { after: 2_000, ...other },
          { after: 100 },
        );
        expect(await ask()).toEqual({ status: 200, waited: 13_100 });
        expect(sent).toEqual([0, 2_000, 13_000]);
      }
    });

    it("does not count that wait again after the other request timed out", async () => {
      const { sent } = server(
        { after: 60_000 },
        { after: 500, status: 429, headers: { "retry-after": "15" } },
        { after: 100 },
      );
      const answer = await ask({ timeoutMs: 20_000, totalMs: 33_000 });
      expect(answer).toEqual({ status: 200, waited: 20_100 });
      expect(sent).toEqual([0, 2_000, 20_000]);
    });

    it("takes a refusal of the request itself over an earlier overload", async () => {
      server(
        { after: 3_000, status: 503, headers: { "retry-after": "10" } },
        { after: 2_000, status: 400 },
      );
      expect(await ask()).toEqual({ status: 400, waited: 4_000 });
    });

    it("sends no second request once the attempt has timed out", async () => {
      // Next's cache lock makes a request deaf to its signal.
      const f = vi.fn(
        () =>
          new Promise<Response>((_, reject) => setTimeout(() => reject(new Error("late")), 3_000)),
      );
      vi.stubGlobal("fetch", f);
      expect(await ask({ retries: 0, timeoutMs: 1_000 })).toEqual({
        status: "late",
        waited: 3_000,
      });
      expect(f).toHaveBeenCalledTimes(1);
    });

    it("cancels both at the timeout", async () => {
      const { inits } = server({ after: 60_000 }, { after: 60_000 });
      expect(await ask({ retries: 0, timeoutMs: 5_000 })).toEqual({
        status: "aborted",
        waited: 5_000,
      });
      expect(inits.map((i) => i.signal!.aborted)).toEqual([true, true]);
    });
  });

  describe("totalMs", () => {
    const hang = () =>
      vi.fn(
        (_url: string | URL, init: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            (init.signal as AbortSignal).addEventListener("abort", () =>
              reject(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          }),
      );

    it("lets one attempt use the whole budget, and does not ask again after it", async () => {
      vi.useFakeTimers();
      const f = hang();
      vi.stubGlobal("fetch", f);
      const t0 = Date.now();
      const failed = expect(
        resilientFetch("https://x.test", { timeoutMs: 30_000, totalMs: 30_000 }),
      ).rejects.toThrow("aborted");
      await vi.runAllTimersAsync();
      await failed;
      expect(f).toHaveBeenCalledTimes(1);
      expect(Date.now() - t0).toBe(30_000);
    });

    it("still retries a quick failure, and cuts the last attempt at the budget", async () => {
      vi.useFakeTimers();
      const f = hang();
      f.mockImplementationOnce(async () => res(503));
      vi.stubGlobal("fetch", f);
      const t0 = Date.now();
      const failed = expect(
        resilientFetch("https://x.test", { timeoutMs: 30_000, totalMs: 30_000 }),
      ).rejects.toThrow("aborted");
      await vi.runAllTimersAsync();
      await failed;
      expect(f).toHaveBeenCalledTimes(2);
      expect(Date.now() - t0).toBe(30_000);
    });

    it("returns the refusal when waiting to retry would outlast the budget", async () => {
      const f = vi.fn(async () => res(429, { "retry-after": "20" }));
      vi.stubGlobal("fetch", f);
      const answer = await resilientFetch("https://x.test", { totalMs: 10_000 });
      expect(answer.status).toBe(429);
      expect(f).toHaveBeenCalledTimes(1);
    });
  });
});
