# cv

CV lifecycle operations over the persisted `Cv.document`.

- **`buildFromOrcid.ts`** — (re)build a `CanonicalCv` from the open sources while **preserving the owner's curation** (display choices, "not mine" decisions, ordering, manual entries). New works are merged in; user corrections are never clobbered. Shared with the anonymous preview, so owner-only passes never go here.
- **`sync.ts`** — the owner's CV: load, sync (the build plus the owner-only passes and the write) and save. It re-exports the public functions of `buildFromOrcid.ts`, `publishState.ts` (publish opt-ins), `publicRecords.ts` (public page, OAI-PMH, sitemap reads), `cvSize.ts` and `cvErrors.ts`: import them from `@/lib/cv/sync`. `cvColumns.ts` holds the columns every write derives. A sync writes only over the row it last read, after merging in what the owner changed since it started (`canonical/mergeEdits.ts`): never write a synced document any other way.
- **`keepOnFailure.ts`** — a client fails soft to `[]`, which the build reads as "no longer there". A client whose items are matched by ORCID iD must therefore call `onFailure`, and this step keeps its previous items. A new such source needs its item id prefix added here.
- **`resync.ts`** — the scheduled public re-sync (driven by `app/api/internal/resync` cron) so a published "living" page stays current. It also checks, weekly, the CVs of owners who opted in to the email updates and whom an email can reach, published or not, and keeps the ids it found in `User.digestPendingIds` (`lib/email/pendingDigest.ts`) for `lib/email/digest.ts`; opening the editor empties them. The first check after an opt-in only records what is there and announces nothing. Ordering of new vs. existing items is deterministic.
- **`publicJsonLd.ts`** — emits schema.org JSON-LD for the public CV page (SEO / structured data).

These compose `canonical/build` + `canonical/curate`; keep merge logic here, not in route handlers.
