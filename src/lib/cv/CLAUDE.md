# cv

CV lifecycle operations over the persisted `Cv.document`.

- **`buildFromOrcid.ts`** — (re)build a `CanonicalCv` from the open sources while **preserving the owner's curation** (display choices, "not mine" decisions, ordering, manual entries). New works are merged in; user corrections are never clobbered. Shared with the anonymous preview, so owner-only passes never go here.
- **`sync.ts`** — the owner's CV: load, sync (the build plus the owner-only passes and the write) and save. It re-exports the public functions of `buildFromOrcid.ts`, `publishState.ts` (publish opt-ins), `publicRecords.ts` (public page, OAI-PMH, sitemap reads), `cvSize.ts` and `cvErrors.ts`: import them from `@/lib/cv/sync`. `cvColumns.ts` holds the columns every write derives.
- **`resync.ts`** — the scheduled public re-sync (driven by `app/api/internal/resync` cron) so a published "living" page stays current. Ordering of new vs. existing items is deterministic.
- **`publicJsonLd.ts`** — emits schema.org JSON-LD for the public CV page (SEO / structured data).

These compose `canonical/build` + `canonical/curate`; keep merge logic here, not in route handlers.
