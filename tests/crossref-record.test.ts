import { describe, expect, it } from "vitest";
import {
  creditRolesOf,
  dataLinksOf,
  gapFieldsOf,
  isRetracted,
  versionRelationsOf,
} from "@/lib/crossref/record";

const ORCID = "0000-0002-7483-2489";
const doi = (id: string) => ({ "id-type": "doi", id });

describe("gapFieldsOf", () => {
  it("extracts the bibliographic gap fields", () => {
    expect(
      gapFieldsOf({
        "container-title": ["Journal of Tests", "J Tests"],
        volume: "12",
        issue: "3",
        page: "1-9",
        ISSN: ["1234-5678", " ", 5],
        publisher: "Pub Co",
        title: ["ignored"],
      }),
    ).toEqual({
      "container-title": "Journal of Tests",
      volume: "12",
      issue: "3",
      page: "1-9",
      ISSN: ["1234-5678"],
      publisher: "Pub Co",
    });
  });

  it("decodes the HTML entities and drops the tags Crossref leaves in names", () => {
    expect(
      gapFieldsOf({
        "container-title": ["Astronomy &amp; Astrophysics"],
        publisher: "Wiley &amp; <b>Sons</b>",
      }),
    ).toEqual({ "container-title": "Astronomy & Astrophysics", publisher: "Wiley & Sons" });
  });

  it("accepts plain strings where a list is usual", () => {
    expect(gapFieldsOf({ "container-title": " J ", ISSN: "1234-5678" })).toEqual({
      "container-title": "J",
      ISSN: "1234-5678",
    });
  });

  it("is null when no gap field is usable", () => {
    expect(gapFieldsOf({})).toBeNull();
    expect(gapFieldsOf({ "container-title": [], volume: "  ", ISSN: [], page: 4 })).toBeNull();
    expect(gapFieldsOf({ ISSN: " " })).toBeNull();
  });
});

describe("versionRelationsOf", () => {
  it("maps preprint/version relations to normalized targets", () => {
    const relation = {
      "has-preprint": [doi("10.1101/Pre.123")],
      "is-version-of": [doi("https://doi.org/10.5555/VOR")],
      "is-supplement-to": [doi("10.9/ignored")],
    };
    expect(versionRelationsOf({ relation })).toEqual([
      { target: "10.1101/pre.123", kind: "preprint-pair" },
      { target: "10.5555/vor", kind: "version" },
    ]);
  });

  it("is empty without a relation block", () => {
    expect(versionRelationsOf({})).toEqual([]);
    expect(versionRelationsOf({ relation: [] })).toEqual([]);
  });

  it("dedupes a target that appears under two relation keys", () => {
    const relation = { "is-preprint-of": [doi("10.1/same")], "has-version": [doi("10.1/same")] };
    expect(versionRelationsOf({ relation })).toEqual([
      { target: "10.1/same", kind: "preprint-pair" },
    ]);
  });
});

describe("isRetracted", () => {
  it("reads both retraction pathways", () => {
    expect(isRetracted({ "updated-by": [null, { type: "retraction" }] })).toBe(true);
    expect(isRetracted({ relation: { "is-retracted-by": [{ id: "10.1/notice" }] } })).toBe(true);
    expect(isRetracted({ relation: { "is-retracted-by": { id: "10.1/notice" } } })).toBe(true);
  });

  it("is false for a correction, an empty relation or nothing", () => {
    expect(isRetracted({ "updated-by": [{ type: "correction" }], relation: {} })).toBe(false);
    expect(isRetracted({ relation: { "is-retracted-by": [] } })).toBe(false);
    expect(isRetracted({})).toBe(false);
  });
});

describe("dataLinksOf", () => {
  it("reads supplement / part / reference relations to data and code deposits", () => {
    const relation = {
      "is-supplemented-by": [
        // Any non-figshare DOI qualifies for a publisher-asserted supplement.
        doi("https://doi.org/10.1000/SUPP.1"),
        doi("10.6084/m9.figshare.99"), // figshare → dropped
        { "id-type": "issn", id: "1234-5678" }, // not a DOI/URL → dropped
        { "id-type": "doi" }, // no id → dropped
        "junk",
      ],
      "has-part": [
        doi("10.5281/zenodo.7"), // Zenodo → kept
        doi("10.1000/chapter.2"), // plain part → dropped (strict)
      ],
      references: [
        { "id-type": "uri", id: "https://github.com/org/repo" }, // code host → kept
        { "id-type": "url", id: "https://example.org/paper" }, // plain URL → dropped
        doi("10.5061/dryad.abc"), // Dryad → kept
      ],
      "is-preprint-of": [doi("10.5281/zenodo.8")], // wrong key → ignored
    };
    expect(dataLinksOf({ relation })).toEqual([
      { id: "10.1000/supp.1", scheme: "doi" },
      { id: "10.5281/zenodo.7", scheme: "doi" },
      { id: "https://github.com/org/repo", scheme: "url", url: "https://github.com/org/repo" },
      { id: "10.5061/dryad.abc", scheme: "doi" },
    ]);
  });

  it("is empty when there is no relation, or the keys are not arrays", () => {
    expect(dataLinksOf({})).toEqual([]);
    expect(dataLinksOf({ relation: { "is-supplemented-by": "nope", references: null } })).toEqual(
      [],
    );
  });
});

describe("creditRolesOf", () => {
  it("returns the OWNER's normalised roles, matched by ORCID", () => {
    const author = [
      { given: "Other", family: "Person", role: ["Conceptualization", "Software"] },
      {
        family: "Chrétien",
        ORCID: `http://orcid.org/${ORCID}`,
        role: [
          { value: "Writing – review & editing", vocab: "CRediT" },
          { value: "Formal analysis", vocab: "credit" },
          { value: "Wizardry", vocab: "credit" },
        ],
      },
    ];
    expect(creditRolesOf({ author }, ORCID)).toEqual(["formal-analysis", "writing-review-editing"]);
  });

  it("is null without the owner, their roles, an author list or an ORCID", () => {
    const owner = { ORCID: `https://orcid.org/${ORCID}` };
    expect(creditRolesOf({ author: [{ role: ["Software"] }] }, ORCID)).toBeNull();
    expect(creditRolesOf({ author: [owner] }, ORCID)).toBeNull();
    expect(creditRolesOf({ author: "nope" }, ORCID)).toBeNull();
    expect(creditRolesOf({ author: [{ ...owner, role: ["Software"] }] }, "")).toBeNull();
  });
});
