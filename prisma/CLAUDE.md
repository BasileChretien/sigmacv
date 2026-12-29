# prisma

Database schema + migrations (PostgreSQL). The Prisma **client** is generated into `src/generated/prisma/` (never edited by hand).

## Data model (`schema.prisma`)

- Auth.js standard models: `User`, `Account`, `Session`, `VerificationToken`. `User` adds `orcid` (`@unique`) and the research-consent fields (`researchConsent` default `false`, `researchConsentAt`, `researchConsentVersion`).
- **`Cv`** — one row per user; `document Json` holds the entire `CanonicalCv` (the single source of truth). Migrations of that JSON shape are handled in code via `schemaVersion`, not SQL.
- **`ResearchEvent`** — append-only research log. **Nothing is written here unless `User.researchConsent` is true**, and it cascade-deletes with the user (GDPR/APPI).
- **`ResearchConsentRecord`** — the electronic consent record of study 2026-0310: one row per grant or withdrawal (action, time, consent version, language of the text shown, checkboxes ① and ②), written in the same transaction as the `User` consent fields, never edited, kept through a withdrawal, cascade-deleted with the user. No name, email or ORCID iD in it.
- `LateDataciteAnswer` — DataCite's answer to an owner's sync when it came after the sync had stopped waiting: one row per account at most, used by the next sync and deleted once that is stored, or after 7 days by the resync cron; cascade-deleted with the user, in the account export.
- `RateLimitWindow` — backs the Postgres rate limiter.

## Workflow

The dev DB (Neon) is **push-managed**: `npm run db:push` (or the automatic `predev` → `scripts/ensure-db.mjs`, which fingerprints the schema and pushes only on change). Use `dotenv -e .env` (the npm scripts do) — a bare `npx prisma …` falls back to a placeholder URL and fails `P1001`. `npm run db:migrate` is the migration-history path for a fresh DB / Docker. Migration files under `migrations/` are kept consistent with `schema.prisma` by tests — regenerate them when you change the schema.

- An unsynced dev DB surfaces as an opaque Auth.js _"server configuration"_ error on the first authenticated request: run `npm run db:push` before suspecting the auth code (`db:sync` skips the push while the schema's fingerprint matches `.prisma-pushed`, so it cannot repair a database that drifted on its own).
- `src/generated/prisma/` is gitignored and `postinstall` runs `prisma generate`, so a fresh clone or a newly added worktree must `npm install` before `npm run typecheck` can resolve the `@/generated/prisma/*` imports.
