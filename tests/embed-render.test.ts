import { describe, expect, it } from "vitest";
import { buildCanonicalCv } from "@/lib/canonical/build";
import type { CanonicalCv } from "@/lib/canonical/schema";
import { listAvailableStyles } from "@/lib/citeproc/assets";
import { embedCv } from "@/lib/cv/embed";
import { projectCvForPublic } from "@/lib/cv/publicProjection";
import { renderEmbedHtml } from "@/lib/render/embed";
import type { ResolvedAuthor } from "@/lib/openalex/resolveAuthor";
import type { OpenAlexWork } from "@/lib/openalex/types";
import worksFixture from "./fixtures/openalex-works.json";

const works = worksFixture as unknown as OpenAlexWork[];
const resolved: ResolvedAuthor = {
  orcid: "0000-0002-7483-2489",
  authorIds: ["A5001069481", "A5136414971"],
  displayName: "Basile Chrétien",
};
const hasApa = listAvailableStyles().includes("apa");
const PAGE = "https://sigmacv.test/p/basile-chretien-ab12";

function publications(patch: Partial<CanonicalCv> = {}): CanonicalCv {
  const built = buildCanonicalCv({ id: "cv_r", resolved, works, now: "2026-06-02T00:00:00.000Z" });
  // The owner PUBLISHED their email: the page shows it, the embed still must not.
  const cv = projectCvForPublic({
    ...built,
    ...patch,
    owner: { ...built.owner, contact: { email: "basile@example.org" }, ...patch.owner },
    display: {
      ...built.display,
      highlightSelf: true,
      publicContact: { email: true, phone: false, location: false },
      ...patch.display,
    },
  });
  expect(cv.owner.contact?.email).toBe("basile@example.org");
  return embedCv(cv, { sectionId: "publications", filters: {} })!;
}

describe.skipIf(!hasApa)("renderEmbedHtml (needs vendored CSL assets)", () => {
  it("renders the one section and nothing of the header", () => {
    const html = renderEmbedHtml(publications(), { pageUrl: PAGE });
    expect(html.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(html.match(/<section class="cv-section/g)).toHaveLength(1);
    expect(html).toContain('class="cv cv-embed"');
    expect(html).not.toContain('class="cv-header');
    expect(html).not.toContain("basile@example.org");
    expect(html).not.toContain("<script");
    // The account holder is still highlighted, by identifier, as on the page.
    expect(html).toContain('class="cv-self"');
  });

  it("says whose CV it comes from, links to the full page and opens links in a new tab", () => {
    const html = renderEmbedHtml(publications(), { pageUrl: PAGE });
    const foot = html.match(/<footer class="cv-embed-foot">([\s\S]*?)<\/footer>/)?.[1] ?? "";
    expect(foot).toContain(`href="${PAGE}"`);
    expect(foot).toContain("From Basile Chrétien’s CV");
    expect(foot).toContain("SigmaCV");
    expect(foot).toMatch(/updated \w+/);
    expect(foot).toContain('target="_blank"');
  });

  it("writes the footer in the CV's language", () => {
    const html = renderEmbedHtml(publications({ display: { locale: "fr-FR" } as never }), {
      pageUrl: PAGE,
    });
    expect(html).toContain('<html lang="fr-FR">');
    expect(html).toContain("Extrait du CV de Basile Chrétien");
    expect(html).toContain("mis à jour le");
  });

  it("escapes the name and the page address", () => {
    const html = renderEmbedHtml(
      publications({ owner: { displayName: 'Ada <b>"Lovelace"</b>' } as never }),
      { pageUrl: `${PAGE}"><x>` },
    );
    const foot = html.match(/<footer class="cv-embed-foot">([\s\S]*?)<\/footer>/)?.[1] ?? "";
    expect(foot).not.toContain("<b>");
    expect(foot).not.toContain("<x>");
    expect(foot).toContain("&lt;b&gt;");
  });

  it("falls back to a plain title without a name, and drops the date without a sync", () => {
    const cv = publications({ owner: { displayName: "  " } as never });
    const html = renderEmbedHtml(
      { ...cv, provenance: { ...cv.provenance, lastSyncedAt: undefined } },
      { pageUrl: PAGE },
    );
    const foot = html.match(/<footer class="cv-embed-foot">([\s\S]*?)<\/footer>/)?.[1] ?? "";
    expect(foot).toContain("Curriculum Vitae");
    expect(foot).not.toContain("updated");
  });
});
