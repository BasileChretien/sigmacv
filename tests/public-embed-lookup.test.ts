import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import type { ResolvedAuthor } from "@/lib/openalex/resolveAuthor";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

const mocks = vi.hoisted(() => ({ findUnique: vi.fn() }));
vi.mock("@/lib/db", () => ({ prisma: { cv: { findUnique: mocks.findUnique } } }));

import { getPublicCvForEmbed } from "@/lib/cv/publicEmbed";

const resolved: ResolvedAuthor = {
  orcid: "0000-0002-7483-2489",
  authorIds: ["A5001069481", "A5136414971"],
  displayName: "Basile Chrétien",
};
const built = buildCanonicalCv({
  id: "cv_l",
  resolved,
  works: worksFixture as unknown as OpenAlexWork[],
  now: "2026-06-02T00:00:00.000Z",
});
// An email the owner did NOT publish (no `display.publicContact.email`).
const DOC = { ...built, owner: { ...built.owner, contact: { email: "basile@example.org" } } };

const row = (patch: Record<string, unknown> = {}) => ({
  published: true,
  publicIndexable: true,
  allowEmbedding: true,
  embedOrigins: ["https://www.unicaen.fr"],
  document: DOC,
  ...patch,
});

beforeEach(() => mocks.findUnique.mockReset());

describe("getPublicCvForEmbed", () => {
  it("looks the CV up by its public slug", async () => {
    mocks.findUnique.mockResolvedValue(null);
    await getPublicCvForEmbed("ada-x7");
    expect(mocks.findUnique.mock.calls[0]![0].where).toEqual({ publicSlug: "ada-x7" });
  });

  it("answers missing for no such slug, an unpublished CV or an unreadable document", async () => {
    for (const value of [null, row({ published: false }), row({ document: { junk: true } })]) {
      mocks.findUnique.mockResolvedValue(value);
      expect(await getPublicCvForEmbed("ada-x7")).toEqual({ status: "missing" });
    }
  });

  it("answers off for a published CV whose owner has not allowed embedding", async () => {
    mocks.findUnique.mockResolvedValue(row({ allowEmbedding: false }));
    expect(await getPublicCvForEmbed("ada-x7")).toEqual({ status: "off" });
  });

  it("returns the PUBLIC projection with the indexing choice and the sites", async () => {
    mocks.findUnique.mockResolvedValue(row({ publicIndexable: false }));
    const lookup = await getPublicCvForEmbed("ada-x7");
    expect(lookup.status).toBe("ok");
    if (lookup.status !== "ok") return;
    expect(lookup.indexable).toBe(false);
    expect(lookup.embedOrigins).toEqual(["https://www.unicaen.fr"]);
    // Contact details the owner did not publish are gone before any render.
    expect(JSON.stringify(lookup.cv)).not.toContain("basile@example.org");
  });
});
