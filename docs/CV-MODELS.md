# CV models: reading them against the funders' rules

> Maintainer note. The catalog lives in `src/lib/canonical/cvModels.ts`, the
> documents each model was read against in `src/lib/canonical/cvModelSources.ts`.

A CV model is a starting point: it shows, orders and titles the CV's sections
the way a funder's CV is laid out. Where a funder takes its CV as an online form,
the model is a drafting aid for that form and its description says so. A model
is only as good as its last reading of the funder's rules, and funders reissue
those rules with each call. This note says how to read one and how to record it.

## Reading a model

1. Find the funder's **current** call documents on its own site: the call text,
   the applicant guide, the CV template or the notice for its submission portal.
   A university's summary may point to them but is not the source.
2. For the CV, establish:
   - where it goes (a form on a portal, an upload, a template) and for whom;
   - its headings and their order, in the funder's words;
   - its limits: pages, number of publications, time window;
   - what the funder says about metrics (impact factor, h-index, DORA);
   - its language and page format.
3. Set the model to match: `sections` (shown, in order), `display`
   (`publicationsLimit`, `summaryBlockPosition: "hidden"` where metrics are
   banned, `pageFormat`, …) and `titleOverrides` (the funder's own headings, in
   English when the funder asks for an English CV). Where SigmaCV has no section
   for one of the funder's headings, leave it out and name it in the description
   rather than borrowing an unrelated section.
4. Write the `description` with the call it was read against (e.g. "AAPG 2027"),
   and the nine translations in `src/lib/i18n/cvModelDescriptions.ts`. Funder
   names, form names and portals stay untranslated.
5. Record each document in `cvModelSources.ts`:
   - `document`, the funder's own name for it, and `url`;
   - `listedOn`, the funder's page that links to it, when there is one;
   - `lastVerified`, the day you read it;
   - `recheckBy`, when the funder's next rules are expected (its next call).
     Without it the reading is due twelve months later.
6. Add or update the model's assertions in `tests/cv-models.test.ts`: each one
   is a rule the funder states.

The editor prints "Checked against _documents_ on _date_" under a model with a
record, one sentence for each day documents were read, and from a document's
`recheckBy` on adds that the funder may have changed its rules since. A model
without a record prints nothing: it has not been read against a funder
document, and the line never claims otherwise.

## The monthly check

`.github/workflows/cv-model-sources.yml` runs on the 1st of each month (and by
hand from the Actions tab); `npm run models:sources` runs the same check
locally. The job summary lists every finding, and each problem is cleared by
a different field:

- **`due`** (fails): `recheckBy` has come, so the funder's next rules are
  expected. Read the funder's new documents and update the model. Then set
  `url` (and `listedOn`) to the new documents, `lastVerified` to today and
  `recheckBy` to the call after.
- **`unreachable`** (fails): the document or its listing page answers that it
  is gone (a 4xx such as 404). A redirect is not judged: a file moved to
  `www.` or a CDN redirects too, and the due date catches a withdrawn one. Find
  where the funder moved it: a withdrawn document usually means a new edition,
  so read that one, then update `url` and `lastVerified`. When only the listing
  page moved and still links the same document, update `listedOn` alone:
  `lastVerified` is the day the document was read, and it was not read again.
- **`unlisted`** (fails): the listing page answers but no longer links to the
  document, so a revised version or a new edition has probably replaced it
  there. Read the version the page now links to, update the model if it
  changed, then `url` and `lastVerified`.
- **`unreadable`** (reported only): no usable answer this time. The site
  refused a robot (401, 403, 429), failed (5xx) or did not answer. Re-run the
  workflow first. If one address refuses robots month after month, open it by
  hand; for a listing page, drop `listedOn` and rely on the due date.

`listedOn` catches a document replaced on the page that lists it. For the ANR
that page is the year's call page, so it catches a revised guide (v1.0 to
v2.0) within the year, once the page stops linking the old version. The next year's call gets a page of its own, and the
due date is what catches it.

## The French funders, read on 2026-10-16

- **`anr`** — The CV is the "CV appels à projets" form on
  appelsprojetsrecherche.fr: "Il n'est pas possible de déposer un modèle
  libre" (CV completion guide). The impact factor and h-index are "proscrit",
  funding goes under "Distinctions", and the CV is to be filled "de manière
  exhaustive", preferably in English (Guide de l'AAPG 2027). "L'apport des
  cinq publications principales" is advice from the evaluators' survey quoted
  in the guide, not a rule, so the model cuts no publication.
- **`frm`** — The "Principal Investigator (PI) & Co-PI" CV is a form in the
  Synto portal, in English, which says "Journal Impact factor, H index and
  other metrics must not be included" (Équipes FRM 2027 notice). The thematic
  calls ask each applicant for "la liste des 10 publications et brevets
  majeurs de ces 10 dernières années" (Environnement et Santé 2026 notice);
  the Équipes call asks for the team's ten major publications instead.
- **`fondation-arc`** — A PDF CV with no prescribed structure, an optional
  short CV (5,000 or 3,000 characters), and up to ten peer-reviewed
  publications entered by PMID, from the last five years for projects. No
  position on metrics. The 2027 post-doctoral notice, read on 2027-01-02, asks
  for the same CV; it only stops accepting submitted articles in the list.
- **`atip-avenir`** — A CV template in English with the headings Cursus,
  Professional experience, Grant, Teaching and supervision experience (sub-items
  "University teaching responsibilities" and "Supervision"), Awards and
  scientific prizes, Learned societies, all but Cursus with a character limit. The five
  main publications go in the online form. The guide's Vancouver style is for
  the scientific file, not the CV.

Not verified, and why:

- **FRM's form fields.** The Synto CV form is behind a login; the notices show
  its metrics rule but not its fields. `support@frm.org` could send the list.
- **INCa (PLBIO and similar calls).** The form asks for a short coordinator CV
  (two pages, publications excluded), five main publications of the last five
  years and up to ten or fifteen articles, depending on the call. Its headings
  are free, so no model was added; it is the next candidate.
- **No model, no structure.** DGOS hospital programmes (PHRC-N, PRME, PREPS,
  via INNOVARC), ANRS MIE, the Ligue contre le cancer and the Fondation de
  France ask for "a CV" without a structure.
- **IUF.** Its application template is only inside its candidate portal.
- **Every other model** in the catalog has not yet been read against a funder
  document, and carries no record.
