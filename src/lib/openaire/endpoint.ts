/**
 * The research-products search of the OpenAIRE Graph API, shared by the two clients
 * that ask it (by ORCID iD here, by DOI in `repositoryCopies/openaire.ts`).
 *
 * v3 is the version OpenAIRE calls current and stable. It removed v1 on 2026-11-06,
 * which answered 405 from then on, and v2 is deprecated without a date. Its changelog:
 * https://graph.openaire.eu/docs/apis/graph-api/parameter-based-queries/changelog/
 */
export const OPENAIRE_PRODUCTS_API = "https://api.openaire.eu/graph/v3/research-products";
