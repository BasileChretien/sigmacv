# shellcheck shell=bash
# Encryption for the server's backups. Sourced by pg-backup.sh, clickhouse-backup.sh,
# verify-backup.sh and clickhouse-verify-backup.sh; does nothing on its own.
#
# Every dump is stored as <name>.gz.age, encrypted with age to the maintainer's
# public key (scripts/backup-recipient.txt). The server holds no key that opens it
# later, so someone who reads the backup folder, a disk or a snapshot of it gets
# nothing. A <name>.gz.sha256 beside it holds the hash of the dump BEFORE
# encryption: age output differs on every run, so this is what tells two copies of
# one dump apart from two dumps.
#
# ── How a backup nobody here can open still gets a restore test ───────────────
# Each file is encrypted to TWO keys: the maintainer's, and a one-time key made for
# that file. The one-time key lives only in RAM (BACKUP_RUN_DIR is on /run, root
# only). It proves the stored file decrypts to the very bytes that were dumped, and
# the nightly verifier uses it to restore the STORED file rather than a leftover
# plain copy. It is deleted once that restore passes, or when the next dump of the
# same database is written, or at a reboot, whichever comes first.
#
# The plain dump itself is only ever written in BACKUP_RUN_DIR, never to disk.

BACKUP_RUN_DIR="${BACKUP_RUN_DIR:-/run/sigmacv-backup}"
BACKUP_RECIPIENT_FILE="${BACKUP_RECIPIENT_FILE:-$(dirname "${BASH_SOURCE[0]}")/../backup-recipient.txt}"
# A deleted account must be gone from every backup within 14 days (privacy notice,
# `retention`). 11 here leaves room for a night or two when the dump fails, since
# only a good new dump deletes the old ones, and for the copy on the maintainer's
# PC, which prunes some hours after the server does.
BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-11}"
BACKUP_LOCK_WAIT="${BACKUP_LOCK_WAIT:-1200}" # seconds

crypt_fail() {
  echo "FAIL[encryption]: $*" >&2
  return 1
}

# Start the calling script again under a time limit. Without one, a hung docker
# command would hold the lock below, and every later backup and check would wait
# for it in vain. `timeout` stops the commands the script started as well.
# 25 minutes: over before the job that cron starts ten minutes later gives up its
# 20-minute wait, and before the hour auto-deploy.sh allows. A run takes seconds.
limit_run() { # <the script's own arguments>
  if [ -n "${BACKUP_LIMITED:-}" ]; then
    # Stopped: let the command that is running end first, then clean up (the EXIT
    # trap), or it could still be writing the dump that the clean-up deletes.
    trap 'exit 143' TERM
    return 0
  fi
  BACKUP_LIMITED=1 exec timeout --kill-after=60 "${BACKUP_TIMEOUT:-1500}" bash "$0" "$@" </dev/null
}

# Everything encryption needs, checked before any dump is made: a dump that could
# not be encrypted must not be left lying around in the clear.
crypt_ready() {
  local tool keys
  for tool in age age-keygen; do
    command -v "$tool" >/dev/null 2>&1 || {
      crypt_fail "$tool is not installed (apt-get install age), so no backup was made"
      return 1
    }
  done
  [ -r "$BACKUP_RECIPIENT_FILE" ] || {
    crypt_fail "cannot read $BACKUP_RECIPIENT_FILE, so no backup was made"
    return 1
  }
  keys="$(grep -cE '^age1[0-9a-z]{58}[[:space:]]*$' "$BACKUP_RECIPIENT_FILE" || true)"
  [ "$keys" = 1 ] || {
    crypt_fail "$BACKUP_RECIPIENT_FILE must hold exactly one age public key, found $keys; no backup was made"
    return 1
  }
}

# One backup or check at a time: auto-deploy.sh can start a dump in the middle of
# the nightly one, or of the check that is using a one-time key. Waits its turn.
# The lock goes when the script and every command it started have ended.
# With the lock held, any dump, staging folder or unpacked copy still in RAM is
# what a killed run left in the clear, so it goes: those names only, in case
# BACKUP_RUN_DIR is a folder shared with something else. One-time keys stay: the
# check that needs the newest one may be next.
crypt_lock() {
  (umask 077 && mkdir -p "$BACKUP_RUN_DIR") || return 1
  exec 8>"$BACKUP_RUN_DIR/lock" || return 1
  flock -w "$BACKUP_LOCK_WAIT" 8 || {
    crypt_fail "another backup or check still held $BACKUP_RUN_DIR/lock after ${BACKUP_LOCK_WAIT}s"
    return 1
  }
  find "${BACKUP_RUN_DIR:?}" -mindepth 1 -maxdepth 1 \
    \( -name '*.sql.gz' -o -name '*.tar.gz' -o -name '.*-staging-*' -o -name 'verify.??????' \) \
    -exec rm -rf {} +
}

# Where the one-time key of a stored backup is, while it exists.
crypt_key_path() { # <stored .age file>
  echo "${BACKUP_RUN_DIR:?}/$(basename "${1:?}").key"
}

# Encrypt a dump into <out-dir>, prove the result, then delete the plain file.
# With keep-key, the one-time key stays for the verifier; the key of an older dump
# with the same prefix always goes.
#
# Every step is checked by hand: callers run this inside an `if`, where bash
# ignores `set -e`.
encrypt_dump() { # <plain-file> <out-dir> <prefix> <keep-key|drop-key>
  local plain="${1:?}" dir="${2:?}" prefix="${3:?}" keep="${4:?}"
  local name out partial sums key once want got stanzas
  name="$(basename "$plain")"
  out="$dir/$name.age"
  sums="$dir/$name.sha256"
  partial="$out.partial"
  key="$(crypt_key_path "$out")"

  # .verified: verify-backup.sh's note that the older dump passed.
  rm -f "${BACKUP_RUN_DIR:?}/${prefix:?}"-*.key "${BACKUP_RUN_DIR:?}/${prefix:?}"-*.verified
  if ! age-keygen -o "$key" 2>/dev/null || ! once="$(age-keygen -y "$key")" ||
    ! age -R "$BACKUP_RECIPIENT_FILE" -r "$once" -o "$partial" "$plain"; then
    rm -f "${partial:?}" "${key:?}"
    crypt_fail "could not encrypt $name"
    return 1
  fi

  # Two locks: the maintainer's and the one-time one. With only the second, the
  # comparison below would pass on a backup that nobody could ever open again.
  stanzas="$(head -c 1024 "$partial" | grep -ac '^-> X25519 ' || true)"
  want="$(sha256sum <"$plain" | cut -d' ' -f1)"
  got="$(age -d -i "$key" "$partial" | sha256sum | cut -d' ' -f1)" || got="unreadable"
  if [ "$stanzas" != 2 ] || [ -z "$want" ] || [ "$got" != "$want" ]; then
    rm -f "${partial:?}" "${key:?}"
    crypt_fail "$name did not decrypt back to the same bytes (locked to $stanzas of 2 keys)"
    return 1
  fi

  # The age of a backup is the age of the DUMP: staleness checks and rotation both
  # read the file's date.
  if ! { touch -r "$plain" "$partial" && echo "$want" >"$sums" &&
    touch -r "$plain" "$sums" && mv -f "$partial" "$out"; }; then
    rm -f "${partial:?}" "${key:?}"
    crypt_fail "could not store $out"
    return 1
  fi
  rm -f "${plain:?}"
  [ "$keep" = keep-key ] || rm -f "${key:?}"
}

# Encrypt what an earlier version of these scripts left unencrypted. Only ever
# removes a plain file whose encrypted copy has just been proven.
encrypt_leftovers() { # <dir> <prefix>
  local f failed=0
  for f in "${1:?}/${2:?}"-*.gz; do
    [ -f "$f" ] || continue
    if encrypt_dump "$f" "$1" "$2" drop-key; then
      echo "encrypted an older plain backup: $f.age"
    else
      failed=1
    fi
  done
  return "$failed"
}

# Delete one database's backups past BACKUP_KEEP_DAYS. Called only after a good new
# one, so a dump that keeps failing never ages out the last good one.
# The hour of slack is for a job that starts a little earlier than it did that day.
rotate_backups() { # <dir> <prefix>
  find "${1:?}" -maxdepth 1 -type f \
    \( -name "${2:?}-*.gz.age" -o -name "${2:?}-*.gz.sha256" -o -name "${2:?}-*.partial" \) \
    -mmin "+$((BACKUP_KEEP_DAYS * 1440 - 60))" -delete
}
