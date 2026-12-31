import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync, gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { bash, bashFinds, runScript } from "./helpers/bashScript";

/**
 * The server's backups are stored encrypted (`scripts/lib/backup-crypt.sh`), to a
 * key the server does not hold. Two mistakes would be silent for months: leaving a
 * plain dump on the disk, and writing a backup nobody can open. These tests run
 * the real `pg-backup.sh` and `verify-backup.sh` against a stand-in database.
 *
 * `age` is a stand-in too, because CI's runner has none: it keeps age's shape (a
 * header naming who can open the file, then the content) and none of its secrecy.
 * The last suite repeats the round trip with the real one, where it is installed.
 */
const scripts = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts");
const MAINTAINER = `age1${"q".repeat(58)}`;
const KEYS = ["metabase", "plausible", "sigmacv"].map((db) => `${db}-T.sql.gz.age.key`);
const DUMP_SQL = "CREATE TABLE t (id int);\n".repeat(400);

/** A path as bash writes it: `C:\a` is `/c/a` to Git Bash, in PATH above all. */
const posix = (p: string) =>
  p.replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`).replace(/\\/g, "/");

const FAKE_AGE = `#!/bin/bash
mode="\${FAKE_AGE_MODE:-}"
if [ "$1" = -d ]; then
  pub="age1fake$(cut -d- -f5 "$3")"
  head -c 400 "$4" | grep -aq "^-> X25519 $pub\\$" || { echo "no identity matched" >&2; exit 1; }
  [ "$mode" != corrupt ] || printf x
  tail -n +5 "$4"
  exit
fi
[ "$mode" != fail ] || { echo "age: broken" >&2; exit 1; }
owner="$(grep '^age1' "$2")"
[ "$mode" != owner-missing ] || owner=""
{
  echo "age-encryption.org/v1"
  if [ -n "$owner" ]; then echo "-> X25519 $owner"; else echo "-> nobody"; fi
  echo "-> X25519 $4"
  echo "---"
  cat "$7"
} >"$6"
`;
const FAKE_KEYGEN = `#!/bin/bash
if [ "$1" = -o ]; then echo "AGE-SECRET-KEY-1-$RANDOM$RANDOM" >"$2"; exit; fi
echo "age1fake$(cut -d- -f5 "$2")"
`;
/** Answers a dump with SQL, a restore by keeping what it was fed, a count with 7. ClickHouse has one table. */
const FAKE_DOCKER = `#!/bin/bash
here="$(dirname "$0")"
case "$*" in
  *pg_dump*) [ -z "\${DUMP_FAILS:-}" ] || exit 1; [ -z "\${DUMP_HANGS:-}" ] || sleep 60; cat "$here/dump.sql" ;;
  *"INSERT INTO"*) cat >"$here/restored.native" ;;
  *loading_dependencies_table*) printf 'events\\t\\n' ;;
  *"SELECT engine"*) echo MergeTree ;;
  *"SHOW CREATE"*) echo "CREATE TABLE plausible_events_db.events" ;;
  *"SELECT * FROM"*) cat "$here/dump.sql" ;;
  *"count() FROM system.tables"*) echo 1 ;;
  *"count("*)
    # COUNTS_AS: "<text in the call>=<answer>", for one count that differs; an empty answer is a missing table.
    case "$*" in
      *"\${COUNTS_AS%%=*}"*) [ -z "\${COUNTS_AS:-}" ] || { [ -n "\${COUNTS_AS##*=}" ] || exit 1; echo "\${COUNTS_AS##*=}"; exit; } ;;
    esac
    echo 7 ;;
  *"-c "*) echo "$*" >>"$here/docker.calls" ;;
  *psql*)
    cat >"$here/restored-$4.sql"
    [ "\${RESTORE_ERROR:-}" != "$4" ] || echo "ERROR:  type citext does not exist" ;;
esac
`;

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

function world({ realAge = false, realFlock = false, recipient = MAINTAINER } = {}) {
  const root = mkdtempSync(join(tmpdir(), "sigmacv-crypt-"));
  dirs.push(root);
  const bin = join(root, "bin");
  const backups = join(root, "backups");
  const ram = join(root, "ram");
  mkdirSync(bin);
  mkdirSync(backups);
  const tool = (name: string, body: string) =>
    writeFileSync(join(bin, name), body, { mode: 0o755 });
  tool("docker", FAKE_DOCKER);
  if (!realAge) {
    tool("age", FAKE_AGE);
    tool("age-keygen", FAKE_KEYGEN);
  }
  // Git Bash has no flock; FLOCK_BUSY plays the run that never gets its turn.
  if (!realFlock) tool("flock", `#!/bin/sh\n[ -z "$FLOCK_BUSY" ]\n`);
  writeFileSync(join(bin, "dump.sql"), DUMP_SQL);
  const recipientFile = join(root, "recipient.txt");
  writeFileSync(recipientFile, `# a comment\n${recipient}\n`);

  const agePath = realAge
    ? `:${execFileSync(bash!, ["-c", 'dirname "$(command -v age)"'], { encoding: "utf8" }).trim()}`
    : "";
  const env = {
    REPO_DIR: posix(root),
    BACKUP_DIR: posix(backups),
    BACKUP_RUN_DIR: posix(ram),
    BACKUP_RECIPIENT_FILE: posix(recipientFile),
    BACKUP_PATH: `${posix(bin)}${agePath}:/usr/local/bin:/usr/bin:/bin`,
    DUMPS:
      "postgres|sigmacv|||50\nmetabase_db|metabase|metabase|metabase|50\nplausible_db|plausible|postgres|plausible_db|50",
    MIN_SIZE_BYTES: "50",
  };
  const stored = (pattern: RegExp) =>
    readdirSync(backups)
      .filter((f) => pattern.test(f))
      .sort();
  return {
    root,
    bin,
    backups,
    ram,
    stored,
    backup: (extra: Record<string, string> = {}) =>
      runScript(join(scripts, "pg-backup.sh"), { ...env, ...extra }),
    verify: (extra: Record<string, string> = {}) =>
      runScript(join(scripts, "verify-backup.sh"), { ...env, ...extra }),
    clickhouse: (script: "backup" | "verify-backup", extra: Record<string, string> = {}) =>
      runScript(join(scripts, `clickhouse-${script}.sh`), { ...env, ...extra }),
    inRam: () =>
      (existsSync(ram) ? readdirSync(ram).filter((f) => !/^lock$|\.verified$/.test(f)) : []).sort(),
    dockerCalls: () =>
      existsSync(join(bin, "docker.calls")) ? readFileSync(join(bin, "docker.calls"), "utf8") : "",
    /** An older backup, dated `days` ago. */
    older(name: string, days: number, content: Buffer | string = "old") {
      const p = join(backups, name);
      writeFileSync(p, content);
      const t = new Date(Date.now() - days * 86_400_000);
      utimesSync(p, t, t);
      return p;
    },
  };
}

// A skip is silent, and CI is the one place these are guaranteed to run.
it.runIf(process.env.CI)("has a bash to run the scripts with on CI", () => {
  expect(bash).not.toBeNull();
});

describe.skipIf(bash === null)("pg-backup.sh stores encrypted backups only", () => {
  it("writes an encrypted file and the dump's own hash, and no plain dump anywhere", () => {
    const w = world();
    const { code, out } = w.backup();
    expect(out).toMatch(/summary: 3 database\(s\) backed up, 0 failed/);
    expect(code).toBe(0);
    expect(w.stored(/./).map((f) => f.replace(/\d{8}-\d{6}/, "T"))).toEqual([
      "metabase-T.sql.gz.age",
      "metabase-T.sql.gz.sha256",
      "plausible-T.sql.gz.age",
      "plausible-T.sql.gz.sha256",
      "sigmacv-T.sql.gz.age",
      "sigmacv-T.sql.gz.sha256",
    ]);
    // Every one is restored later the same night, so every one keeps its one-time key.
    expect(w.inRam().map((f) => f.replace(/\d{8}-\d{6}/, "T"))).toEqual(KEYS);
    const file = readFileSync(join(w.backups, w.stored(/^sigmacv.*age$/)[0]!));
    const dump = file.subarray(file.indexOf("---\n") + 4);
    expect(gunzipSync(dump).toString()).toBe(DUMP_SQL);
    expect(readFileSync(join(w.backups, w.stored(/^sigmacv.*sha256$/)[0]!), "utf8").trim()).toBe(
      createHash("sha256").update(dump).digest("hex"),
    );
    expect(file.toString("latin1")).toContain(MAINTAINER);
  });

  it.each([
    ["fail", /could not encrypt/],
    ["corrupt", /did not decrypt back to the same bytes/],
    ["owner-missing", /locked to 1 of 2 keys/],
  ])("keeps nothing and rotates nothing when encryption goes wrong (%s)", (mode, message) => {
    const w = world();
    w.older("sigmacv-old.sql.gz.age", 40);
    // A plain dump goes only once its encrypted copy is proven, so it must survive this.
    const plain = w.older("sigmacv-plain.sql.gz", 5, "the only copy");
    const { code, out } = w.backup({ FAKE_AGE_MODE: mode });
    expect(code).toBe(1);
    expect(out).toMatch(message);
    expect(w.stored(/./)).toEqual(["sigmacv-old.sql.gz.age", "sigmacv-plain.sql.gz"]);
    expect(readFileSync(plain, "utf8")).toBe("the only copy");
    expect(w.inRam()).toEqual([]);
  });

  it.each([
    ["no key", "", /found 0/],
    ["two keys", `${MAINTAINER}\n${MAINTAINER}`, /found 2/],
    ["a private key", "AGE-SECRET-KEY-1QQQ", /found 0/],
  ])("dumps nothing when the recipient file holds %s", (_, recipient, message) => {
    const w = world({ recipient });
    const { code, out } = w.backup();
    expect(code).toBe(1);
    expect(out).toMatch(message);
    expect(w.stored(/./)).toEqual([]);
  });

  // Reachable only where the script's own lookup finds no age (CI's runner is one).
  it.skipIf(bash === null || existsSync("/usr/bin/age"))("dumps nothing without age", () => {
    const w = world();
    rmSync(join(w.bin, "age"));
    const { code, out } = w.backup();
    expect(code).toBe(1);
    expect(out).toMatch(/age is not installed/);
    expect(w.stored(/./)).toEqual([]);
  });

  it("encrypts the plain backups an earlier version left, keeping their dates", () => {
    const w = world();
    const old = w.older("sigmacv-20261220-033001.sql.gz", 5, gzipSync("old dump"));
    const dated = statSync(old).mtimeMs;
    const { code, out } = w.backup();
    expect(code).toBe(0);
    expect(out).toMatch(/encrypted an older plain backup/);
    expect(existsSync(old)).toBe(false);
    expect(Math.abs(statSync(`${old}.age`).mtimeMs - dated)).toBeLessThan(2000);
    expect(w.stored(/\.gz$/)).toEqual([]);
    // The key that stays is the new dump's, not the old one's.
    expect(w.inRam()).toHaveLength(3);
    expect(w.inRam().join()).not.toContain("20261220");
  });

  it("deletes backups past 11 days, of a database whose new dump is good only", () => {
    const w = world();
    for (const db of ["sigmacv", "metabase", "plausible"]) {
      w.older(`${db}-a.sql.gz.age`, 11);
      w.older(`${db}-a.sql.gz.sha256`, 11);
      w.older(`${db}-a.sql.gz.age.partial`, 11); // a run that was cut off
      w.older(`${db}-b.sql.gz.age`, 10);
    }
    expect(w.backup().code).toBe(0);
    expect(w.stored(/-[ab]\./)).toEqual([
      "metabase-b.sql.gz.age",
      "plausible-b.sql.gz.age",
      "sigmacv-b.sql.gz.age",
    ]);

    const failing = world();
    failing.older("sigmacv-a.sql.gz.age", 40);
    expect(failing.backup({ DUMP_FAILS: "1" }).code).toBe(1);
    expect(failing.stored(/./)).toEqual(["sigmacv-a.sql.gz.age"]);
    expect(failing.inRam()).toEqual([]);
  });
});

function refusesEveryRun(w: ReturnType<typeof world>, env: Record<string, string>) {
  const { backup, verify, clickhouse } = w;
  const runs = {
    backup,
    verify,
    "ClickHouse backup": (e: Record<string, string>) => clickhouse("backup", e),
    "ClickHouse check": (e: Record<string, string>) => clickhouse("verify-backup", e),
  };
  for (const [name, run] of Object.entries(runs)) {
    const { code, out } = run(env);
    expect(code, name).toBe(1);
    expect(out, name).toMatch(/another backup or check still held/);
  }
}

describe.skipIf(bash === null)("one run at a time, nothing left in the clear", () => {
  it("gives up without a dump, or a dropped scratch database, when another run holds the lock", () => {
    const w = world();
    expect(w.backup().code).toBe(0);
    const before = w.stored(/./);
    refusesEveryRun(w, { FLOCK_BUSY: "1" });
    expect(w.stored(/./)).toEqual(before);
    expect(w.dockerCalls()).toBe("");
    expect(w.inRam()).toHaveLength(3); // the keys the other run may be using
  });

  // Linux only (CI, the server): Git Bash has no flock.
  it.runIf(process.platform === "linux")("waits for a lock another process really holds", () => {
    const w = world({ realFlock: true });
    mkdirSync(w.ram);
    const lock = join(w.ram, "lock");
    const holder = spawn("flock", [lock, "sleep", "60"], { detached: true, stdio: "ignore" });
    const isFree = () => {
      try {
        execFileSync("flock", ["-n", lock, "true"]);
        return true;
      } catch {
        return false;
      }
    };
    try {
      for (let i = 0; i < 100 && isFree(); i++) execFileSync("sleep", ["0.05"]);
      refusesEveryRun(w, { BACKUP_LOCK_WAIT: "1" });
      expect(w.stored(/./)).toEqual([]);
    } finally {
      process.kill(-holder.pid!);
    }
    execFileSync("flock", [lock, "true"]);
    expect(w.backup().code).toBe(0);
  });

  it("stops a run that hangs", () => {
    const w = world();
    const { code } = w.backup({ DUMP_HANGS: "1", BACKUP_TIMEOUT: "3" });
    expect(code).toBe(124); // timeout's own exit code
    expect(w.stored(/./)).toEqual([]);
    expect(w.inRam()).toEqual([]);
  });

  it("removes what a killed run left in RAM, and nothing else", () => {
    const w = world();
    mkdirSync(join(w.ram, "verify.abc123"), { recursive: true });
    mkdirSync(join(w.ram, ".clickhouse-staging-1"));
    writeFileSync(join(w.ram, "verify.abc123", "events.native"), "plain");
    writeFileSync(join(w.ram, "metabase-1.sql.gz"), "plain");
    writeFileSync(join(w.ram, "clickhouse-1.tar.gz.age.key"), "key");
    writeFileSync(join(w.ram, "not-ours.txt"), "someone else's");
    expect(w.backup().code).toBe(0);
    expect(w.inRam().map((f) => f.replace(/\d{8}-\d{6}/, "T"))).toEqual([
      "clickhouse-1.tar.gz.age.key",
      KEYS[0],
      "not-ours.txt",
      ...KEYS.slice(1),
    ]);
  });
});

describe.skipIf(bash === null)("the analytics backup (ClickHouse)", () => {
  it("is stored encrypted, encrypts older plain ones, and restores from the stored file", () => {
    const w = world();
    w.older("clickhouse-20261220-034001.tar.gz", 5, gzipSync("old"));
    w.older("clickhouse-a.tar.gz.age", 12);
    const made = w.clickhouse("backup");
    expect(made.out).toMatch(/backup written: .*clickhouse-.*\.tar\.gz\.age/);
    expect(made.code).toBe(0);
    expect(w.stored(/\.gz$/)).toEqual([]);
    expect(w.stored(/age$/)).toHaveLength(2);
    expect(w.inRam()).toHaveLength(1);

    const checked = w.clickhouse("verify-backup");
    expect(checked.out).toMatch(/^OK: .*\.tar\.gz\.age restores cleanly/m);
    expect(checked.code).toBe(0);
    expect(readFileSync(join(w.bin, "restored.native"), "utf8")).toBe(DUMP_SQL);
    expect(w.inRam()).toEqual([]);
  });

  it("keeps an older plain backup, and leaves nothing in RAM, when encryption fails", () => {
    const w = world();
    w.older("clickhouse-1.tar.gz", 5);
    expect(w.clickhouse("backup", { FAKE_AGE_MODE: "corrupt" }).code).toBe(1);
    expect(w.stored(/./)).toEqual(["clickhouse-1.tar.gz"]);
    expect(w.inRam()).toEqual([]);
  });
});

const SERVICES = [
  ["postgres", "sigmacv"],
  ["metabase_db", "metabase"],
  ["plausible_db", "plausible"],
] as const;

function restoresTheStoredFile(w: ReturnType<typeof world>) {
  expect(w.backup().code).toBe(0);
  const { code, out } = w.verify();
  for (const [service, db] of SERVICES) {
    expect(out).toMatch(new RegExp(`^OK: .*/${db}-.*\\.sql\\.gz\\.age restores cleanly`, "m"));
    // Each into its own container.
    expect(readFileSync(join(w.bin, `restored-${service}.sql`), "utf8")).toBe(DUMP_SQL);
  }
  expect(code).toBe(0);
  // From here on, nothing on the server opens that backup.
  expect(w.inRam()).toEqual([]);
  const again = w.verify();
  expect(again.out.match(/^OK: .* was already restored cleanly by an earlier run/gm)).toHaveLength(
    3,
  );
  expect(again.code).toBe(0);
}

describe.skipIf(bash === null)("verify-backup.sh restores what is stored", () => {
  it("restores the encrypted file, then drops its one-time key", () => {
    restoresTheStoredFile(world());
  });

  it.each(SERVICES)(
    "a dump in %s that does not restore fails, and the others are still checked",
    (service, db) => {
      const w = world();
      expect(w.backup().code).toBe(0);
      const { code, out } = w.verify({ RESTORE_ERROR: service });
      expect(code).toBe(1);
      expect(out).toMatch(new RegExp(`^FAIL\\[${db}\\]: restore produced 1 ERROR`, "m"));
      expect(out.match(/^OK: /gm)).toHaveLength(2);
      // Its key stays, to look at the failed file with; the others' are gone.
      expect(w.inRam()).toHaveLength(1);
      expect(w.inRam()[0]).toMatch(new RegExp(`^${db}-`));
      // No copy of the data is left in any of the three.
      for (const [s] of SERVICES) {
        const calls = w
          .dockerCalls()
          .split("\n")
          .filter((c) => c.includes(` ${s} `));
        expect(calls.at(-1)).toContain('DROP DATABASE IF EXISTS "restore_test"');
      }
    },
  );

  it.each([
    [
      "is missing from the copy",
      'restore_test -c SELECT count(*) FROM "report_card";=',
      /report_card: MISSING/,
    ],
    ["lost its rows", 'restore_test -c SELECT count(*) FROM "report_card";=1', /under 90% of live/],
    [
      "cannot be counted live",
      'metabase -c SELECT count(*) FROM "report_card";=',
      /report_card: could not count/,
    ],
  ])("fails when a table that matters %s", (_, counts, message) => {
    const w = world();
    expect(w.backup().code).toBe(0);
    const { code, out } = w.verify({ COUNTS_AS: counts });
    expect(code).toBe(1);
    expect(out).toMatch(message);
    expect(out).toMatch(/^FAIL\[metabase\]: 1 critical table/m);
  });

  it("can be run again after one database failed, until the next dump", () => {
    const w = world();
    expect(w.backup().code).toBe(0);
    expect(w.verify({ RESTORE_ERROR: "metabase_db" }).code).toBe(1);
    const again = w.verify();
    expect(again.out).toMatch(/^OK: .*metabase-.* restores cleanly/m);
    expect(again.code).toBe(0);
    expect(w.backup().code).toBe(0);
    expect(readdirSync(w.ram).filter((f) => f.endsWith(".verified"))).toEqual([]);
  });

  it("fails when no dump was made since the one an earlier night passed", () => {
    const w = world();
    expect(w.backup().code).toBe(0);
    expect(w.verify().code).toBe(0);
    const yesterday = new Date(Date.now() - 86_400_000); // inside the 36-hour limit
    for (const f of w.stored(/^metabase.*age$/))
      utimesSync(join(w.backups, f), yesterday, yesterday);
    const { code, out } = w.verify();
    expect(out).toMatch(/^FAIL\[metabase\]: no new dump since/m);
    expect(out.match(/^OK: /gm)).toHaveLength(2);
    expect(code).toBe(1);
  });

  it("fails without the key of a dump that no run has passed", () => {
    const w = world();
    expect(w.backup().code).toBe(0);
    rmSync(join(w.ram, w.inRam()[0]!));
    const { code, out } = w.verify();
    expect(code).toBe(1);
    expect(out).toMatch(/^FAIL\[metabase\]: no one-time key/m);
  });

  it("allows a row or two added since the dump, not an emptied table", () => {
    const count = (n: number) => `restore_test -c SELECT count(*) FROM "report_dashboard";=${n}`;
    const w = world();
    expect(w.backup().code).toBe(0);
    const emptied = w.verify({ COUNTS_AS: count(0) }); // of 7
    expect(emptied.out).toMatch(/report_dashboard: restored count is under 90%/);
    expect(emptied.code).toBe(1);
    expect(w.verify({ COUNTS_AS: count(5) }).code).toBe(0);
  });

  it("fails on a stored file that was damaged after the dump", () => {
    const w = world();
    expect(w.backup().code).toBe(0);
    const stored = join(w.backups, w.stored(/^sigmacv.*age$/)[0]!);
    writeFileSync(stored, readFileSync(stored).subarray(0, -20));
    expect(w.verify().code).toBe(1);
  });
});

describe.skipIf(bash === null || !bashFinds("age") || !bashFinds("age-keygen"))(
  "with the real age",
  () => {
    it("the maintainer's key opens the backup, and the nightly check restores it", () => {
      const keyDir = mkdtempSync(join(tmpdir(), "sigmacv-key-"));
      dirs.push(keyDir);
      const key = join(keyDir, "maintainer.txt");
      const tool = (name: "age" | "age-keygen", ...args: string[]) =>
        execFileSync(name, args, { stdio: ["ignore", "pipe", "ignore"] });
      tool("age-keygen", "-o", key);
      const recipient = tool("age-keygen", "-y", key).toString().trim();

      const w = world({ realAge: true, recipient });
      restoresTheStoredFile(w);
      const stored = join(w.backups, w.stored(/^sigmacv.*age$/)[0]!);
      expect(gunzipSync(tool("age", "-d", "-i", key, stored)).toString()).toBe(DUMP_SQL);
    }, 180_000);
  },
);
