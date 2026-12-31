# SigmaCV VPS operations runbook

Post-launch operations checklist for the production server (Hetzner EU VPS,
Ubuntu 24.04, deployment = `docker-compose.yml` — self-hosted Postgres — per
the launch notes; **not** the Neon variant in `DEPLOY.md`). Everything here is
copy-paste-able over SSH. Commands assume the checkout lives at `~/sigmacv`
and compose runs as root; adjust paths if different.

Conventions: each step shows the command, then **Expect:** what a healthy
system prints. Anything else = investigate before moving on.

---

## 1. Environment-variable audit (no secrets printed)

Checks presence/format/length only — never echoes secret values.

```bash
cd ~/sigmacv
for v in POSTGRES_PASSWORD AUTH_SECRET AUTH_URL SITE_ADDRESS \
         WWW_ADDRESS ORCID_CLIENT_ID ORCID_CLIENT_SECRET ORCID_ENVIRONMENT \
         OPENALEX_MAILTO RESYNC_SECRET RATE_LIMIT_PERSIST; do
  val=$(grep -E "^${v}=" .env | head -1 | cut -d= -f2- | tr -d '"' )
  case "$v" in
    AUTH_URL|SITE_ADDRESS|WWW_ADDRESS|ORCID_ENVIRONMENT|OPENALEX_MAILTO|RATE_LIMIT_PERSIST|ORCID_CLIENT_ID)
      echo "$v = ${val:-<UNSET>}" ;;
    *)
      echo "$v length = ${#val}" ;;
  esac
done
```

**Expect:**

| Var                          | Expected                                                                                 |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD length`   | ≥ 32 (output of `openssl rand -base64 24`)                                               |
| `AUTH_SECRET length`         | ≥ 44 (output of `openssl rand -base64 33`); **must be ≥ 32** or `env.ts` refuses to boot |
| `AUTH_URL`                   | `https://sigmacv.org` — **https**, no trailing slash, host = ORCID redirect-URI host     |
| `SITE_ADDRESS`               | `sigmacv.org`                                                                            |
| `WWW_ADDRESS`                | `www.sigmacv.org` (redirects to `SITE_ADDRESS`; unset = no www)                          |
| `ORCID_CLIENT_ID`            | `APP-…` (a **production** ORCID app, not sandbox)                                        |
| `ORCID_CLIENT_SECRET length` | 36 (UUID)                                                                                |
| `ORCID_ENVIRONMENT`          | `production` ← compose defaults to `sandbox` if unset, so this MUST be explicit          |
| `OPENALEX_MAILTO`            | a real monitored mailbox (polite pool)                                                   |
| `RESYNC_SECRET length`       | ≥ 16, or 0 if living-CV resync is intentionally off (endpoint then 503s)                 |
| `RATE_LIMIT_PERSIST`         | `true` (or unset — compose defaults it to true)                                          |

Then confirm the _running container_ actually sees the same (catches a stale
`up` after editing `.env`):

```bash
docker compose exec app sh -c '
  echo "AUTH_URL=$AUTH_URL"; echo "ORCID_ENVIRONMENT=$ORCID_ENVIRONMENT";
  echo "RATE_LIMIT_PERSIST=$RATE_LIMIT_PERSIST";
  [ ${#AUTH_SECRET} -ge 32 ] && echo "AUTH_SECRET: OK (${#AUTH_SECRET} chars)" || echo "AUTH_SECRET: TOO SHORT";
  [ -n "$OPENALEX_MAILTO" ] && echo "OPENALEX_MAILTO: set" || echo "OPENALEX_MAILTO: MISSING"'
```

**Expect:** `AUTH_URL=https://sigmacv.org`, `ORCID_ENVIRONMENT=production`,
`RATE_LIMIT_PERSIST=true`, `AUTH_SECRET: OK`, `OPENALEX_MAILTO: set`.

**An event whose audience shares one IP** (a workshop room): the evening before, add the eight no-login limit lines (`PREVIEW_MAX_…`, `PREVIEW_RENDER_MAX_…`, `PREVIEW_THUMBNAILS_MAX_PER_IP`, `SEARCH_MAX_…`) from `.env.production.example` to `.env` with the event's values, run `docker compose up -d app` (it recreates only the app container: a few seconds of 502s), check them with `docker compose exec app sh -c 'env | grep -E "^(PREVIEW|SEARCH)_[A-Z_]*MAX[A-Z_]*=."'`, then, signed out, open one preview, edit one section in it, open its style picker and run one name search. Each variable is read on its own, so an error in one of those steps instead of a result means a refused value for that step only, named in `docker compose logs app`. The re-render and thumbnail values apply to visitors who are not signed in; a signed-in account keeps today's limit for those two. The next day, delete those lines from `.env` and run `docker compose up -d app` again: the grep then prints nothing and today's limits are back.

If you ever ran the analytics profile before 2026-06-11: `plausible_db` used to
default its password to `postgres` when `PLAUSIBLE_DB_PASSWORD` was unset. The
compose default is now empty (fails closed), but **an already-initialized volume
keeps its old password** — rotate it once (_done on sigmacv.org 2026-06-11_).
Use a **hex** password — it's embedded in Plausible's `postgres://` URL, where
base64's `+`/`/`/`=` break authentication (crash-loop on `invalid_password`):

```bash
PW=$(openssl rand -hex 24)
grep -q '^PLAUSIBLE_DB_PASSWORD=' .env \
  && sed -i "s|^PLAUSIBLE_DB_PASSWORD=.*|PLAUSIBLE_DB_PASSWORD=\"$PW\"|" .env \
  || printf 'PLAUSIBLE_DB_PASSWORD="%s"\n' "$PW" >> .env
docker compose exec -T plausible_db \
  psql -U postgres -c "ALTER USER postgres PASSWORD '$PW';" </dev/null
docker compose up -d plausible   # RECREATE (a plain restart keeps the old URL)
```

---

## 2. Backup test-restore (pg_dump → scratch DB)

A backup that has never been restored is a hope, not a backup.

> **Automated:** `scripts/verify-backup.sh` performs everything in this section
> unattended, for each of the three Postgres databases (the app, Metabase,
> Plausible) — newest dump, age, size (absolute and against the previous dump,
> which is what catches a pg_dump that errored halfway and still wrote a valid
> gzip), a real restore into a throwaway database, and a row-count comparison
> against live. It only ever reads the live databases, always drops the scratch
> copy, and exits non-zero if any of them fails; the others are still checked.
>
> Install it on the server:
>
> ```bash
> cd /root/sigmacv   # wherever the checkout lives
> ./scripts/verify-backup.sh            # run once by hand first
> crontab -e
> # 15 4 * * * cd /root/sigmacv && ./scripts/verify-backup.sh >> /var/log/sigmacv-backup-verify.log 2>&1
> ```
>
> Set `HEARTBEAT_URL` to a healthchecks.io (or UptimeRobot heartbeat) URL and it
> pings **only on success**, so both a failed check and a check that stopped
> running alert you — a verifier that quietly dies is the same risk as a backup
> that quietly dies. Tunables: `BACKUP_DIR`, `MAX_AGE_HOURS`, `MIN_SIZE_RATIO`,
> `SCRATCH_DB`, and `CHECKS`, the list of databases and of the tables that must
> come back.
>
> The manual steps below are for investigating by hand when it reports a failure.
> They are written for the app's database. For the other two, change the file name,
> the service, the user and the database: `metabase-*`, `metabase_db`, `metabase`,
> `metabase`; or `plausible-*`, `plausible_db`, `postgres`, `plausible_db`. In 2c,
> count the tables listed for that database in the script's `CHECKS` instead.
>
> The script can be run again after a failure: a database that already passed is
> reported as such, and the failed one is checked again.

```bash
# 2a. Locate the cron + the newest dump
crontab -l | grep -i backup
ls -lht /root/sigmacv-backups/sigmacv-*.age | head -3
```

**Expect:** the backup lines; newest file dated today/yesterday, size > 0 and in
the same ballpark as previous dumps (a sudden 10× shrink = broken dump).

The stored files are encrypted to a key this server does not have ("Restoring for
real", below). The one-time key of the newest dump is in RAM until a check has
passed, so after a FAILED check it is still there. Do not make a new dump first: that
deletes it, and with it the only way to look at the failed file on this server.

```bash
# 2b. Restore the newest dump into a scratch database INSIDE the postgres container
cd /root/sigmacv
ls /run/sigmacv-backup/sigmacv-*.key || ./scripts/pg-backup.sh   # no key left: make a new dump
LATEST=$(ls -1t /root/sigmacv-backups/sigmacv-*.sql.gz.age | head -1); echo "restoring $LATEST"
KEY=/run/sigmacv-backup/$(basename "$LATEST").key
docker compose exec -T postgres psql -U sigmacv -d postgres -c 'DROP DATABASE IF EXISTS restore_test;'
docker compose exec -T postgres psql -U sigmacv -d postgres -c 'CREATE DATABASE restore_test;'
age -d -i "$KEY" "$LATEST" | gunzip -c | docker compose exec -T postgres psql -q -U sigmacv -d restore_test
```

**Expect:** stream of `CREATE TABLE` / `COPY n` lines, **zero `ERROR:` lines**.

```bash
# 2c. Row counts: live vs restored must match (modulo writes since the dump)
for db in sigmacv restore_test; do
  echo "== $db =="
  docker compose exec -T postgres psql -U sigmacv -d "$db" -tc '
    SELECT '"'"'User'"'"', count(*) FROM "User"
    UNION ALL SELECT '"'"'Cv'"'"', count(*) FROM "Cv"
    UNION ALL SELECT '"'"'Account'"'"', count(*) FROM "Account"
    UNION ALL SELECT '"'"'Session'"'"', count(*) FROM "Session"
    UNION ALL SELECT '"'"'OepEditorialRole'"'"', count(*) FROM "OepEditorialRole";'
done
```

**Expect:** the two blocks match (Session may drift slightly).

```bash
# 2d. Clean up
docker compose exec -T postgres psql -U sigmacv -d postgres -c 'DROP DATABASE restore_test;'
rm -f "$KEY"      # once you are done with it: nothing here opens that file any more
```

### Backups are encrypted, and this server cannot open them

Every dump is stored as `<name>.gz.age`, encrypted with
[age](https://age-encryption.org) to the maintainer's public key
(`scripts/backup-recipient.txt`). The private key is in the maintainer's password
manager. **It never goes on the server.** If it is lost, every backup is lost with
it, here and on the PC.

How a file the server cannot open still gets a restore test: each file is also locked
to a one-time key made for it, held in RAM (`/run/sigmacv-backup`). The nightly check
uses that key to restore the stored file, then deletes it. A restart between the dump
and the check loses the key, and the check then says so: run the dump again. The plain
dump is only ever written in RAM too. Details: `scripts/lib/backup-crypt.sh`.

**Setup on a new server, before the first backup:** `apt-get install -y age`. Without
it no backup is made at all, and the log says why. On your own copy of SigmaCV, put your
own public key in `scripts/backup-recipient.txt` too.

**Kept for 11 days**, then deleted by the next good backup of the same database. The
privacy notice promises that a deleted account is out of the backups within 14 days;
the PC's copy is pruned some hours after the server's.

**Restoring for real** (the database is gone, or an upgrade must be undone). On the PC,
with the private key saved to `key.txt` for the occasion. Use `-o`: Windows PowerShell's
`>` damages binary files.

```powershell
age -d -i key.txt -o restore.sql.gz sigmacv-<TS>.sql.gz.age
(Get-FileHash restore.sql.gz -Algorithm SHA256).Hash.ToLower()
Get-Content sigmacv-<TS>.sql.gz.sha256      # must match the line above
scp restore.sql.gz root@sigmacv.org:/run/
Remove-Item restore.sql.gz, key.txt
```

The `.age` file is in `%USERPROFILE%\SigmaCV-Backups`; a newer one may still be on the
server (`scp` it here first). Then on the server, with the database created and empty:

```bash
cd /root/sigmacv
gunzip -c /run/restore.sql.gz | docker compose exec -T postgres psql -q -U sigmacv -d sigmacv
rm /run/restore.sql.gz
```

For Metabase the last command is `… exec -T metabase_db psql -q -U metabase -d metabase`,
for Plausible `… exec -T plausible_db psql -q -U postgres -d plausible_db`.

### The dump itself (`scripts/pg-backup.sh`)

Runs nightly on the VPS. It lived only at `/root/sigmacv-backup.sh` — unversioned,
unreviewed, and destroyed by the very failure it protects against — so it is now in
the repo. Cron:

```
30 3 * * * /root/sigmacv/scripts/pg-backup.sh >> /var/log/sigmacv-backup.log 2>&1
```

It verifies the gzip stream, a minimum size and the encryption **before** rotating, so a truncated
dump can never age out a good one. Credentials come from the container's environment,
never a command line.

**It dumps three databases, not one** (since 2026-09-02): the app's `postgres`, plus
`metabase_db` and `plausible_db`, written as `sigmacv-*`, `metabase-*` and
`plausible-*` in `/root/sigmacv-backups`. Each is validated and rotated
independently, so a failure in one can neither stop the others nor age away their
good dumps; any failure still exits non-zero. Before this, only the app database was
backed up — Metabase's dashboards and questions, which nothing recreates, had no copy
at all.

Two things worth knowing:

- `plausible_db` sets only `POSTGRES_PASSWORD`, so its user (`postgres`) and database
  name (`plausible_db`, **not** `postgres`) are named explicitly in the script rather
  than read from the container. Get that wrong and `pg_dump` writes nothing while gzip
  still produces a valid ~20-byte file — only the size floor catches it.
- **Plausible's analytics events are NOT covered.** They live in ClickHouse
  (`plausible_events_db`), which needs its own mechanism; `plausible_db` holds only
  sites, users and settings. Treat the traffic history as expendable until a ClickHouse
  backup exists.

All three get the full restore check in §2 above (`scripts/verify-backup.sh`), each in
its own container, against the tables nothing else can recreate: `User`/`Cv` for the app;
questions, dashboards, collections and users for Metabase; sites, users and goals for
Plausible. If an upgrade of Metabase or Plausible renames one of those tables, the check
reports it as missing: correct the name in the script's `CHECKS`.

### 2b. ClickHouse — Plausible's analytics events (`scripts/clickhouse-backup.sh`)

Postgres is not the whole picture: Plausible keeps its **events** in ClickHouse
(`plausible_events_db`), a different engine needing a different mechanism. Cron, ten
minutes after the Postgres dump so the two never contend:

```
40 3 * * * /root/sigmacv/scripts/clickhouse-backup.sh >> /var/log/sigmacv-backup.log 2>&1
45 4 * * * cd /root/sigmacv && ./scripts/clickhouse-verify-backup.sh >> /var/log/sigmacv-backup-verify.log 2>&1
```

It writes `clickhouse-YYYYMMDD-HHMMSS.tar.gz.age` beside the Postgres dumps, kept as long.
The artefact holds `schema.sql`, `manifest.tsv` (table, engine, row count at dump
time) and `data/<table>.native` per non-empty table. **Note the extension** — it is a
`.tar.gz.age`, not `.sql.gz.age`, which is why `pull-backups.ps1` matches `.gz.age`.

Three things about it are load-bearing and easy to get wrong:

- **Dependency order.** The graph runs both ways: a dictionary reads a table
  (`location_data` → `location_data_dict`), and tables read dictionaries —
  `events_v2` has `ALIAS`/`MATERIALIZED` columns calling `dictGet(…)`. Neither
  "tables first" nor "dictionaries first" restores, and ordering by dependency
  _count_ is not safe either (`imported_locations` and `location_data_dict` both have
  exactly one). The script topologically sorts ClickHouse's own graph
  (`system.tables.loading_dependencies_table`) so `schema.sql` applies top to bottom.
- **`Native` format**, not TSV/CSV: `events_v2` carries `Array` and `Map` columns
  that a text round-trip would not restore faithfully.
- **`--optimize_on_insert 0` when restoring.** It defaults to 1 and applies
  collapsing during the insert, so a `VersionedCollapsingMergeTree` like
  `sessions_v2` comes back with fewer physical rows than were dumped. Restore exactly
  what was dumped; normal merges will collapse it later just as the source would.

**Restoring for real** (the database is gone, not a verification):

```bash
cd /root/sigmacv
# clickhouse-<TS>.tar.gz: decrypted on the PC and copied to /run, as in §2.
mkdir /run/chrestore && tar -xzf /run/clickhouse-<TS>.tar.gz -C /run/chrestore
# schema.sql is fully qualified and already in dependency order — apply as-is.
docker compose exec -T plausible_events_db clickhouse-client --multiquery < /run/chrestore/schema.sql
for f in /run/chrestore/data/*.native; do
  t="$(basename "$f" .native)"
  docker compose exec -T plausible_events_db clickhouse-client --optimize_on_insert 0 \
    -q "INSERT INTO plausible_events_db.\`$t\` FORMAT Native" < "$f"
done
rm -r /run/chrestore /run/clickhouse-<TS>.tar.gz
```

Tables absent from `data/` were empty at dump time — a zero-row `Native` dump is a
zero-byte file that `INSERT` rejects with `NO_DATA_TO_INSERT`, so they are recorded
in the manifest at 0 rows and no file is written.

`scripts/clickhouse-verify-backup.sh` does all of the above nightly into a throwaway
database, compares every row count against the manifest, checks the manifest covers
as many tables as production has, and drops the scratch copy. The live database is
only ever read.

### 2c. Did last night actually run? (`scripts/check-nightly-backups.ps1`)

Four cron jobs write to two logs nobody reads. This checks them in one command from
the PC and **exits non-zero if anything is missing**, so "the backups are fine" is
observed rather than assumed:

```powershell
pwsh -File scripts\check-nightly-backups.ps1 -RemoteHost root@sigmacv.org
```

```text
=== SigmaCV nightly backup check - 2026-09-03 05:08 UTC, for 2026-09-03 ===
  ssh: C:\WINDOWS\System32\OpenSSH\ssh.exe
  DUMP   OK      sigmacv     sigmacv-20260903-033001.sql.gz.age
  DUMP   OK      metabase    metabase-20260903-033001.sql.gz.age
  DUMP   OK      plausible   plausible-20260903-033001.sql.gz.age
  DUMP   OK      clickhouse  clickhouse-20260903-034001.tar.gz.age
  VERIFY OK      sigmacv     2026-09-03
  VERIFY OK      metabase    2026-09-03
  VERIFY OK      plausible   2026-09-03
  VERIFY OK      clickhouse  2026-09-03
OK: all 4 dumps present for 2026-09-03, all restore checks passed.
```

Each stream is reported **separately** — one silently stopping must not hide behind
the other three. `-ForUtcDate 20260101` checks a past day; `-WaitUntilUtc 04:50` arms
it ahead of the cron window (dumps 03:30 / 03:40, verifiers 04:15 / 04:45 UTC), which
is the first moment all four have finished.

**It resolves `C:\Windows\System32\OpenSSH\ssh.exe` by absolute path rather than
trusting `PATH`, and prints which binary it used.** Git for Windows ships its own
`ssh` that reads a different key store and fails against this host with
`Permission denied (publickey)`. That bites hardest when the script is launched from
a bash-ish context — a scheduled watch, a git hook, WSL — which inherits a `PATH`
where Git's `ssh` wins. The first version of this check did exactly that: it sat
armed for two hours, then reported an SSH error instead of a backup result, having
verified nothing.

### Offsite copy: pulled to the maintainer's machine (`scripts/pull-backups.ps1`)

Dumps that only live on this VPS are lost with it. The offsite copy is **pulled** to
the maintainer's own Windows PC over SSH — the server cannot reach a machine behind a
home NAT, so the direction is a requirement, not a preference.

```powershell
# Windows, Task Scheduler, daily
pwsh -File C:\R_git\SigmaCV\scripts\pull-backups.ps1 -RemoteHost root@sigmacv.org
```

Every file is SHA-256 verified on both ends (a completed `scp` is not proof), pruning
never drops below `MinKeep` (the 3 newest per database, whatever their age: after a long
outage they may be the only backups left), and it **warns when the newest dump is older than 48h** —
that staleness check is what makes an intermittently-on PC a safe target rather than a
hopeful one, since it catches both "the PC was off" and "the server's dump cron died".

**Why the controller's own machine:** it introduces **no new sub-processor**. The
privacy notice already states that the controller is based in Japan and that Japan-EU
transfers rest on the 2019 mutual adequacy decision, so a copy held by the controller
is covered by wording that already exists. A third-party bucket would need declaring.

**Conditions this relies on:**

- **The dumps are encrypted, with `age`.** The server does it since 2026-12-30, and they
  are stored here as they come; the pull script encrypts any that is still plain. Each
  file is `<name>.gz.age`, encrypted to a **recipient public key** — so this PC holds the means
  to _write_ backups but not to _read_ them, and a stolen machine yields ciphertext.
  The private key belongs in a password manager; if it is lost, every copy here is lost
  with it. Setup and restore below.
- **It is the only offsite copy, by choice.** One device can be stolen, fail, or be
  ransomwared — and ransomware specifically targets mounted backup folders. The
  staleness warning is the compensating control; heed it.

> **Corrected 2026-09-02: this section used to say "BitLocker must stay ON", and the
> pull script's header said the same.** Nobody had ever checked. `manage-bde -status`
> reported **both volumes `Fully Decrypted`, `Protection Off`, no key protectors** — so
> ~150 users' accounts, emails and CVs had been sitting unencrypted on an endpoint while
> the documentation asserted otherwise. The fix is deliberately not to re-assert it: the
> dumps are now encrypted by the pull script itself, which does not depend on the state
> of the disk they land on. Whole-disk encryption is worth having as well, but it
> protects a different thing (a powered-off machine) and is no longer load-bearing here.
> A documented control nobody has verified is not a control.

**Whole-disk encryption on the PC — defence in depth, not the control.** BitLocker was
enabled on `C:` on 2026-09-03: **XTS-AES-256**, full-volume (deliberately _not_
`-UsedSpaceOnly`, so free space is encrypted too — which matters because deleted
plaintext dumps remain readable in unallocated space until something overwrites them),
protectors **TPM + Numerical Password**, recovery key held in the maintainer's password
manager. **Verified complete the same day** — `Conversion Status: Fully Encrypted`,
`Percentage Encrypted: 100.0%`, `Protection Status: Protection On`. Stated here only
because it was read off the machine, not inferred from having run the command.

Read the layering correctly, because conflating the two is what caused the problem
above: BitLocker with a TPM-only protector unlocks automatically at boot, so it protects
a **powered-off** machine. It does nothing for a machine taken while running or
unlocked, and nothing for the dumps once they leave this disk. The `age` encryption is
what protects the backups; BitLocker is a second, independent layer under it.

Two things that look like faults and are not:

- `Enable-BitLocker` on an OS volume with a TPM adds the **TPM protector itself**, so a
  follow-up `Add-BitLockerKeyProtector -MountPoint C: -TpmProtector` fails with
  `0x80310031` ("only one key protector of this type is allowed"). Harmless — check
  `manage-bde -status` and you will see both protectors already listed.
- `Protection Status: Protection Off` is **expected while conversion runs**. It flips to
  `Protection On` at 100%. Verify it then; do not read anything into it before. (It did,
  on 2026-09-03 — but re-check after any firmware update or mainboard service, which are
  the events that disturb the TPM and make Windows demand the recovery key at boot.)

```powershell
manage-bde -status C:     # elevated; Protection On + Conversion Status "Fully Encrypted"
```

**One-time setup on the PC:**

```powershell
winget install FiloSottile.age
age-keygen -o key.txt          # move the AGE-SECRET-KEY line into a password manager,
                               # then delete key.txt - it must not stay on this disk
[Environment]::SetEnvironmentVariable("SIGMACV_BACKUP_AGE_RECIPIENT", "age1...", "User")
pwsh -File scripts\pull-backups.ps1 -RemoteHost root@sigmacv.org -MigratePlaintext
```

`-MigratePlaintext` encrypts dumps pulled before this existed. It deletes a plaintext
file **only** where the server still holds the identical dump, encrypted or not, so a mistyped recipient
can never destroy the only copy; anything the server has already rotated away is
encrypted but kept, and named in the log for manual removal once you have confirmed you
can decrypt it.

Without a recipient the script **fails closed** and pulls nothing — a stopped pull is
visible in Task Scheduler and recoverable, whereas silently writing personal data in the
clear is neither. `-AllowPlaintext` exists as a deliberate escape hatch.

**Restoring one:**

```powershell
age -d -i <identity-file> -o sigmacv.sql.gz sigmacv-20260902-073352.sql.gz.age
# then confirm it decrypted to the right bytes:
(Get-FileHash sigmacv.sql.gz -Algorithm SHA256).Hash.ToLower()
Get-Content sigmacv-20260902-073352.sql.gz.sha256   # must match
```

Every artefact has a `.sha256` sidecar holding the **plaintext** hash recorded when it
was encrypted, which is what makes that check possible — the ciphertext itself cannot be compared
against the server, since `age` uses a fresh ephemeral key on every run.

> **Removed 2026-08-20: the Google Drive leg.** The previous script copied every dump
> to `gdrive:SigmaCV-Backups/` unencrypted. That put ~130 users' records with an
> **undeclared, non-EU sub-processor**, contradicting the privacy notice's "stored in
> the European Union (Germany) … under a data-processing agreement". Delete the
> historical copies there once the local set is verified.

### Alternative: an object-storage remote (`scripts/offsite-backup.sh`)

Not in use today — the pull above is the offsite copy — but kept ready in case a second
copy is ever added. It copies the dumps to an rclone remote, **verifies** the remote
against local (`rclone check`), reports offsite freshness, and prunes old copies safely.

```bash
cd /root/sigmacv
RCLONE_REMOTE=storagebox:sigmacv-backups ./scripts/offsite-backup.sh   # run once by hand
# 15 5 * * * cd /root/sigmacv && RCLONE_REMOTE=storagebox:sigmacv-backups ./scripts/offsite-backup.sh >> /var/log/sigmacv-offsite.log 2>&1
```

**⚠️ Data residency — choose the remote before you script it.** These dumps are
personal data, and the published privacy notice says it is stored _"with our hosting
provider in the European Union (Germany) … under a data-processing agreement"_. An
offsite copy is still processing:

- A **Hetzner Storage Box / Object Storage** keeps it with the same provider in the
  EU under the DPA already in place — the notice stays true as written.
- **Anywhere else adds a sub-processor**, and a non-EU destination adds an
  international transfer. Both require updating `src/lib/i18n/privacy.ts` (`sharing`,
  all ten locales) **before** switching.

**Only encrypted files are copied** (`BACKUP_GLOB`, `*.gz.age`), so the offsite copy is
useless to anyone who obtains it. Keep it that way.

Design choices worth knowing: it uses `rclone copy`, never `sync` — sync would mirror
a local deletion or a wiped disk straight to the offsite copy, which is the exact
failure it exists to survive. It refuses to ship a **stale** dump (that would make the
freshness check pass while the dump pipeline is already broken), prunes only **after**
a successful verify, and never prunes below `MIN_KEEP`. Tunables: `RCLONE_REMOTE`,
`BACKUP_DIR`, `BACKUP_GLOB`, `RETENTION_DAYS` (11), `MIN_KEEP` (7), `MAX_AGE_HOURS`,
`HEARTBEAT_URL`.

**To prove the offsite copy itself restores** — the guarantee that actually matters —
fetch the newest `sigmacv-*.sql.gz.age` from the remote to the PC and follow "Restoring
for real" in §2, into the scratch database `restore_test` instead of `sigmacv`. It has to
start on the PC: only the maintainer's private key opens it.

Worth doing monthly, and after any change to the remote.

---

## 3. OEP import (Editorial Roles reference table)

```bash
docker compose exec -T postgres psql -U sigmacv -d sigmacv -tc 'SELECT count(*) FROM "OepEditorialRole";'
```

**Expect:** ≈ **589,000** (definitely not 0). If 0, the Editorial Roles section
is silently empty for everyone. To run the import on the VPS (Postgres is not
published to the host, so run a node container on the compose network):

```bash
cd ~/sigmacv
docker network ls | grep sigmacv          # note the network name, e.g. sigmacv_default
docker run --rm -v "$PWD":/work -w /work --network sigmacv_default \
  --env-file .env -e DATABASE_URL="postgresql://sigmacv:${POSTGRES_PASSWORD}@postgres:5432/sigmacv" \
  node:22-bookworm sh -c 'npm ci && npm run oep:import'
# then re-run the count above — expect ~589k
```

---

## 4. SSH hardening, fail2ban, unattended-upgrades

```bash
# 4a. SSH effective config (what sshd actually enforces, not just the file)
sshd -T 2>/dev/null | grep -E '^(passwordauthentication|permitrootlogin|pubkeyauthentication|kbdinteractiveauthentication)'
```

**Expect:**

```
passwordauthentication no
permitrootlogin prohibit-password     # or "no" if you log in as a non-root user
pubkeyauthentication yes
kbdinteractiveauthentication no
```

If `passwordauthentication yes`: **keep your current SSH session open**, then:

```bash
printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\n' \
  > /etc/ssh/sshd_config.d/99-hardening.conf
sshd -t && systemctl reload ssh        # sshd -t validates BEFORE reload
# now open a SECOND terminal and confirm you can still log in with your key
```

```bash
# 4b. fail2ban (SSH brute-force jail)
apt-get install -y fail2ban
printf '[sshd]\nenabled = true\n' > /etc/fail2ban/jail.d/sshd.local
systemctl enable --now fail2ban
fail2ban-client status sshd
```

**Expect:** `Status for the jail: sshd` with `Currently failed/banned` counters
(non-zero "Total failed" within hours is normal internet noise — that's it working).

```bash
# 4c. unattended-upgrades (security patches auto-applied)
apt-get install -y unattended-upgrades
cat /etc/apt/apt.conf.d/20auto-upgrades
systemctl status unattended-upgrades --no-pager | head -3
```

**Expect:** both lines `"1"`:

```
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
```

If the file is missing: `dpkg-reconfigure -plow unattended-upgrades` → Yes.
Note this patches the _host_; container images are step 5. A kernel update still
needs an occasional manual `reboot` (check `/var/run/reboot-required`).

```bash
# 4d. Firewall + nothing unexpected listening
ufw status
ss -tlnp | grep -vE '127\.0\.0\.1|\[::1\]'
```

**Expect:** ufw allows `OpenSSH`, `80`, `443` only. Public listeners: sshd on
22 and docker-proxy on 80/443 (Caddy) — **no 5432/3000/8123** on `0.0.0.0`.
(Docker publishes ports by bypassing ufw, so `ss` is the real check.)

---

## 5. Docker base-image freshness + rebuild cadence

The app image is **built locally** from the Playwright base — `docker compose
pull` alone never refreshes it. The rebuild that picks up base-image security
fixes is `build --pull`.

```bash
cd ~/sigmacv
docker images --format 'table {{.Repository}}:{{.Tag}}\t{{.CreatedSince}}' | head -10
```

**Expect:** the running images are the tags in `docker-compose.yml`. They are
exact versions, so Dependabot proposes each new release and it deploys by itself.
Only the layers under the app image depend on the cadence below.

**Monthly cadence (or after a relevant CVE):**

```bash
cd ~/sigmacv
git pull
docker compose pull                          # postgres / caddy / curl
docker compose build --pull app              # re-pull the Playwright base layer
docker compose up -d
docker image prune -f                        # drop the superseded layers
curl -fsS -o /dev/null -w '%{http_code}\n' https://sigmacv.org/   # expect 200
```

Postgres stays on major 16: its own releases deploy by themselves (§10), and a
16→17 jump is a deliberate migration — don't change the tag casually.

---

## 6. Disk space + log rotation

```bash
df -h / ; echo ---- ; docker system df
```

**Expect:** root FS < 80 % used. If "Build Cache" or "Images (reclaimable)" is
huge: `docker builder prune -f` / `docker image prune -f`.

```bash
# Container log rotation — unbounded json-file logs are the classic silent disk-filler
cat /etc/docker/daemon.json 2>/dev/null || echo "NO daemon.json — logs are UNBOUNDED"
```

**Expect:** a `log-opts` block. If missing, create it and restart Docker (brief
downtime, ~30 s, containers restart automatically):

```bash
cat > /etc/docker/daemon.json <<'EOF'
{ "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
EOF
systemctl restart docker && cd ~/sigmacv && docker compose up -d
# NOTE: the limit only applies to containers created AFTER the change —
# `up -d` recreates them. Verify:
docker inspect -f '{{.HostConfig.LogConfig}}' $(docker compose ps -q app)
```

**Expect:** `{json-file map[max-file:5 max-size:20m]}`.

Host logrotate (syslog etc.) is on by default on Ubuntu — nothing to do.
Backup dir growth: nothing to do either, the backup scripts delete what is older than
11 days (§2).

---

## 7. Uptime + error alerting

> **Status 2026-08-20: UptimeRobot is watching the site.** The steps below are
> kept as the spec — worth confirming that monitor 2 (SSL expiry) and, if
> analytics runs, monitor 3 are configured too, not just the main check.

**Recommended: external pinger first.** Anything self-hosted on this VPS
(including Uptime Kuma) dies with the box and alerts you about nothing.

1. Sign up at UptimeRobot (free tier) or equivalent (Hetzner has no built-in
   HTTP checks).
2. Monitor 1 — HTTPS keyword check: `https://sigmacv.org/` must return 200
   **and contain** `SigmaCV` (catches a Caddy-up/app-down 502 serving an error
   page). Interval 5 min, alert → your real mailbox (+ phone push app).
3. Monitor 2 — SSL certificate expiry alert (UptimeRobot does this on the same
   monitor; Caddy auto-renews, this catches renewal failures).
4. Optional Monitor 3 — `https://plausible.sigmacv.org/` if analytics runs.

**Optional second layer — Uptime Kuma on the box** (nice dashboard, catches
_internal_ failures like postgres unhealthy; not a substitute for the external
ping). Add to `docker-compose.yml`:

```yaml
uptime-kuma:
  image: louislam/uptime-kuma:1
  restart: unless-stopped
  volumes:
    - kuma_data:/app/data
  expose:
    - "3001"
# …and under volumes:
kuma_data:
```

plus a Caddy block (reuse the dormant-by-default pattern):
`{$KUMA_ADDRESS::8083} { reverse_proxy uptime-kuma:3001 }` and
`KUMA_ADDRESS=status.sigmacv.org` in `.env` + DNS A-record. First visit creates
the admin account — do that immediately after `up -d`.

**Minimal error alerting** (until something richer is wanted) — a daily digest
of app errors mailed/pushed via [ntfy.sh](https://ntfy.sh) (no signup, pick an
unguessable topic name):

```bash
cat > /etc/cron.daily/sigmacv-error-digest <<'EOF'
#!/bin/sh
ERRS=$(cd /root/sigmacv && docker compose logs --since 24h app 2>&1 | grep -iE '"level":"error"|Error:' | tail -50)
[ -n "$ERRS" ] && printf '%s' "$ERRS" | curl -fsS -T - -H "Title: SigmaCV errors (24h)" https://ntfy.sh/<YOUR-RANDOM-TOPIC> >/dev/null
EOF
chmod +x /etc/cron.daily/sigmacv-error-digest
# test it once:
/etc/cron.daily/sigmacv-error-digest && echo "digest script ran"
```

**Expect:** a push in the ntfy app only on days with errors; silence otherwise.

---

## 8. GDPR operations note (data-subject requests)

- **Where requests arrive:** `privacy@sigmacv.org` — the address published in
  the privacy policy and contact page (`src/lib/i18n/contact.ts`). The code
  comment says "set up this mailbox/forward before going live": **verify the
  forward actually exists** (send yourself a test mail from an external account
  and confirm delivery to the mailbox Basile reads). If it bounces, that is a
  compliance gap — fix at the domain's mail provider today.
- **Who reads it:** Basile (sole operator). Check it at least weekly; turn on
  forwarding/notifications so a DSR can't sit unseen.
- **The clock:** GDPR Art. 12(3) — respond **without undue delay, at latest
  within one month of receipt** (extendable by two further months for complex
  cases, but you must tell the requester _within the first month_). Japan APPI
  has no fixed statutory deadline but expects comparable promptness — treat one
  month as the bar for both.
- **Most requests are self-service:** account page already offers full data
  export and one-click deletion — the standard reply to access/erasure requests
  is to point the (identity-verified) user there; for users who can't log in,
  verify identity (e.g. signed mail from the ORCID-linked address), then
  export/delete on their behalf.
- **Keep a DSR log** (a private spreadsheet is fine): date received, requester,
  type (access/erasure/rectification/portability), action taken, date closed.
  This is your accountability evidence (Art. 5(2)).
- **On receipt:** acknowledge same week, set a calendar reminder at day 21,
  close by day 30.

---

## 9. Disaster recovery — rebuild the VPS from scratch (RTO)

The accepted availability posture is a **single VPS** (no standby): a dead
server means downtime until a rebuild, and that is fine for this service. What
must NOT be lost is the data — which is why §2's tested backups + offsite copy
exist. Target **RTO ≈ 2–3 hours**, **RPO ≤ 24 h** (nightly dump).

Rebuild recipe (assumes the offsite backup and this repo are reachable):

1. **Provision** a new Hetzner VPS (same region), point DNS `sigmacv.org` (+
   `www.` and `plausible.` subdomains) at the new IP. Caddy re-issues TLS automatically
   once DNS resolves.
2. **Harden** (same as the original: §4) — create user, SSH keys only,
   fail2ban, ufw (22/80/443), unattended-upgrades.
3. **Install Docker + compose plugin**, `git clone` the repo into `~/sigmacv`.
4. **Recreate `.env`** from the password manager (it is never in git):
   `POSTGRES_PASSWORD`, `AUTH_SECRET`, `AUTH_URL`, `SITE_ADDRESS`,
   `WWW_ADDRESS`, ORCID prod credentials,
   `OPENALEX_MAILTO`, `RATE_LIMIT_PERSIST=true`, analytics secrets.
5. `docker compose up -d --build`, then `npm run db:migrate` path (fresh DB →
   migration history applies, including `Cv.lastSyncReport`).
6. **Restore data**: copy the newest offsite dump and restore into the live DB
   (reverse of §2b — restore into `sigmacv`, not `restore_test`).
7. **Re-import reference data**: `npm run oep:import` (§3); ICTRP only if the
   WHO agreement is active.
8. **Verify**: sign in with ORCID, load `/cv`, export a PDF, check `/p/<slug>`
   of a published CV, check that `https://www.sigmacv.org` redirects,
   confirm Plausible ingests, re-enable the backup cron +
   offsite `rclone` job and the auto-deploy cron (§10), and confirm UptimeRobot
   goes green.

**Practice note:** §2's monthly test-restore already rehearses the only step
with real data-loss risk (6). The rest is deterministic provisioning; don't
over-engineer beyond this while the service has no SLA.

## 10. Automatic deploys (`scripts/auto-deploy.sh`)

Since 2026-11-04 the server deploys `main` by itself. Before that, a merged fix
stayed undeployed until someone ran `deploy.sh`: in October 2026 that, and
Dependabot PRs nobody merged, left production on a Next.js with a known denial
of service for two weeks. The GitHub half (which Dependabot PRs merge
themselves) is described in `.github/workflows/dependabot-auto-merge.yml`.

**What it does.** Every 15 minutes, cron runs the script. When `origin/main` is
ahead of the deployed commit (`.deploy-state/deployed`), it runs
`DEPLOY_SHA=<that commit> ./scripts/deploy.sh`, so it ships exactly the commit
it looked at, not whatever landed a second later. `deploy.sh` builds first and
swaps after, so a failed build leaves the old version serving. Then it fetches
`$AUTH_URL/api/health` from outside and emails the result: the commits it
shipped, and whether the site answered. When there is nothing to do it prints
nothing. A hand-run `deploy.sh` takes the same lock, so the two never overlap,
and it records what it shipped too.

**It deploys nothing, and emails once per commit on `main`, when:**

- the change touches a `postgres`, `clickhouse` or `plausible` image line in a
  compose file, with or without a registry prefix, or an image given by a
  variable. Any of those can be a data migration (see `.github/dependabot.yml`).
  Two are deployed: a Plausible patch (v3.2.1 to v3.2.2), and a newer PostgreSQL
  of the same major (16.16 to 16.17), which restarts the databases for a few
  seconds.
  Read the change, then run `./scripts/deploy.sh` by hand. When the compose files
  cannot be compared, it holds too;
- it moves Metabase to an older release (see "Undo a Metabase upgrade" below);
- it changes a PostgreSQL, Plausible or Metabase image and `scripts/pg-backup.sh`,
  which runs before such a deploy, failed;
- `main` is not a fast-forward of the server's checkout, the checkout has
  uncommitted changes to tracked files, or `.deploy-state/deployed` names a
  commit the checkout does not have;
- the deploy of that same commit already failed, or ran past
  `AUTO_DEPLOY_TIMEOUT` (3600 s; it is then stopped). It tries again when `main`
  moves, or after `rm .deploy-state/failed`.

Each new commit that lands while the cause persists is held and emailed again.
A `git fetch` that fails is logged and tried again at the next run, with no
email: GitHub being unreachable for a while is not worth one.

**Email.** The email goes to `DEPLOY_NOTIFY_EMAIL` in `.env`, else
`OPENALEX_MAILTO`. It is sent through the app container's own mailer
(`EMAIL_SERVER` / `EMAIL_FROM`), so it fails when the app container is down,
and the log says so.

**Install** (once, as root on the server, after the deploy that brings the
script):

```bash
cd /root/sigmacv && chmod +x scripts/auto-deploy.sh
( crontab -l; echo '*/15 * * * * /root/sigmacv/scripts/auto-deploy.sh >> /var/log/sigmacv-auto-deploy.log 2>&1' ) | crontab -
./scripts/auto-deploy.sh && cat .deploy-state/deployed
```

**Expect:** the last command prints nothing, then the deployed commit, which
equals `git rev-parse HEAD`. The first run records what is checked out as
deployed.

**Day to day:**

```bash
tail -n 50 /var/log/sigmacv-auto-deploy.log   # one line per decision, timestamped (UTC)
cat .deploy-state/last-deploy.log             # full output of the last deploy
touch .deploy-state/paused                    # pause (a hand-run deploy.sh still works)
rm .deploy-state/paused                       # resume
```

Pause before merging a change that needs a server-side step first (a new `.env`
value or a data import), do the step, then resume. Otherwise the change is live
before its step is done.

**Undo a bad deploy.** Revert the pull request on GitHub (a PostgreSQL or Metabase
upgrade is the exception: moving either back is held). The revert lands on
`main` and deploys like any other change, within 15 minutes. If the site is
down and that is too slow:

0. Not for a deploy that upgraded Metabase: see "Undo a Metabase upgrade" below.
1. `touch .deploy-state/paused`.
2. `git checkout --detach <previous sha>` (the email names it as the commit the
   deploy replaced), then `docker compose build app && docker compose up -d`.
3. Once the revert is on `main`, run `git checkout main` and
   `rm .deploy-state/paused`. The next run deploys the revert.

**Undo a Metabase upgrade.** Reverting its pull request is not enough: the older
release cannot read the migrated database, so the revert is held. In order:

1. `touch .deploy-state/paused`, then `docker compose stop metabase`.
2. Drop and recreate the `metabase` database in `metabase_db`, and restore the
   `metabase-*` dump taken just before the deploy (`/root/sigmacv-backups`). It is
   encrypted: copy it to the PC, open it there and send it back, as in "Restoring for
   real" in §2.
3. Revert the pull request, run `./scripts/deploy.sh`, then
   `rm .deploy-state/paused`.

**Uninstall:** `crontab -e`, delete the line. Nothing else depends on it.
