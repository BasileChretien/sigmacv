/**
 * DOI prefixes that DataCite registered, for which Crossref holds no record.
 *
 * A prefix belongs to one registration agency, so asking Crossref about one of these is
 * a request that can only answer 404, and a CV can hold a hundred of them. Listed: the
 * ones the works of CVs carry most (arXiv, Zenodo, OSF…). A DOI with a DataCite prefix
 * missing here costs one request and gets the same answer.
 *
 * Checked 2026-12-29: `https://doi.org/doiRA/<prefix>` names DataCite for each, and
 * Crossref's `filter=prefix:…` counts no work under any. Check both before adding one:
 * some data repositories register with Crossref (10.2210, the Protein Data Bank).
 */
const DATACITE_PREFIXES: ReadonlySet<string> = new Set([
  "10.5281", // Zenodo
  "10.48550", // arXiv
  "10.17605", // OSF
  "10.6084", // figshare
  "10.5061", // Dryad
  "10.7910", // Harvard Dataverse
  "10.17632", // Mendeley Data
  "10.13140", // ResearchGate
  "10.5517", // Cambridge Crystallographic Data Centre
  "10.17863", // University of Cambridge repository
  "10.17615", // University of North Carolina repository
  "10.58079", // Hypotheses (OpenEdition)
]);

/** Whether Crossref can hold a record for this bare, lower-cased DOI. */
export function mayBeInCrossref(doi: string): boolean {
  return !DATACITE_PREFIXES.has(doi.slice(0, doi.indexOf("/")));
}
