import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  formatOnWorker: vi.fn(),
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  hashed: vi.fn(),
}));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  const createHash = (algorithm: string) => {
    const hash = real.createHash(algorithm);
    const update = hash.update.bind(hash) as (data: string) => typeof hash;
    return Object.assign(hash, {
      update: (data: string) => {
        mocks.hashed(data);
        return update(data);
      },
    });
  };
  return { ...real, createHash };
});
vi.mock("@/lib/log", () => ({ logger: mocks.log }));
vi.mock("@/lib/citeproc/assets", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/citeproc/assets")>();
  return { ...real, getStyleXml: vi.fn(real.getStyleXml) };
});
vi.mock("@/lib/citeproc/bibliographyWorker", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/citeproc/bibliographyWorker")>()),
  formatOnWorker: mocks.formatOnWorker,
}));

import { getStyleXml, registerStyleXml } from "@/lib/citeproc/assets";
import { BibliographyTimeoutError } from "@/lib/citeproc/bibliographyWorker";
import {
  bibliographyKey,
  cachedBibliography,
  storeBibliography,
  type BibliographyRequest,
} from "@/lib/citeproc/engine";
import { CitationsBusyError, warmBibliographies } from "@/lib/citeproc/warm";

let run = 0;
function request(n: number): BibliographyRequest {
  run++;
  return {
    items: Array.from({ length: n }, (_, i) => ({ id: `${run}-${i}`, type: "book" })),
    styleKey: "apa",
    locale: "en-US",
    outputFormat: "html",
  } as BibliographyRequest;
}
const cached = (r: BibliographyRequest) => cachedBibliography(bibliographyKey(r));
const answer = (id: string) => [{ id, content: id }];

beforeEach(() => {
  mocks.formatOnWorker.mockReset();
  mocks.log.warn.mockReset();
});

describe("warmBibliographies", () => {
  it("formats what is missing, keeps what is cached", async () => {
    const [known, missing, empty] = [request(40), request(40), request(0)];
    storeBibliography(bibliographyKey(known), answer("known"));
    mocks.formatOnWorker.mockResolvedValue(answer("new"));
    await warmBibliographies([known, missing, empty]);
    expect(mocks.formatOnWorker).toHaveBeenCalledTimes(1);
    expect(cached(known)).toEqual(answer("known"));
    expect(cached(missing)).toEqual(answer("new"));
  });

  it("leaves a small remainder to the main thread", async () => {
    await warmBibliographies([request(10), request(19)]);
    expect(mocks.formatOnWorker).not.toHaveBeenCalled();
    mocks.formatOnWorker.mockResolvedValue([]);
    await warmBibliographies([request(10), request(20)]);
    expect(mocks.formatOnWorker).toHaveBeenCalledTimes(2);
  });

  it("formats a bibliography once for two readers at the same time", async () => {
    const r = request(40);
    mocks.formatOnWorker.mockResolvedValue(answer("once"));
    await Promise.all([warmBibliographies([r]), warmBibliographies([r])]);
    expect(mocks.formatOnWorker).toHaveBeenCalledTimes(1);
  });

  it("still holds an already cached list after other CVs filled the cache meanwhile", async () => {
    const [known, missing] = [request(40), request(40)];
    storeBibliography(bibliographyKey(known), answer("known"));
    mocks.formatOnWorker.mockImplementation(async () => {
      for (let i = 0; i < 100; i++) storeBibliography(`other-${i}`, []);
      return answer("new");
    });
    await warmBibliographies([known, missing]);
    expect(cached(known)).toEqual(answer("known"));
    expect(cached(missing)).toEqual(answer("new"));
  });

  it("caches nothing and does not fail when the thread does", async () => {
    const [bad, good] = [request(40), request(40)];
    mocks.formatOnWorker
      .mockRejectedValueOnce(new Error("thread died"))
      .mockResolvedValueOnce(answer("good"));
    await expect(warmBibliographies([bad, good])).resolves.toBeUndefined();
    expect(cached(bad)).toBeUndefined();
    expect(cached(good)).toEqual(answer("good"));
    expect(mocks.log.warn).toHaveBeenCalledWith("citeproc.worker_fallback", expect.anything());
    // …and the failure is not remembered.
    mocks.formatOnWorker.mockResolvedValue(answer("later"));
    await warmBibliographies([bad]);
    expect(cached(bad)).toEqual(answer("later"));
  });

  it("throws on a timeout, so the main thread never tries that document", async () => {
    mocks.formatOnWorker
      .mockRejectedValueOnce(new BibliographyTimeoutError(5))
      .mockRejectedValueOnce(new Error("restarted"));
    await expect(warmBibliographies([request(40), request(40)])).rejects.toBeInstanceOf(
      BibliographyTimeoutError,
    );
    // The CV is refused at once: its other lists are not formatted for nothing.
    expect(mocks.formatOnWorker).toHaveBeenCalledTimes(1);
  });

  it("refuses a CV while 12,000 works are waiting, without trying it on the main thread", async () => {
    let finish = () => {};
    mocks.formatOnWorker.mockReturnValue(
      new Promise((resolve) => (finish = () => resolve(answer("done")))),
    );
    // Whatever its size, a CV is taken while there is still room.
    const waiting = [request(11_999), request(5_000)].map((r) => warmBibliographies([r]));
    await expect(warmBibliographies([request(40)])).rejects.toBeInstanceOf(CitationsBusyError);
    await expect(warmBibliographies([request(5)])).resolves.toBeUndefined();
    expect(mocks.formatOnWorker).toHaveBeenCalledTimes(2);
    finish();
    await Promise.all(waiting);
    await expect(warmBibliographies([request(40)])).resolves.toBeUndefined();
  });

  // Custom styles sit in one map for the whole process, by id, and two CVs can hold
  // different revisions of the same style.
  it("formats every list of a CV in its own custom style, whatever is registered meanwhile", async () => {
    registerStyleXml("shared-id", "<mine/>");
    mocks.formatOnWorker.mockImplementation(async () => {
      registerStyleXml("shared-id", "<theirs/>");
      return answer("done");
    });
    await warmBibliographies([40, 40].map((n) => ({ ...request(n), styleKey: "shared-id" })));
    expect(mocks.formatOnWorker.mock.calls.map(([job]) => job.styleXml)).toEqual([
      "<mine/>",
      "<mine/>",
    ]);
  });

  it("does not mix up two revisions of a style that share an id", async () => {
    const r = { ...request(40), styleKey: "revised" };
    mocks.formatOnWorker.mockImplementation(async ({ styleXml }) => answer(styleXml));
    registerStyleXml("revised", "<v1/>");
    const first = warmBibliographies([r]);
    registerStyleXml("revised", "<v2/>");
    await Promise.all([first, warmBibliographies([r])]);
    expect(cached(r)).toEqual(answer("<v2/>"));
    registerStyleXml("revised", "<v1/>");
    expect(cached(r)).toEqual(answer("<v1/>"));
  });

  it("hashes a style once for all the lists of a CV: a custom one can be large", () => {
    const style = `<style>${"x".repeat(1000)}</style>`;
    mocks.hashed.mockClear();
    const keys = [40, 40, 40].map((n) => bibliographyKey(request(n), style));
    expect(new Set(keys).size).toBe(3);
    expect(mocks.hashed.mock.calls.filter(([data]) => data.includes("xxxx"))).toHaveLength(1);
  });

  it("tells two styles apart that differ only in a malformed character", () => {
    // Half a surrogate pair: UTF-8, which the hash reads, has one replacement for all.
    const r = request(1);
    expect(bibliographyKey(r, "<a>\ud800</a>")).not.toBe(bibliographyKey(r, "<a>\ud801</a>"));
  });

  it("tells two lists apart that a weak checksum would not", () => {
    // "Ab" and "BA" have the same 32-bit djb2 hash.
    const titled = (title: string) => ({
      ...request(0),
      items: [{ id: "x", type: "book", title }] as BibliographyRequest["items"],
    });
    expect(bibliographyKey(titled("Ab"))).not.toBe(bibliographyKey(titled("BA")));
  });

  it("leaves it to the render when a style cannot be read", async () => {
    vi.mocked(getStyleXml).mockImplementationOnce(() => {
      throw new Error("EMFILE");
    });
    await expect(warmBibliographies([request(40)])).resolves.toBeUndefined();
    expect(mocks.formatOnWorker).not.toHaveBeenCalled();
    expect(mocks.log.warn).toHaveBeenCalledWith("citeproc.worker_fallback", expect.anything());
  });

  it("formats a list that a CV prints twice only once", async () => {
    const r = request(40);
    mocks.formatOnWorker.mockResolvedValue(answer("once"));
    await warmBibliographies([r, r]);
    expect(mocks.formatOnWorker).toHaveBeenCalledTimes(1);
  });

  it("gives the room back when a CV fails", async () => {
    mocks.formatOnWorker.mockRejectedValue(new BibliographyTimeoutError(5));
    for (const r of [request(12_000), request(12_000)]) {
      await expect(warmBibliographies([r])).rejects.toBeInstanceOf(BibliographyTimeoutError);
    }
  });
});
