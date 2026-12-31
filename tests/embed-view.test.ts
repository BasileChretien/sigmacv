import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import { addSection } from "@/lib/canonical/curate";
import type { CanonicalCv } from "@/lib/canonical/schema";
import {
  EMBED_MAX_LIMIT,
  embeddableSections,
  embedCv,
  embedVariantKey,
  parseEmbedRequest,
} from "@/lib/cv/embed";
import { projectCvForPublic } from "@/lib/cv/publicProjection";
import { selectSections } from "@/lib/render/citationItems";
import type { ResolvedAuthor } from "@/lib/openalex/resolveAuthor";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

const works = worksFixture as unknown as OpenAlexWork[];
const resolved: ResolvedAuthor = {
  orcid: "0000-0002-7483-2489",
  authorIds: ["A5001069481", "A5136414971"],
  displayName: "Basile Chrétien",
};

function baseCv(): CanonicalCv {
  return buildCanonicalCv({ id: "cv_e", resolved, works, now: "2026-06-02T00:00:00.000Z" });
}

/** The public CV with a written narrative section and an empty statement. */
function publicCv(): CanonicalCv {
  const withProse = addSection(addSection(baseCv(), "narrative-knowledge"), "statement");
  return projectCvForPublic({
    ...withProse,
    sections: withProse.sections.map((s) =>
      s.type === "narrative-knowledge" ? { ...s, body: "I study drug safety signals." } : s,
    ),
  });
}

const params = (q: string) => new URLSearchParams(q);
const listedIds = (cv: CanonicalCv) => selectSections(cv).map((s) => s.section.id);
const publicationsListed = (cv: CanonicalCv) =>
  selectSections(cv).find((s) => s.section.id === "publications")?.items.length ?? 0;

describe("parseEmbedRequest", () => {
  it("needs a well-formed section", () => {
    expect(parseEmbedRequest(params(""))).toBeNull();
    expect(parseEmbedRequest(params("section="))).toBeNull();
    expect(parseEmbedRequest(params("section=<script>"))).toBeNull();
    expect(parseEmbedRequest(params(`section=${"a".repeat(201)}`))).toBeNull();
    expect(parseEmbedRequest(params("section=statement:0:12"))).toEqual({
      sectionId: "statement:0:12",
      filters: {},
    });
  });

  it("reads the public page's filters", () => {
    expect(parseEmbedRequest(params("section=publications&since=2020&type=article&oa=1"))).toEqual({
      sectionId: "publications",
      filters: { since: 2020, type: "article", oa: true },
    });
  });

  it("keeps a limit only between 1 and the maximum", () => {
    expect(parseEmbedRequest(params("section=publications&limit=10"))?.limit).toBe(10);
    expect(parseEmbedRequest(params(`section=publications&limit=${EMBED_MAX_LIMIT}`))?.limit).toBe(
      EMBED_MAX_LIMIT,
    );
    for (const bad of ["0", String(EMBED_MAX_LIMIT + 1), "1000", "5.5", "-3", "ten", ""]) {
      expect(parseEmbedRequest(params(`section=publications&limit=${bad}`))).not.toHaveProperty(
        "limit",
      );
    }
  });
});

describe("embedVariantKey", () => {
  it("is stable for the same request and differs when anything shown differs", () => {
    const a = parseEmbedRequest(params("section=publications&since=2020"))!;
    const b = parseEmbedRequest(params("since=2020&section=publications"))!;
    expect(embedVariantKey(a)).toBe(embedVariantKey(b));
    const keys = [
      "section=publications",
      "section=publications&since=2020",
      "section=publications&oa=1",
      "section=publications&limit=5",
      "section=preprints",
    ].map((q) => embedVariantKey(parseEmbedRequest(params(q))!));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("embedCv", () => {
  it("keeps only the requested section, and never the header's summary block", () => {
    const cv = publicCv();
    const view = embedCv(
      { ...cv, display: { ...cv.display, summaryBlockPosition: "top" } },
      { sectionId: "publications", filters: {} },
    )!;
    expect(listedIds(view)).toEqual(["publications"]);
    expect(view.display.summaryBlockPosition).toBe("header");
    // Hidden, not removed: a narrative's references to other works still resolve.
    expect(view.sections).toHaveLength(cv.sections.length);
    expect(publicationsListed(view)).toBe(publicationsListed(cv));
  });

  it("shows a written narrative section on its own", () => {
    const view = embedCv(publicCv(), { sectionId: "narrative-knowledge", filters: {} })!;
    expect(listedIds(view)).toEqual(["narrative-knowledge"]);
  });

  it("has nothing to show for an unknown, hidden or empty section", () => {
    const cv = publicCv();
    expect(embedCv(cv, { sectionId: "nope", filters: {} })).toBeNull();
    const hidden = {
      ...cv,
      sections: cv.sections.map((s) => (s.id === "publications" ? { ...s, visible: false } : s)),
    };
    expect(embedCv(hidden, { sectionId: "publications", filters: {} })).toBeNull();
    const statement = cv.sections.find((s) => s.type === "statement")!;
    expect(embedCv(cv, { sectionId: statement.id, filters: {} })).toBeNull();
    expect(embedCv(cv, { sectionId: "publications", filters: { since: 3000 } })).toBeNull();
  });

  it("counts a narrative's contribution cards only when the page prints one", () => {
    const withCards = (contributions: { id: string; title?: string; itemId?: string }[]) => {
      const cv = publicCv();
      return {
        ...cv,
        sections: cv.sections.map((s) =>
          s.type === "narrative-knowledge" ? { ...s, body: "", contributions } : s,
        ),
      } as CanonicalCv;
    };
    const request = { sectionId: "narrative-knowledge", filters: {} };
    const offered = (cv: CanonicalCv) => embeddableSections(cv).map((s) => s.id);
    // Blank, or pointing to a work no longer on the record: the page skips both.
    for (const card of [{ id: "c1" }, { id: "c1", itemId: "gone" }]) {
      expect(embedCv(withCards([card]), request)).toBeNull();
      expect(offered(withCards([card]))).not.toContain("narrative-knowledge");
    }
    const printable = withCards([{ id: "c1" }, { id: "c2", title: "A cohort" }]);
    expect(embedCv(printable, request)).not.toBeNull();
    expect(offered(printable)).toContain("narrative-knowledge");
  });

  it("applies the public page's filters", () => {
    const cv = publicCv();
    const years = selectSections(cv)
      .find((s) => s.section.id === "publications")!
      .items.map((i) => i.meta.year ?? 0);
    const latest = Math.max(...years);
    const view = embedCv(cv, { sectionId: "publications", filters: { since: latest } })!;
    expect(publicationsListed(view)).toBe(years.filter((y) => y >= latest).length);
    expect(publicationsListed(view)).toBeLessThan(publicationsListed(cv));
  });

  it("caps Publications at the tighter of the owner's cap and the embed's limit", () => {
    const cv = publicCv();
    expect(publicationsListed(cv)).toBeGreaterThanOrEqual(3);
    const asked = (view: CanonicalCv | null) => publicationsListed(view!);
    expect(asked(embedCv(cv, { sectionId: "publications", filters: {}, limit: 1 }))).toBe(1);
    const capped = { ...cv, display: { ...cv.display, publicationsLimit: 2 } };
    expect(asked(embedCv(capped, { sectionId: "publications", filters: {}, limit: 1 }))).toBe(1);
    expect(asked(embedCv(capped, { sectionId: "publications", filters: {}, limit: 10 }))).toBe(2);
    expect(asked(embedCv(capped, { sectionId: "publications", filters: {} }))).toBe(2);
  });

  it("leaves the owner's cap alone when the section is not Publications", () => {
    const cv = { ...publicCv(), display: { ...publicCv().display, publicationsLimit: 3 } };
    const view = embedCv(cv, { sectionId: "narrative-knowledge", filters: {}, limit: 1 })!;
    expect(view.display.publicationsLimit).toBe(3);
  });

  it("does not change the CV it was given", () => {
    const cv = publicCv();
    const before = JSON.stringify(cv);
    embedCv(cv, { sectionId: "publications", filters: { since: 2020 }, limit: 1 });
    expect(JSON.stringify(cv)).toBe(before);
  });
});
