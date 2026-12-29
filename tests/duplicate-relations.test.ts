import { describe, expect, it, vi } from "vitest";
import type { CrossrefWork } from "@/lib/crossref/record";
import { annotateDuplicatesWithRelations } from "@/lib/cv/duplicateRelations";
import {
  CANONICAL_SCHEMA_VERSION,
  DisplayChoicesSchema,
  type CanonicalCv,
  type CvItem,
  type CvSectionType,
} from "@/lib/canonical/schema";

const DISPLAY = DisplayChoicesSchema.parse({});

/** A Crossref lookup over fixed records; a DOI without one was not answered for. */
const lookup = (records: Record<string, CrossrefWork>) => ({
  load: vi.fn(async (_dois: readonly string[]) => new Map(Object.entries(records))),
});
const relation = (key: string, doi: string): CrossrefWork => ({
  relation: { [key]: [{ "id-type": "doi", id: doi }] },
});

function cite(id: string, title: string, doi: string, year: number, peerReviewed = false): CvItem {
  return {
    id,
    source: "openalex",
    sourceId: id,
    csl: { id, type: "article-journal", title, DOI: doi, author: [{ family: "Smith" }] },
    included: true,
    notMine: false,
    order: 0,
    authoredBySelf: false,
    selfNameVariants: [],
    meta: { year, doi, peerReviewed },
  };
}

function cvWithPair(): CanonicalCv {
  const sections: Array<{ id: string; type: CvSectionType; items: CvItem[] }> = [
    {
      id: "publications",
      type: "publications",
      items: [cite("W_pub", "Shared Title", "10.1234/pub", 2024, true)],
    },
    {
      id: "preprints",
      type: "preprints",
      items: [cite("W_pre", "Shared Title", "10.1101/pre", 2023)],
    },
  ];
  return {
    schemaVersion: CANONICAL_SCHEMA_VERSION,
    id: "cv",
    owner: {
      orcid: "0000-0002-7483-2489",
      openAlexAuthorIds: [],
      displayName: "T",
      links: [],
      countsByYear: [],
    },
    display: DISPLAY,
    sections: sections.map((s, i) => ({
      id: s.id,
      type: s.type,
      title: s.id,
      visible: true,
      order: i,
      items: s.items,
    })),
    presets: [],
    provenance: { generatedAt: "2026-01-01T00:00:00.000Z", sources: ["openalex"] },
  };
}

function preprintHint(cv: CanonicalCv) {
  const pre = cv.sections.find((s) => s.id === "preprints")!.items[0]!;
  return pre.meta.duplicateOf;
}

describe("annotateDuplicatesWithRelations", () => {
  it("upgrades an ambiguous pair to the 'related' tier from a Crossref relation", async () => {
    const crossref = lookup({
      "10.1101/pre": relation("is-preprint-of", "10.1234/pub"),
      "10.1234/pub": {},
    });
    const out = await annotateDuplicatesWithRelations(cvWithPair(), crossref);
    expect(preprintHint(out)).toMatchObject({
      tier: "related",
      relationship: "preprint-of",
      itemId: "W_pub",
    });
    // Only the two candidate DOIs were looked up.
    expect([...crossref.load.mock.calls[0]![0]].sort()).toEqual(["10.1101/pre", "10.1234/pub"]);
  });

  it("returns the CV unchanged when Crossref reports no relations", async () => {
    const input = cvWithPair();
    const out = await annotateDuplicatesWithRelations(input, lookup({ "10.1234/pub": {} }));
    expect(out).toBe(input);
  });

  it("does nothing (no lookups) when there are no ambiguous pairs", async () => {
    const noDup: CanonicalCv = {
      ...cvWithPair(),
      sections: [cvWithPair().sections[0]!], // a single work, no partner
    };
    const crossref = lookup({});
    expect(await annotateDuplicatesWithRelations(noDup, crossref)).toBe(noDup);
    expect(crossref.load).not.toHaveBeenCalled();
  });

  it("keeps the link the previous CV had when Crossref does not answer", async () => {
    const answered = lookup({
      "10.1101/pre": relation("is-preprint-of", "10.1234/pub"),
      "10.1234/pub": {},
    });
    const previous = await annotateDuplicatesWithRelations(cvWithPair(), answered);
    const silent = await annotateDuplicatesWithRelations(cvWithPair(), lookup({}), previous);
    expect(preprintHint(silent)).toEqual(preprintHint(previous));
    // The work that did not answer may be the one that asserted it.
    const half = await annotateDuplicatesWithRelations(
      cvWithPair(),
      lookup({ "10.1101/pre": {} }),
      previous,
    );
    expect(preprintHint(half)).toEqual(preprintHint(previous));
    // Answers from both without the link withdraw it.
    const without = lookup({ "10.1101/pre": {}, "10.1234/pub": {} });
    const input = cvWithPair();
    expect(await annotateDuplicatesWithRelations(input, without, previous)).toBe(input);
  });

  it("applies the relation of one work when the other was not answered for", async () => {
    const crossref = lookup({ "10.1234/pub": relation("has-preprint", "10.1101/pre") });
    const out = await annotateDuplicatesWithRelations(cvWithPair(), crossref);
    expect(preprintHint(out)).toMatchObject({ tier: "related", relationship: "preprint-of" });
  });
});
