#!/usr/bin/env bash
# Verify that the nightly Postgres backups actually restore.
#
# Production runs self-hosted Postgres (docker-compose.yml), so backups are ours,
# and "the cron ran" is not evidence: a dump can be truncated, empty, or written
# by a pg_dump that errored halfway. This automates docs/SERVER-RUNBOOK.md §2 for
# each of the three databases pg-backup.sh dumps: find the newest dump,
# sanity-check age and size, restore it into a THROWAWAY database in the same
# container, compare row counts against live, then drop the scratch copy.
#
# Exit 0 = the newest backup of every database demonstrably restores. Exit 1 = at
# least one does not, or is stale/undersized; the others are still checked. Run it
# from cron on the server:
#
#   15 4 * * *  cd /root/sigmacv && ./scripts/verify-backup.sh >> /var/log/sigmacv-backup-verify.log 2>&1
#
# Alerting: set HEARTBEAT_URL to a healthchecks.io / UptimeRobot heartbeat URL.
# It is pinged ONLY on success, so a failed OR non-running check both alert —
# which is the point: a verifier that silently stops running is the same risk as
# a backup that silently stops working.
#
# The live databases are only ever read (row counts). The scratch database is the
# only thing dropped, and the script refuses to run if it is not distinct.
set -euo pipefail
export PATH="${BACKUP_PATH:-$PATH}"

# shellcheck source=scripts/lib/backup-crypt.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib/backup-crypt.sh"
limit_run "$@"

BACKUP_DIR="${BACKUP_DIR:-/root/sigmacv-backups}"
MAX_AGE_HOURS="${MAX_AGE_HOURS:-36}"
MIN_SIZE_BYTES="${MIN_SIZE_BYTES:-1024}"
MIN_SIZE_RATIO="${MIN_SIZE_RATIO:-50}" # percent of the previous dump
SCRATCH_DB="${SCRATCH_DB:-restore_test}"
HEARTBEAT_URL="${HEARTBEAT_URL:-}"

# One line per database: service | filename-prefix | user | db | critical | reported
#
# The prefixes are those of pg-backup.sh. A critical table that is missing from the
# restored copy, or that lost rows, fails the check: those hold what nothing else
# can recreate. The reported ones drift on their own (sessions, job queues) or can
# be rebuilt, so their counts are only printed. If a Metabase or Plausible upgrade
# renames a critical table, the check fails until its new name is written here.
CHECKS="${CHECKS:-postgres|sigmacv|sigmacv|sigmacv|User Cv|Account Session OepEditorialRole
metabase_db|metabase|metabase|metabase|report_card report_dashboard report_dashboardcard collection core_user|metabase_database setting
plausible_db|plausible|postgres|plausible_db|sites users goals|teams team_memberships oban_jobs}"

note() { echo "  $*"; }

while IFS='|' read -r _ _ _ db _; do
  if [ "$SCRATCH_DB" = "$db" ]; then
    echo "FAIL: SCRATCH_DB must differ from $db — refusing to touch the live database" >&2
    exit 1
  fi
done <<EOF
$CHECKS
EOF

# Before any scratch database is dropped: a run that gives up waiting must not drop
# the one of the check it was waiting for.
crypt_lock

echo "=== SigmaCV backup verification — $(date -Is) ==="

# The four helpers read verify_one's variables.
fail() {
  echo "FAIL[$prefix]: $*" >&2
  exit 1
}
psql_in() { # <db> <sql>
  docker compose exec -T "$svc" psql -qtAX -U "$user" -d "$1" -c "$2"
}
count_rows() { # <db> <table>; prints nothing when it cannot count
  psql_in "$1" "SELECT count(*) FROM \"$2\";" 2>/dev/null | tr -d '[:space:]' || true
}
cleanup() {
  # Always drop the scratch DB, including on failure, so a broken run doesn't
  # leave a stale copy of production data sitting on the box.
  [ -z "$restore_log" ] || rm -f "$restore_log"
  docker compose exec -T "$svc" psql -qX -U "$user" -d postgres \
    -c "DROP DATABASE IF EXISTS \"$SCRATCH_DB\";" >/dev/null 2>&1 || true
}

# Check one database. Runs in a subshell of its own (below), so that `fail` ends
# this check only, and the EXIT trap cleans up after it before the next one starts.
verify_one() { # <service> <prefix> <user> <db> <critical tables> <reported tables>
  svc="$1" prefix="$2" user="$3" db="$4"
  local critical="$5" reported="$6"
  restore_log=""
  trap cleanup EXIT
  trap 'exit 143' TERM # as in limit_run: a subshell does not inherit traps
  echo "--- $prefix"

  # --- 1. Newest dump ---------------------------------------------------------
  local latest prev
  latest="$(ls -1t "$BACKUP_DIR/$prefix"-*.sql.gz.age 2>/dev/null | head -1 || true)"
  [ -n "$latest" ] || fail "no backup matching $BACKUP_DIR/$prefix-*.sql.gz.age — is the dump cron installed?"
  note "newest dump: $latest"

  # --- 2. Age -----------------------------------------------------------------
  local age_h
  age_h=$((($(date +%s) - $(stat -c %Y "$latest")) / 3600))
  note "age: ${age_h}h (limit ${MAX_AGE_HOURS}h)"
  [ "$age_h" -le "$MAX_AGE_HOURS" ] || fail "newest dump is ${age_h}h old — the backup cron has stopped producing dumps"

  # --- 3. Size, absolute and against the previous dump ------------------------
  local size psize pct
  size=$(stat -c %s "$latest")
  note "size: $size bytes"
  [ "$size" -ge "$MIN_SIZE_BYTES" ] || fail "dump is only $size bytes — almost certainly truncated"

  prev="$(ls -1t "$BACKUP_DIR/$prefix"-*.sql.gz.age 2>/dev/null | sed -n 2p || true)"
  if [ -n "$prev" ]; then
    psize=$(stat -c %s "$prev")
    if [ "$psize" -gt 0 ]; then
      pct=$((size * 100 / psize))
      note "vs previous dump: ${pct}% of $psize bytes (floor ${MIN_SIZE_RATIO}%)"
      # A dump that suddenly shrinks is the classic silent failure: pg_dump errored
      # partway and still exited writing a valid-looking gzip.
      [ "$pct" -ge "$MIN_SIZE_RATIO" ] || fail "dump shrank to ${pct}% of the previous one — suspect a partial pg_dump"
    fi
  else
    note "vs previous dump: no earlier dump to compare against (first run?)"
  fi

  # --- 4. Restore into a scratch database -------------------------------------
  # The stored file is encrypted to the maintainer, whose private key is not on this
  # server. What opens it here is the one-time key its dump left in RAM.
  local key verified
  key="$(crypt_key_path "$latest")"
  verified="${key%.key}.verified"
  # A second run, after another database failed: this one has nothing left to prove.
  # Only for a dump made today: one that passed on an earlier day means that no dump
  # was made since, which the ${MAX_AGE_HOURS}h limit alone notices a night too late.
  if [ ! -s "$key" ] && [ -e "$verified" ]; then
    [ "$(date -r "$latest" +%F)" = "$(date +%F)" ] ||
      fail "no new dump since $latest, which already passed on an earlier day. Make a new one with ./scripts/pg-backup.sh, then run this again"
    echo "OK: $latest was already restored cleanly by an earlier run."
    return 0
  fi
  [ -s "$key" ] || fail "no one-time key for $latest: the server restarted since the dump. Make a new one with ./scripts/pg-backup.sh, then run this again"
  note "restoring into scratch database \"$SCRATCH_DB\""
  docker compose exec -T "$svc" psql -qX -U "$user" -d postgres \
    -c "DROP DATABASE IF EXISTS \"$SCRATCH_DB\";" >/dev/null
  docker compose exec -T "$svc" psql -qX -U "$user" -d postgres \
    -c "CREATE DATABASE \"$SCRATCH_DB\";" >/dev/null

  restore_log="$(mktemp)"
  if ! age -d -i "$key" "$latest" | gunzip -c \
    | docker compose exec -T "$svc" psql -qX -U "$user" -d "$SCRATCH_DB" \
      >"$restore_log" 2>&1; then
    sed -n '1,20p' "$restore_log" >&2
    fail "psql exited non-zero while restoring — the dump is not usable"
  fi

  # psql keeps going after errors by default, so a clean exit code is not enough.
  if grep -q "^ERROR:" "$restore_log"; then
    note "first errors from the restore:"
    grep -m 5 "^ERROR:" "$restore_log" >&2
    fail "restore produced $(grep -c '^ERROR:' "$restore_log") ERROR line(s) — the dump is not cleanly restorable"
  fi
  note "restore completed with no ERROR lines"

  # --- 5. Row counts, live vs restored ----------------------------------------
  local t live rest problems=0
  for t in $critical; do
    live="$(count_rows "$db" "$t")"
    rest="$(count_rows "$SCRATCH_DB" "$t")"
    if [ -z "$rest" ]; then
      echo "  $t: MISSING from the restored database (live=$live)" >&2
      problems=$((problems + 1))
      continue
    fi
    if [ -z "$live" ]; then
      echo "  $t: could not count the live rows (restored=$rest)" >&2
      problems=$((problems + 1))
      continue
    fi
    note "$t: live=$live restored=$rest"
    # The dump predates any writes since, so restored <= live is expected;
    # restored being far BELOW live means the dump lost rows. One or two rows are
    # not "far": in a table of five, a single new row is already under 90%.
    if [ "$live" -gt 0 ] && [ "$((rest * 100 / live))" -lt 90 ] &&
      { [ "$rest" -eq 0 ] || [ "$((live - rest))" -gt 2 ]; }; then
      echo "  $t: restored count is under 90% of live — the dump is missing rows" >&2
      problems=$((problems + 1))
    fi
  done
  for t in $reported; do
    note "$t: live=$(count_rows "$db" "$t") restored=$(count_rows "$SCRATCH_DB" "$t") (reported only)"
  done
  [ "$problems" -eq 0 ] || fail "$problems critical table(s) failed the row-count comparison"

  # Nothing on this server opens the file from here on.
  rm -f "${key:?}"
  : >"$verified"
  echo "OK: $latest restores cleanly and matches live within tolerance."
}

# Fed on FD 3, as in pg-backup.sh: `docker compose exec -T` reads stdin and would
# swallow the remaining lines.
passed=0
while IFS='|' read -r c_svc c_prefix c_user c_db c_critical c_reported <&3; do
  [ -n "${c_svc:-}" ] || continue
  # Not inside an `if`: bash would then ignore `set -e` throughout the check.
  set +e
  (
    set -e
    verify_one "$c_svc" "$c_prefix" "$c_user" "$c_db" "$c_critical" "$c_reported"
  )
  rc=$?
  set -e
  [ "$rc" -ne 0 ] || passed=$((passed + 1))
done 3<<EOF
$CHECKS
EOF

# Counted against the list itself, so a loop that lost lines cannot look like success.
expected=$(printf '%s\n' "$CHECKS" | grep -c '|' || true)
echo "summary: $passed of $expected database backup(s) passed"
[ "$expected" -gt 0 ] && [ "$passed" -eq "$expected" ] || exit 1

if [ -n "$HEARTBEAT_URL" ]; then
  curl -fsS -m 15 --retry 3 "$HEARTBEAT_URL" >/dev/null && note "heartbeat pinged" || note "heartbeat ping failed (verification itself passed)"
fi
