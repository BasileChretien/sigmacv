import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({
  getEnv: () => ({
    ORCID_CLIENT_ID: "id",
    ORCID_CLIENT_SECRET: "secret",
    ORCID_ENVIRONMENT: "production",
  }),
}));
vi.mock("@/lib/openaire/auth", () => ({ getOpenaireAccessToken: async () => undefined }));

import { fetchCrossrefByOrcid } from "@/lib/crossref/client";
import { fetchDataciteOutputs } from "@/lib/datacite/client";
import { fetchDblpConferencePapers } from "@/lib/dblp/client";
import { fetchOpenaireOutputs } from "@/lib/openaire/client";
import {
  fetchOrcidDistinctions,
  fetchOrcidEducation,
  fetchOrcidFundings,
  fetchOrcidInvitedPositions,
  fetchOrcidPeerReviews,
  fetchOrcidPositions,
  fetchOrcidService,
  fetchOrcidWorks,
} from "@/lib/orcid/client";

const ORCID = "0000-0002-1825-0097";
type Client = (onFailure: () => void) => Promise<unknown>;

/** Every client whose items survive its silence (`cv/keepOnFailure.ts`). */
const CLIENTS: Record<string, Client> = {
  datacite: (f) => fetchDataciteOutputs(ORCID, f),
  openaire: (f) => fetchOpenaireOutputs(ORCID, f),
  dblp: (f) => fetchDblpConferencePapers(ORCID, f),
  // One query answers for both kinds.
  crossref: async (f) => {
    const { grants, reviews } = await fetchCrossrefByOrcid(ORCID, "m@example.org", f);
    return [...grants, ...reviews];
  },
  "orcid.positions": (f) => fetchOrcidPositions(ORCID, f),
  "orcid.education": (f) => fetchOrcidEducation(ORCID, f),
  "orcid.distinctions": (f) => fetchOrcidDistinctions(ORCID, f),
  "orcid.invited": (f) => fetchOrcidInvitedPositions(ORCID, f),
  "orcid.service": (f) => fetchOrcidService(ORCID, f),
  "orcid.peerReviews": (f) => fetchOrcidPeerReviews(ORCID, f),
  "orcid.fundings": (f) => fetchOrcidFundings(ORCID, f),
  "orcid.works": (f) => fetchOrcidWorks(ORCID, f),
};

/** A fetch that grants the ORCID token and answers `answer` to anything else. */
const answering = (answer: () => Response) =>
  vi.fn(async (url: string | URL, init?: RequestInit) =>
    init?.method === "POST" && String(url).includes("token")
      ? new Response(JSON.stringify({ access_token: "t" }))
      : answer(),
  );

async function run(client: Client) {
  const onFailure = vi.fn();
  const pending = client(onFailure);
  await vi.runAllTimersAsync();
  return { value: await pending, reported: onFailure.mock.calls.length > 0 };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(Object.entries(CLIENTS))("%s", (_name, client) => {
  it("reports a source that did not answer, and still fails soft", async () => {
    vi.stubGlobal(
      "fetch",
      answering(() => new Response("down", { status: 503 })),
    );
    const { value, reported } = await run(client);
    expect(reported).toBe(true);
    expect(value ?? []).toEqual([]);
  });

  it("does not report a source that answered with nothing", async () => {
    vi.stubGlobal(
      "fetch",
      answering(() => new Response("{}")),
    );
    expect((await run(client)).reported).toBe(false);
  });
});

describe("Crossref list queries", () => {
  /** A fetch whose first request answers only when the caller gives up. */
  const hangingFirst = (then: () => Promise<Response>) =>
    vi
      .fn((_url: string | URL, _init: RequestInit) => then())
      .mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      );

  it("asks again when the first request hangs", async () => {
    const f = hangingFirst(async () => new Response('{"message":{"items":[{"DOI":"10.7/r"}]}}'));
    vi.stubGlobal("fetch", f);
    const { value, reported } = await run(CLIENTS.crossref!);
    expect(value).toHaveLength(1);
    expect(reported).toBe(false);
  });

  it("wait for an answer that takes 14 s, as Crossref does on a slow day", async () => {
    const f = vi.fn(
      (_url: string | URL, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
          setTimeout(
            () => resolve(new Response('{"message":{"items":[{"DOI":"10.7/r"}]}}')),
            14_000,
          );
        }),
    );
    vi.stubGlobal("fetch", f);
    const { value, reported } = await run(CLIENTS.crossref!);
    expect(value).toHaveLength(1);
    expect(reported).toBe(false);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("hold a sync for 20 s at most", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string | URL, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal!.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
    );
    const t0 = Date.now();
    let waited = 0;
    await run((f) => CLIENTS.crossref!(f).finally(() => (waited = Date.now() - t0)));
    expect(waited).toBe(20_000);
  });
});
