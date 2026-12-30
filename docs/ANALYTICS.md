# Analytics (cookieless, first-party, self-hosted)

How SigmaCV measures usage **without** breaking its own privacy promise. Two
self-hosted tools, both in `docker-compose.yml` behind an `analytics` profile:

| Tool          | Answers                                                                                         | Data source                                  | Reached at              |
| ------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------- | ----------------------- |
| **Plausible** | live visitors, daily traffic, referrers, countries, devices, top pages                          | a cookieless tag on the site                 | `plausible.sigmacv.org` |
| **Metabase**  | signups/day, provider mix, publish rate, sync health, **aggregate** affiliation distribution, … | a **read-only** role on the SigmaCV Postgres | `admin.sigmacv.org`     |

**Scope is aggregate-only.** Never build per-identified-person profiles here;
anything tied to the research questions (mine/not-mine corrections) stays inside
the consent + IRB-gated `ResearchEvent` pipeline (`src/lib/research/`), not this.

**Privacy posture.** Everything is cookieless and first-party — no third parties,
no cross-site tracking. This keeps the privacy notice's "no cookie banner needed"
claim accurate (see `src/lib/i18n/privacy.ts`). Plausible's script sets no cookies
and stores no persistent identifier.

---

## What runs where

All five analytics containers are **internal-only** (`expose`, never `ports`) and
gated behind the Compose `analytics` profile, so a plain `docker compose up -d`
does **not** start them and behaves exactly as before.

- `plausible` (app) + `plausible_db` (its config Postgres) + `plausible_events_db`
  (ClickHouse event store, tuned for <16 GB RAM — fine on the 8 GB VPS).
- `metabase` (BI) + `metabase_db` (its own config Postgres — holds dashboards,
  NOT analytics data).

Caddy fronts two extra site blocks: `plausible.sigmacv.org` (public — the tracking
script + event endpoint must be reachable; the dashboard is guarded by Plausible's
own login) and `admin.sigmacv.org` (Metabase, guarded by Metabase's own login).

---

## One-time setup

### 1. DNS

Add two A-records pointing at the VPS (same IP as `sigmacv.org`):

```
plausible.sigmacv.org   A   <vps-ip>
admin.sigmacv.org       A   <vps-ip>
```

### 2. Read-only DB role (for Metabase)

Metabase reads the SigmaCV DB through a role that physically cannot write. Run
once, inside the running Postgres container, with a strong password
(`openssl rand -base64 24`):

```bash
docker compose exec postgres psql -U sigmacv -d sigmacv
```

```sql
CREATE ROLE metabase_ro LOGIN PASSWORD 'CHANGE_ME';
GRANT CONNECT ON DATABASE sigmacv TO metabase_ro;
GRANT USAGE ON SCHEMA public TO metabase_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO metabase_ro;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO metabase_ro;
-- Research records stay out of the analytics console (study 2026-0310). Run this
-- again after any new GRANT ... ON ALL TABLES.
REVOKE SELECT ON "ResearchEvent", "ResearchConsentRecord" FROM metabase_ro;
```

Verify it's read-only:

```sql
SET ROLE metabase_ro;
SELECT count(*) FROM "User";          -- works
INSERT INTO "User"(id) VALUES ('x');  -- ERROR: permission denied  ✅
RESET ROLE;
```

> Run the `ALTER DEFAULT PRIVILEGES` line as the table owner (`sigmacv`) so
> future tables (e.g. a later `UsageEvent`) are auto-granted SELECT.

### 3. Secrets + env

Fill the **Analytics** block in `.env` (template: `.env.production.example`).
Generate the secrets, piping each through `| tr -d '\n'` so it stays on one line:

- `PLAUSIBLE_SECRET_KEY_BASE` = `openssl rand -base64 48` (≥ 64 chars)
- `PLAUSIBLE_TOTP_VAULT_KEY` = `openssl rand -base64 32` — **REQUIRED**: Plausible
  v3 refuses to boot if it's blank, and it must be Base64-encoded 32 bytes (**not**
  hex), or you'll get `TOTP_VAULT_KEY must be Base64 encoded 32 bytes`.
- `METABASE_DB_PASSWORD` / `PLAUSIBLE_DB_PASSWORD` = `openssl rand -hex 24` —
  **hex, not base64**: `PLAUSIBLE_DB_PASSWORD` is embedded in a `postgres://`
  URL, where base64's `+`/`/`/`=` break authentication (Plausible crash-loops
  with `invalid_password`).

Set `NEXT_PUBLIC_PLAUSIBLE_DOMAIN=sigmacv.org` and
`NEXT_PUBLIC_PLAUSIBLE_SRC=https://plausible.sigmacv.org/js/script.js`.

> Only set the two `NEXT_PUBLIC_PLAUSIBLE_*` vars when you actually run the
> analytics profile — otherwise the site ships a tracking tag pointing at a host
> that isn't running.

### 4. Deploy with the analytics profile

```bash
git pull
docker compose --profile analytics up -d --build
```

The `--build` rebuilds the app so the (build-time-inlined) `NEXT_PUBLIC_PLAUSIBLE_*`
tag is baked in. Omit `--profile analytics` on future deploys to leave analytics
untouched; include it whenever you want the analytics containers reconciled.

### 5. First-run app setup

- **Plausible** → visit `https://plausible.sigmacv.org`, register your admin
  account, then add a site with domain **`sigmacv.org`**. Now set
  `PLAUSIBLE_DISABLE_REGISTRATION=true` in `.env` and
  `docker compose --profile analytics up -d` again so no stranger can sign up.
- **Metabase** → visit `https://admin.sigmacv.org`, create the admin user, then
  **Add a database** → PostgreSQL:
  - Host `postgres`, Port `5432`, Database `sigmacv`
  - User `metabase_ro`, Password = the role password from step 2.

---

## Starter Metabase questions (SQL, read-only)

```sql
-- Signups per day
SELECT date_trunc('day', "createdAt") AS day, count(*)
FROM "User" GROUP BY 1 ORDER BY 1;

-- Sign-in provider mix
SELECT provider, count(DISTINCT "userId")
FROM "Account" GROUP BY 1 ORDER BY 2 DESC;

-- Publish + indexable rates  → render as a TABLE, not a Number: this returns
-- three columns, and a scalar card silently shows only `published`, hiding the rest.
SELECT count(*) FILTER (WHERE published) AS published,
       count(*) FILTER (WHERE "publicIndexable") AS indexable,
       count(*) AS total
FROM "Cv";

-- Sync freshness (CVs synced in last 7 days)
SELECT count(*) FILTER (WHERE "lastSyncedAt" > now() - interval '7 days') AS fresh,
       count(*) AS total
FROM "Cv";

-- Total curated items across all CVs (document.sections[].items[])
SELECT count(*) AS items
FROM "Cv",
     LATERAL jsonb_array_elements(document -> 'sections') AS s,
     LATERAL jsonb_array_elements(s -> 'items') AS i;

-- AGGREGATE institution distribution across all CV items.
-- Affiliations are NOT a flat owner field: they live on item meta.rorId +
-- meta.institution (ROR-enriched) in the positions/employment sections.
-- Group by the ROR id (stable key — collapses name variants) but DISPLAY the
-- canonical institution name, falling back to the raw id when no name was
-- stored. Aggregate only — never expose per-person rows on a dashboard.
SELECT coalesce(max(i -> 'meta' ->> 'institution'), i -> 'meta' ->> 'rorId') AS institution,
       count(*) AS items
FROM "Cv",
     LATERAL jsonb_array_elements(document -> 'sections') AS s,
     LATERAL jsonb_array_elements(s -> 'items') AS i
WHERE i -> 'meta' ->> 'rorId' IS NOT NULL
GROUP BY i -> 'meta' ->> 'rorId'
ORDER BY 2 DESC LIMIT 25;

-- Works by source  → Row. Which external client actually contributed each item.
-- NOTE: `source` is an item TOP-LEVEL field (i->>'source'), NOT under meta.
SELECT i ->> 'source' AS source, count(*) AS items
FROM "Cv",
     LATERAL jsonb_array_elements(document -> 'sections') AS s,
     LATERAL jsonb_array_elements(s -> 'items') AS i
WHERE i ->> 'source' IS NOT NULL
GROUP BY 1 ORDER BY 2 DESC;

-- Review candidates by flag  → Row. Curation / disambiguation load: name-matched
-- (registry/funder, no ORCID), orcid-doi (ORCID work OpenAlex missed), duplicate.
-- This is the aggregate counterpart to the consent-gated paper-#2 corrections.
SELECT i -> 'meta' ->> 'reviewFlag' AS flag, count(*) AS items
FROM "Cv",
     LATERAL jsonb_array_elements(document -> 'sections') AS s,
     LATERAL jsonb_array_elements(s -> 'items') AS i
WHERE i -> 'meta' ->> 'reviewFlag' IS NOT NULL
GROUP BY 1 ORDER BY 2 DESC;

-- Work-type mix  → Row. Distribution of OpenAlex/Crossref work types.
SELECT i -> 'meta' ->> 'type' AS work_type, count(*) AS items
FROM "Cv",
     LATERAL jsonb_array_elements(document -> 'sections') AS s,
     LATERAL jsonb_array_elements(s -> 'items') AS i
WHERE i -> 'meta' ->> 'type' IS NOT NULL
GROUP BY 1 ORDER BY 2 DESC LIMIT 15;

-- CV locale mix  → Row. Which UI locale each CV is composed in (i18n/SEO signal).
SELECT coalesce(document -> 'display' ->> 'locale', '(none)') AS locale, count(*) AS cvs
FROM "Cv" GROUP BY 1 ORDER BY 2 DESC;

-- Open-access share (%)  → Number. Share of items with a known OA status that are
-- open (meta.oaIsOpen). The FAIR (D1) story in one figure.
SELECT round(100.0 * count(*) FILTER (WHERE i -> 'meta' ->> 'oaIsOpen' = 'true')
             / nullif(count(*) FILTER (WHERE i -> 'meta' ->> 'oaIsOpen' IS NOT NULL), 0), 1) AS oa_share_pct
FROM "Cv",
     LATERAL jsonb_array_elements(document -> 'sections') AS s,
     LATERAL jsonb_array_elements(s -> 'items') AS i;

-- CVs showing metrics (opt-in)  → Number. Metrics default OFF; this tracks adoption
-- of the responsible-metrics opt-in (display.showMetrics).
SELECT count(*) FILTER (WHERE (document -> 'display' ->> 'showMetrics')::boolean) AS cvs_with_metrics
FROM "Cv";

-- Sync funnel  → Funnel (funnel.dimension=step, funnel.metric=n). Activation
-- through the core journey; the last step (published) is the SEO/living-page goal.
SELECT step, n FROM (VALUES
  (1, 'Users',           (SELECT count(*) FROM "User")),
  (2, 'ORCID connected', (SELECT count(*) FROM "User" WHERE orcid IS NOT NULL)),
  (3, 'Has a CV',        (SELECT count(DISTINCT "userId") FROM "Cv")),
  (4, 'Synced',          (SELECT count(*) FROM "Cv" WHERE "lastSyncedAt" IS NOT NULL)),
  (5, 'Published',       (SELECT count(*) FROM "Cv" WHERE published))
) t(ord, step, n) ORDER BY ord;

-- Items per CV  → Table. Content richness per synced CV (median is more honest than
-- the mean — one power user with 200+ items skews the average up).
WITH per AS (
  SELECT c.id,
         count(*) AS items,
         count(*) FILTER (WHERE (i.value ->> 'included')::boolean) AS included
  FROM "Cv" c,
       LATERAL jsonb_array_elements(coalesce(c.document -> 'sections', '[]'::jsonb)) AS s,
       LATERAL jsonb_array_elements(coalesce(s -> 'items', '[]'::jsonb)) AS i
  GROUP BY c.id
)
SELECT (percentile_cont(0.5) WITHIN GROUP (ORDER BY items))::numeric(10,1) AS median_items,
       round(avg(items), 1) AS avg_items,
       min(items) AS min_items, max(items) AS max_items,
       round(avg(included), 1) AS avg_included
FROM per;
```

> Item paths follow `CanonicalCv` (`document.sections[].items[].meta`) — see
> `src/lib/canonical/schema.ts`. There is no flat `owner.affiliations`:
> `meta.institution` is the ROR canonical display name (`ror_display`) stored
> next to `meta.rorId` at enrichment time, so no live ROR lookup is needed.

---

## Curation & public-page questions

Cards for **what people pick** (public-page style) and **how they curate** (works
added vs. flagged "not mine"). All aggregate-only — the per-correction signal stays
on the consent + IRB-gated `ResearchEvent` path, never here.

Definitions used below:

- **Public style** = `display.publicStyle`; `"match"` (the default) means "render the
  public page with the document `template`", so it only _visibly_ matters once a CV is
  **published** (`/p/<slug>`).
- **"Works"** = items in the research-output sections
  (`publications, preprints, datasets, conference, clinical-trials, patents`) — not
  positions/education/prose. "Added" counts everything the sync surfaced, _including_
  hidden and not-mine items (the canonical doc keeps them; "not mine" hides, never deletes).
- **"Not mine"** = `item.notMine = true` (the disambiguation assertion). Medians are
  **per person over all CVs** — a mean is dishonest here (one power user with 200+ works
  skews it), and the typical person flags zero.

```sql
-- Public CV styles chosen  → Bar/Row. `published_cvs` is the honest column for
-- "what visitors actually see" (the style only renders on a published page).
SELECT coalesce(document -> 'display' ->> 'publicStyle', 'match') AS public_style,
       count(*)                          AS cvs,
       count(*) FILTER (WHERE published) AS published_cvs
FROM "Cv"
GROUP BY 1 ORDER BY cvs DESC;

-- Works added + "not mine", with medians per person  → Table. The headline card:
-- total works, median/avg works per person, total + median/avg "not mine" per person,
-- the not-mine share of works, and (since most people flag zero) the median among
-- those who flagged at least one.
WITH per_cv AS (
  SELECT c.id AS cv_id,
         count(i.value) FILTER (WHERE s.value ->> 'type' IN
           ('publications','preprints','datasets','conference','clinical-trials','patents')) AS works,
         count(i.value) FILTER (WHERE s.value ->> 'type' IN
           ('publications','preprints','datasets','conference','clinical-trials','patents')
           AND coalesce((i.value ->> 'notMine')::boolean, false))                            AS not_mine
  FROM "Cv" c
  LEFT JOIN LATERAL jsonb_array_elements(coalesce(c.document -> 'sections', '[]'::jsonb)) AS s ON true
  LEFT JOIN LATERAL jsonb_array_elements(coalesce(s.value   -> 'items',    '[]'::jsonb)) AS i ON true
  GROUP BY c.id
)
SELECT count(*)                                                               AS cvs,
       sum(works)                                                             AS total_works,
       (percentile_cont(0.5) WITHIN GROUP (ORDER BY works))::numeric(10,1)    AS median_works_per_person,
       round(avg(works), 1)                                                   AS avg_works_per_person,
       max(works)                                                             AS max_works,
       sum(not_mine)                                                          AS total_not_mine,
       (percentile_cont(0.5) WITHIN GROUP (ORDER BY not_mine))::numeric(10,1) AS median_not_mine_per_person,
       round(avg(not_mine), 2)                                                AS avg_not_mine_per_person,
       max(not_mine)                                                          AS max_not_mine,
       round(100.0 * sum(not_mine) / nullif(sum(works), 0), 2)               AS not_mine_pct_of_works,
       count(*) FILTER (WHERE not_mine > 0)                                   AS cvs_with_a_not_mine,
       (percentile_cont(0.5) WITHIN GROUP (ORDER BY not_mine)
          FILTER (WHERE not_mine > 0))::numeric(10,1)                         AS median_not_mine_among_flaggers
FROM per_cv;

-- "Not mine" reasons  → Row. Why works were flagged (same-name vs duplicate vs
-- wrong-field is a very different disambiguation error).
SELECT coalesce(i.value ->> 'notMineReason', '(unspecified)') AS reason, count(*) AS works
FROM "Cv" c,
     LATERAL jsonb_array_elements(coalesce(c.document -> 'sections', '[]'::jsonb)) AS s,
     LATERAL jsonb_array_elements(coalesce(s.value   -> 'items',    '[]'::jsonb)) AS i
WHERE coalesce((i.value ->> 'notMine')::boolean, false)
GROUP BY 1 ORDER BY 2 DESC;

-- Works by match basis  → Row. How each work was matched to the owner
-- (orcid / openalex-id / both / claimed) — disambiguation-quality signal.
SELECT coalesce(i.value -> 'meta' ->> 'matchBasis', '(none)') AS match_basis, count(*) AS works
FROM "Cv" c,
     LATERAL jsonb_array_elements(coalesce(c.document -> 'sections', '[]'::jsonb)) AS s,
     LATERAL jsonb_array_elements(coalesce(s.value   -> 'items',    '[]'::jsonb)) AS i
WHERE s.value ->> 'type' IN ('publications','preprints','datasets','conference','clinical-trials','patents')
GROUP BY 1 ORDER BY 2 DESC;

-- Manual vs auto-pulled works  → Row. How much users hand-add vs trust the sync.
SELECT CASE WHEN i.value ->> 'source' = 'manual' THEN 'manual (user-added)' ELSE 'auto (synced)' END AS origin,
       count(*) AS works
FROM "Cv" c,
     LATERAL jsonb_array_elements(coalesce(c.document -> 'sections', '[]'::jsonb)) AS s,
     LATERAL jsonb_array_elements(coalesce(s.value   -> 'items',    '[]'::jsonb)) AS i
WHERE s.value ->> 'type' IN ('publications','preprints','datasets','conference','clinical-trials','patents')
GROUP BY 1 ORDER BY 2 DESC;

-- Mascot opt-in  → Table. Adoption of the optional companion among capable styles
-- (display.showMascot is ignored on credible styles + `match`, so divide by capable CVs).
SELECT count(*) FILTER (WHERE (document -> 'display' ->> 'showMascot')::boolean) AS cvs_with_mascot,
       count(*) FILTER (WHERE document -> 'display' ->> 'publicStyle' IN
         ('prism','pop','neon','synthwave','terminal','riso','aura','mesh',
          'marquee','clockwork','arcade','meadow','cyberpunk'))                  AS mascot_capable_cvs
FROM "Cv";

-- Section adoption  → Row. Which sections people actually keep, and item volume.
SELECT s.value ->> 'type'    AS section_type,
       count(DISTINCT c.id)  AS cvs,
       count(i.value)        AS items
FROM "Cv" c
CROSS JOIN LATERAL jsonb_array_elements(coalesce(c.document -> 'sections', '[]'::jsonb)) AS s
LEFT  JOIN LATERAL jsonb_array_elements(coalesce(s.value   -> 'items',    '[]'::jsonb)) AS i ON true
GROUP BY 1 ORDER BY cvs DESC;
```

> Field paths track `CanonicalCv` (`src/lib/canonical/schema.ts`): `publicStyle` /
> `showMascot` live under `document.display`; `notMine` / `notMineReason` / `source` are
> item top-level fields; `matchBasis` is under `item.meta`. `count(i.value)` (not
> `count(*)`) is deliberate — the `LEFT JOIN LATERAL` keeps a row for empty/section-less
> CVs so per-person medians include people with zero works, and `count` ignores those NULLs.

---

## Optional hardening

Add a second factor at the edge for the Metabase block: uncomment `basic_auth`
in `Caddyfile`, set `ADMIN_USER` + `ADMIN_PASSWORD_HASH` (generate the hash with
`docker run --rm caddy:2-alpine caddy hash-password`), redeploy.

## Preview paths are never stored

Plausible records the pathname of every pageview. The no-login preview lives at
`/preview/<ORCID>`, so without care the analytics store would become a
persistent list of every non-user anyone looked up — contradicting the privacy
notice's "our analytics do not record which iD was looked up". Two things keep
that sentence true:

1. **The init stub scrubs the path before the event leaves the browser.**
   `src/lib/analytics/plausibleInit.ts` passes a `transformRequest` to
   `plausible.init()` that rewrites `/preview/<anything>` to `/preview/_` in both
   the URL (`u`) and referrer (`r`) fields of the payload; a test executes the
   stub in a sandbox and asserts the rewrite. Top Pages therefore shows one row,
   `/preview/_`, for all previews. Verify after deploy: open a preview, then
   check that no `/preview/0000-…` row appears in Plausible's realtime view.
   The same function replaces an ORCID iD anywhere else in the URL or the
   referrer with `_`. That is for the addresses the first rule does not know:
   a 404 is counted like any other page, and a mistyped address can hold an iD
   (`/Preview/0000-…`, `/cv/0000-…`, `/0000-…`). Such a visit is stored as
   `/Preview/_`, `/cv/_`, `/_`. The rule goes by shape: four groups of four
   digits (the last may be an X) joined by a hyphen, by nothing, or by a
   percent-encoded hyphen, dash, minus sign or space. What is cut is the whole
   run of digits and such separators the iD stands in (with an `x` that ends
   it, the check character when it is an iD's), not its sixteen digits
   alone: `/x/9<iD>1`, `/x/2024-<iD>` and `/x/<iD>-1111-2222-3333` are all
   stored as `/x/_`. Cutting sixteen digits out of a longer run left the rest
   readable, and which sixteen depended on what was joined to the iD. A
   percent-escape just in front of an iD is kept (`/x%20<iD>` is stored as
   `/x%20_`) unless the iD could start inside it, in which case the iD wins. It
   has no checksum, so sixteen digits in a row and `2024-2025-2026-2027` are
   cut as well, and it is not a guarantee: an iD spelled some other way passes. Rows stored before this rule shipped
   (2026-10) are not touched by the purge below, which only knows `/preview/`;
   a read-only count on production on 2026-10-07 found none.

   Two of the stub's rules are not tied to the address they are named after, and
   reach into a parameter's value. The `/preview/` rule takes the first
   `/preview/` it finds, there too, with everything up to the next `/`, `?` or
   `#`, the parameters behind it included, so
   `/about?next=/preview/abc&utm_source=nl` is sent as `/about?next=/preview/_`;
   a second `/preview/` in the same address is left as it is.
   The `/search` rule, which drops the query string of the name lookup
   (`/search?q=…`), cuts from the `?` of the first `/search?` it finds, wherever
   that stands in the address, a parameter's value included, to the next `#`,
   so `/about?next=/search?&utm_source=nl&utm_campaign=x` is sent as
   `/about?next=/search`. The cost: campaign parameters behind such a value are
   lost, and the visit is counted without its campaign. The `/search` rule is
   kept as it is because the same reach takes the name out of a lookup address
   that another address carries unencoded, such as
   `?callbackUrl=/search?q=<name>`.

2. **Rows that reached ClickHouse anyway are deleted by `scripts/deploy.sh` on
   every deploy** (rows from before the scrub shipped, or from a client running
   an old stub). The two mutations are idempotent, so running them each deploy
   costs nothing once the store is clean; the script warns and continues if the
   `analytics` profile is not running. To run them by hand (Plausible CE ≥ 2
   stores events in `events_v2` and sessions in `sessions_v2`; confirm the table
   names with `SHOW TABLES FROM plausible_events_db` first):

   ```bash
   docker compose --profile analytics exec plausible_events_db clickhouse-client \
     --query "ALTER TABLE plausible_events_db.events_v2 DELETE WHERE pathname LIKE '/preview/%' AND pathname != '/preview/_'"
   docker compose --profile analytics exec plausible_events_db clickhouse-client \
     --query "ALTER TABLE plausible_events_db.sessions_v2 DELETE WHERE (entry_page LIKE '/preview/%' AND entry_page != '/preview/_') OR (exit_page LIKE '/preview/%' AND exit_page != '/preview/_')"
   ```

   Mutations run asynchronously; `SELECT count() FROM plausible_events_db.events_v2
WHERE pathname LIKE '/preview/0%'` should reach 0 within a minute. The nightly
   ClickHouse backup taken after that point no longer contains the paths; earlier
   backups age out on the 14-day rolling schedule.

## Feature-usage custom events

Cookieless Plausible custom events fire from the editor, the homepage and
landing pages, the no-login preview and the sign-in error page via the
`trackEvent()` helper (`src/lib/analytics/track.ts`). They carry only neutral
product signals — never personal data, CV content, a typed name or iD, or a
mine/not-mine correction (those stay on the consent + IRB-gated `ResearchEvent`
path):

| Event                  | Props                                                                                        | Fired when                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `See it first`         | `input` (orcid / name)                                                                       | the homepage / orcid-to-cv box sends a visitor onward — the kind only, never the value |
| `Sign in`              | `method` (orcid / google / email)                                                            | a sign-in button is pressed                                                            |
| `Sign-in error`        | `code` (Configuration / AccessDenied / Verification / OAuthSignin / OAuthCallback / Default) | the sign-in error page renders — our mapped bucket, never Auth.js's raw `?error`       |
| `Preview`              | `outcome` (ready / empty / error / rate / busy)                                              | a no-login preview build settles                                                       |
| `Preview CTA`          | `action` (signin / copy-link / published-page)                                               | a call to action on the preview is used                                                |
| `Export`               | `format` (pdf/docx/latex/markdown/html)                                                      | a CV is exported                                                                       |
| `Template`             | `template` (classic/modern/…)                                                                | a different template is selected                                                       |
| `PublicStyle`          | `style` (public-page style id)                                                               | a different public-page style is selected                                              |
| `Publish`              | `indexable` (bool)                                                                           | a public page is published                                                             |
| `Next step`            | `action` (check / design / export)                                                           | a step of the first-visit card is used                                                 |
| `Publish nudge`        | `action`                                                                                     | the post-export publish nudge is followed                                              |
| `Badge snippet copied` | `format`                                                                                     | a Living-CV badge snippet is copied                                                    |

They appear under **Goals / Custom events** in the Plausible dashboard once you
add them there (Site settings → Goals → Custom event). No extra deploy needed —
the `window.plausible()` queue stub is already in the root layout.

The pageview scrub in `src/lib/analytics/plausibleInit.ts` cuts `/preview/<iD>`
to `/preview/_`, replaces an iD anywhere else in the address with `_`, drops the
query string from `/search?q=…`, and removes the see-it-first box's `who`
parameter from the query of any page, before the request leaves the browser. So
neither a looked-up iD nor a name given to the lookup or to the box reaches the
collector. A 404 is sent with its path as typed: a name written as a path
(`/search/Jane%20Doe`) is stored with it. What the `/preview/` and `/search`
rules take from a parameter's value is set out under "Preview paths are never
stored", item 1.
