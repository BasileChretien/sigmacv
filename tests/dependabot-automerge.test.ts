import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bash, runScript } from "./helpers/bashScript";
import {
  AUDIT_FIX_BRANCH,
  REQUIRED_CHECKS,
  REQUIRED_WORKFLOWS,
  RESTART_MESSAGE,
  autoMergeDecision,
  coupleDockerfile,
  moveDockerfile,
  pickNextToUpdate,
  pushNext,
  pushOnto,
  restartChecks,
  updateBranch,
} from "../scripts/dependabot-automerge.mjs";

/**
 * Which Dependabot PRs merge themselves (scripts/dependabot-automerge.mjs and the
 * two workflows that run it). In October 2026 five security PRs sat unmerged for
 * two weeks while production ran a vulnerable Next.js: nothing merged a
 * Dependabot PR, and each was red on the others' advisories. These tests pin the
 * rule and the wiring the automatic path depends on.
 */
const read = (rel: string): string =>
  readFileSync(join(__dirname, "..", rel), "utf8").replace(/\r\n/g, "\n");

describe("autoMergeDecision", () => {
  const npm = (updateType: string, dependencyNames: string) =>
    autoMergeDecision({ ecosystem: "npm_and_yarn", updateType, dependencyNames });

  it("merges npm patch and minor updates, grouped or single", () => {
    expect(npm("version-update:semver-patch", "zod").merge).toBe(true);
    expect(npm("version-update:semver-minor", "next, zod, fast-uri").merge).toBe(true);
  });

  it("merges GitHub Actions patch and minor updates", () => {
    const d = autoMergeDecision({
      ecosystem: "github_actions",
      updateType: "version-update:semver-minor",
      dependencyNames: "github/codeql-action",
    });
    expect(d).toEqual({ merge: true, reason: "semver-minor of github/codeql-action" });
  });

  it("merges npm and GitHub Actions majors: the required checks are the gate", () => {
    expect(npm("version-update:semver-major", "motion").merge).toBe(true);
    const actions = autoMergeDecision({
      ecosystem: "github_actions",
      updateType: "version-update:semver-major",
      dependencyNames: "actions/checkout",
    });
    expect(actions.merge).toBe(true);
  });

  const image = (level: string, dependencyNames: string, ecosystem = "docker_compose") =>
    autoMergeDecision({ ecosystem, updateType: `version-update:semver-${level}`, dependencyNames });

  it("merges patch and minor images, and leaves their majors for a person", () => {
    expect(image("minor", "curlimages/curl").merge).toBe(true);
    expect(image("patch", "node", "docker").merge).toBe(true);
    expect(image("major", "caddy").merge).toBe(false);
    expect(image("major", "node", "docker").merge).toBe(false);
  });

  it("never merges ClickHouse, whatever the level or the group", () => {
    const name = "clickhouse/clickhouse-server";
    for (const level of ["patch", "minor", "major"]) {
      expect(image(level, `curlimages/curl, ${name}`).merge, level).toBe(false);
    }
    expect(image("patch", name).reason).toBe(`${name} can be a data migration`);
  });

  it("merges a postgres release of the same major (16.16 to 16.17), never a major", () => {
    for (const name of ["postgres", "docker.io/library/postgres"]) {
      expect(image("minor", name).merge, name).toBe(true);
      expect(image("major", name).merge, name).toBe(false);
    }
  });

  it("merges a plausible patch only, which is what auto-deploy.sh deploys", () => {
    for (const name of ["plausible/community-edition", "ghcr.io/plausible/community-edition"]) {
      expect(image("patch", name).merge, name).toBe(true);
      expect(image("minor", name).merge, name).toBe(false);
    }
  });

  it("merges metabase releases, v0.63 to v0.64 included: auto-deploy.sh dumps the databases first", () => {
    expect(image("patch", "metabase/metabase").merge).toBe(true);
    expect(image("minor", "metabase/metabase").merge).toBe(true);
    expect(image("major", "metabase/metabase").merge).toBe(false);
  });

  it("refuses an ecosystem it does not know, inherited object keys included", () => {
    expect(image("patch", "x", "pip").merge).toBe(false);
    expect(image("patch", "x", "constructor").merge).toBe(false);
  });

  it("merges the playwright pair together, never one of them alone", () => {
    expect(npm("version-update:semver-minor", "playwright, @playwright/test").merge).toBe(true);
    expect(npm("version-update:semver-minor", "next, playwright, zod")).toEqual({
      merge: false,
      reason: "playwright must move with the other Playwright package",
    });
    expect(npm("version-update:semver-patch", "@playwright/test").merge).toBe(false);
  });

  it("merges nothing when the metadata is missing", () => {
    expect(autoMergeDecision({}).merge).toBe(false);
    expect(npm("", "zod").merge).toBe(false);
    expect(npm("version-update:semver-patch", " , ").merge).toBe(false);
  });
});

describe("coupleDockerfile", () => {
  const dockerfile = read("Dockerfile");

  it("moves the real Dockerfile's runtime tag and builder Node major, and nothing else", () => {
    const next = coupleDockerfile(dockerfile, "9.8.7", "99") as string;
    const changed = next.split("\n").filter((l, i) => l !== dockerfile.split("\n")[i]);
    expect(changed).toEqual([
      "FROM node:99-bookworm-slim AS builder",
      "FROM mcr.microsoft.com/playwright:v9.8.7-noble AS runner",
    ]);
  });

  it("answers null when it already matches", () => {
    const once = coupleDockerfile(dockerfile, "9.8.7", "99") as string;
    expect(coupleDockerfile(once, "9.8.7", "99")).toBeNull();
  });

  it("refuses a range, a bad Node major, and a Dockerfile it does not recognise", () => {
    expect(() => coupleDockerfile(dockerfile, "^9.8.7", "99")).toThrow("not an exact version");
    expect(() => coupleDockerfile(dockerfile, "9.8.7", "")).toThrow("not a Node major");
    expect(() => coupleDockerfile("FROM scratch\n", "9.8.7", "99")).toThrow("was not found");
  });
});

describe("pickNextToUpdate", () => {
  const passed = REQUIRED_CHECKS.map((name) => ({
    name,
    status: "COMPLETED",
    conclusion: "SUCCESS",
  }));
  const pr = (number: number, over: Record<string, unknown> = {}) => ({
    number,
    headRefName: `dependabot/npm_and_yarn/pr-${number}`,
    headRefOid: `sha${number}`,
    mergeStateStatus: "BEHIND",
    autoMergeRequest: { enabledAt: "2026-11-04T00:00:00Z" },
    statusCheckRollup: passed,
    createdAt: `2026-11-0${number}T00:00:00Z`,
    ...over,
  });

  const numbers = (next: { prs: Array<{ number: number }> }) => next.prs.map((p) => p.number);

  it("lists the armed PRs behind main oldest first, to try in that order", () => {
    const next = pickNextToUpdate([pr(3), pr(1), pr(2)]);
    expect(next.action).toBe("update");
    expect(numbers(next)).toEqual([1, 2, 3]);
    expect(next.reason).toBe("#1, #2, #3 behind main, oldest first");
  });

  it("waits while an armed PR's required checks run, so it does not update two at once", () => {
    const running = pr(2, {
      mergeStateStatus: "BLOCKED",
      statusCheckRollup: [{ name: REQUIRED_CHECKS[0], status: "IN_PROGRESS", conclusion: "" }],
    });
    expect(pickNextToUpdate([pr(1), running])).toEqual({
      action: "wait",
      reason: "#2 is running its checks",
      prs: [],
    });
    const pendingStatus = pr(3, {
      statusCheckRollup: [{ context: REQUIRED_CHECKS[1], state: "PENDING" }],
    });
    expect(pickNextToUpdate([pendingStatus]).action).toBe("wait");
  });

  it("ignores PRs that are not armed, not behind, or failing a required check", () => {
    const failing = pr(1, {
      statusCheckRollup: [{ name: REQUIRED_CHECKS[1], status: "COMPLETED", conclusion: "FAILURE" }],
    });
    const notArmed = pr(2, { autoMergeRequest: null });
    const clean = pr(3, { mergeStateStatus: "CLEAN" });
    expect(pickNextToUpdate([failing, notArmed, clean])).toEqual({
      action: "none",
      reason: "no armed PR is behind main",
      prs: [],
    });
  });

  it("restarts the checks of an armed PR left blocked with none on its head", () => {
    // An earlier update moved the branch, but its checks never started.
    const stranded = pr(2, { mergeStateStatus: "BLOCKED", statusCheckRollup: [] });
    const next = pickNextToUpdate([pr(1), stranded]);
    expect(next).toEqual({
      action: "restart",
      reason: "#2 carries no required check on its head",
      prs: [stranded],
    });
    // Checks that only miss the non-required ones do not count as stranded.
    const audited = pr(3, { mergeStateStatus: "BLOCKED", statusCheckRollup: passed });
    expect(pickNextToUpdate([audited]).action).toBe("none");
    // Nor does a PR that is not armed.
    const unarmed = pr(4, {
      mergeStateStatus: "BLOCKED",
      statusCheckRollup: [],
      autoMergeRequest: null,
    });
    expect(pickNextToUpdate([unarmed]).action).toBe("none");
  });

  it("does not let a non-required check (the Audit) hold a PR back or keep the train waiting", () => {
    const auditRed = pr(1, {
      statusCheckRollup: [
        ...passed,
        { name: "npm audit", status: "COMPLETED", conclusion: "FAILURE" },
        { context: "CodeRabbit", state: "PENDING" },
      ],
    });
    expect(numbers(pickNextToUpdate([auditRed]))).toEqual([1]);
  });

  it("sets a PR that refuses the push aside, so it does not hold the others back", () => {
    const stranded = pr(3, { mergeStateStatus: "BLOCKED", statusCheckRollup: [] });
    const tried: string[] = [];
    const push = (kind: string, refused: number[]) => (p: { number: number }) => {
      tried.push(`${kind} ${p.number}`);
      if (refused.includes(p.number)) throw new Error("no");
      return "0123456789";
    };
    const all = [pr(1), pr(2), stranded];
    expect(pushNext(all, { restart: push("restart", [3]), update: push("update", [1]) })).toBe(2);
    expect(tried).toEqual(["restart 3", "update 1", "update 2"]);
    expect(
      pushNext(all, { restart: push("restart", [3]), update: push("update", [1, 2]) }),
    ).toBeNull();
  });

  it("does nothing with no Dependabot PRs open", () => {
    expect(pickNextToUpdate([]).action).toBe("none");
  });
});

describe("what the train pushes", { timeout: 60_000 }, () => {
  const branch = "dependabot/npm_and_yarn/playwright-1";

  // None of the machine's git settings. Git for Windows turns on core.fsmonitor,
  // whose daemon outlives each command and keeps its output open: git then hangs.
  beforeAll(() => {
    vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
    vi.stubEnv("GIT_CONFIG_GLOBAL", "/dev/null");
  });
  afterAll(() => vi.unstubAllEnvs());

  /** A bare origin with main one commit ahead of the PR's branch, and the train's clone. */
  function setup(mainChange: Record<string, string> = { "other.txt": "main moved\n" }) {
    const root = mkdtempSync(join(tmpdir(), "sigmacv-train-"));
    const run = (cwd: string, ...args: string[]) =>
      execFileSync(
        "git",
        ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false"].concat(
          args,
        ),
        { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      ).trim();
    const origin = join(root, "origin.git");
    const dev = join(root, "dev");
    const clone = join(root, "clone");
    const commit = (files: Record<string, string>, message: string) => {
      for (const [name, text] of Object.entries(files)) writeFileSync(join(dev, name), text);
      run(dev, "add", "-A");
      run(dev, "commit", "-q", "-m", message);
      return run(dev, "rev-parse", "HEAD");
    };
    run(root, "init", "-q", "--bare", "-b", "main", origin);
    run(root, "clone", "-q", origin, dev);
    run(dev, "checkout", "-q", "-B", "main");
    commit({ "package.json": "{}\n", Dockerfile: read("Dockerfile") }, "base");
    run(dev, "push", "-q", "origin", "main");
    run(dev, "checkout", "-q", "-b", branch);
    const headRefOid = commit({ "package.json": '{ "bumped": true }\n' }, "bump");
    run(dev, "push", "-q", "origin", branch);
    run(dev, "checkout", "-q", "main");
    const main = commit(mainChange, "main moves");
    run(dev, "push", "-q", "origin", "main");
    run(root, "clone", "-q", origin, clone);
    return {
      clone,
      main,
      pr: { headRefName: branch, headRefOid },
      git: (...args: string[]) => run(origin, ...args),
      done: () => rmSync(root, { recursive: true, force: true }),
    };
  }

  it("merges main into the PR's branch, on top of its head", () => {
    const s = setup();
    try {
      const head = updateBranch(s.clone, s.pr);
      expect(s.git("rev-parse", branch)).toBe(head);
      expect(s.git("log", "-1", "--format=%P", branch)).toBe(`${s.pr.headRefOid} ${s.main}`);
      expect(s.git("rev-parse", "main")).toBe(s.main);
    } finally {
      s.done();
    }
  });

  it("leaves a conflicting PR as it was, and can still update the next one", () => {
    const s = setup({ "package.json": '{ "other": true }\n' });
    try {
      expect(() => updateBranch(s.clone, s.pr)).toThrow("it conflicts with main");
      expect(s.git("rev-parse", branch)).toBe(s.pr.headRefOid);
      expect(restartChecks(s.clone, s.pr)).toBe(s.git("rev-parse", branch));
    } finally {
      s.done();
    }
  });

  it("starts the checks with one empty commit, and does not try twice", () => {
    const s = setup();
    try {
      const headRefOid = restartChecks(s.clone, s.pr);
      expect(s.git("log", "-1", "--format=%s", branch)).toBe(RESTART_MESSAGE);
      expect(s.git("diff", "--name-only", s.pr.headRefOid, headRefOid)).toBe("");
      expect(() => restartChecks(s.clone, { ...s.pr, headRefOid })).toThrow("already restarted");
      expect(s.git("rev-parse", branch)).toBe(headRefOid);
    } finally {
      s.done();
    }
  });

  it("commits the Dockerfile, and nothing else, for a Playwright update", () => {
    const s = setup();
    try {
      const head = moveDockerfile(s.clone, s.pr, "9.8.7", "99");
      expect(s.git("diff", "--name-only", s.pr.headRefOid, head)).toBe("Dockerfile");
      expect(s.git("show", `${branch}:Dockerfile`)).toContain("/playwright:v9.8.7-noble AS runner");
    } finally {
      s.done();
    }
  });

  it("refuses main, and a branch that moved since it was listed", () => {
    const s = setup();
    try {
      const never = () => {
        throw new Error("must not get this far");
      };
      expect(() => pushOnto(s.clone, { headRefName: "main", headRefOid: s.main }, never)).toThrow(
        "never pushes to main",
      );
      expect(() => pushOnto(s.clone, { ...s.pr, headRefOid: s.main }, never)).toThrow(
        "moved since it was listed",
      );
    } finally {
      s.done();
    }
  });
});

describe("the wiring the automatic path depends on", () => {
  it("REQUIRED_CHECKS are the job names of the required workflows, in order", () => {
    const names = REQUIRED_WORKFLOWS.map((wf: string) => {
      const match = read(`.github/workflows/${wf}`).match(/^ {4}name: (.+)$/m);
      return match?.[1];
    });
    expect(names).toEqual(REQUIRED_CHECKS);
  });

  it("each required workflow runs on a pull request, with a read-only token and no secret", () => {
    for (const wf of REQUIRED_WORKFLOWS) {
      const yml = read(`.github/workflows/${wf}`);
      expect(yml, wf).toMatch(/^ {2}pull_request:$/m);
      expect(yml, wf).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(yml, wf).not.toContain("secrets.");
    }
  });

  it("security fixes come as one grouped npm PR", () => {
    const yml = read(".github/dependabot.yml");
    const npmEntry = yml.slice(
      yml.indexOf('package-ecosystem: "npm"'),
      yml.indexOf('package-ecosystem: "github-actions"'),
    );
    expect(npmEntry).toMatch(
      / {6}security:\n {8}applies-to: security-updates\n {8}patterns:\n {10}- "\*"/,
    );
  });

  it("the playwright pair has its own groups, and the others leave it out", () => {
    const yml = read(".github/dependabot.yml");
    const npmEntry = yml.slice(
      yml.indexOf('package-ecosystem: "npm"'),
      yml.indexOf('package-ecosystem: "github-actions"'),
    );
    const groups = npmEntry.split(/^ {6}(?=[a-z-]+:$)/m).slice(1);
    expect(groups.map((g) => g.split(":")[0])).toEqual([
      "security",
      "minor-and-patch",
      "playwright-security",
      "playwright",
    ]);
    const pair = /patterns:\n {10}- "playwright"\n {10}- "@playwright\/test"/;
    for (const group of groups.slice(0, 2))
      expect(group).toMatch(new RegExp(`exclude-${pair.source}`));
    for (const group of groups.slice(2))
      expect(group).toMatch(new RegExp(`^ {8}${pair.source}`, "m"));
  });

  it("plausible and metabase come alone, so one that may not merge holds no other image back", () => {
    expect(read(".github/dependabot.yml")).toMatch(
      /compose-minor-and-patch:\n(?: {8}#.*\n)* {8}exclude-patterns:\n {10}- "\*plausible\/community-edition"\n {10}- "metabase\/metabase"/,
    );
  });

  it("the required check builds the image when the Dockerfile changed", () => {
    const yml = read(".github/workflows/ci.yml");
    expect(yml).toContain("if: steps.images.outputs.Dockerfile == 'true'");
    expect(yml).toContain("docker build -t sigmacv-ci .");
  });

  it("the audit fix pushes the branch the train looks for, and leaves its checks to the train", () => {
    const yml = read(".github/workflows/audit-fix.yml");
    expect(yml).toContain(`BRANCH: ${AUDIT_FIX_BRANCH}\n`);
    expect(yml).not.toContain("gh workflow run");
  });

  describe("dependabot-auto-merge.yml", () => {
    const yml = read(".github/workflows/dependabot-auto-merge.yml");
    const decideJob = yml.slice(yml.indexOf("\n  decide:"), yml.indexOf("\n  arm:"));
    const armJob = yml.slice(yml.indexOf("\n  arm:"));

    it("decides in a read-only job, from the base branch's rule, only for Dependabot's PRs", () => {
      expect(decideJob).toContain("if: github.event.pull_request.user.login == 'dependabot[bot]'");
      expect(decideJob).toContain("ref: ${{ github.event.pull_request.base.sha }}");
      expect(decideJob).toContain("node scripts/dependabot-automerge.mjs decide");
      expect(decideJob).not.toContain("permissions:");
      expect(yml).toMatch(/^permissions:\n {2}contents: read$/m);
    });

    it("holds the write token in a job that runs no action code, only gh", () => {
      expect(armJob).toContain("needs: decide");
      expect(armJob).toContain("contents: write");
      expect(armJob).not.toMatch(/^\s*(- )?uses:/m);
    });

    it("arms a squash merge when the rule says so, and disarms otherwise", () => {
      expect(armJob).toContain("if: needs.decide.outputs.merge == 'true'");
      expect(armJob).toContain('gh pr merge --auto --squash "$PR_URL"');
      expect(armJob).toContain("if: needs.decide.outputs.merge != 'true'");
      expect(armJob).toContain('gh pr merge --disable-auto "$PR_URL"');
    });

    it("still runs when decide failed, so an earlier arming is removed, but not for other PRs", () => {
      expect(armJob).toContain("if: always() && needs.decide.result != 'skipped'");
    });

    describe.skipIf(bash === null)("the disarm step's script", () => {
      // The step's `run: |` block, as the runner would execute it.
      const lines = armJob.split("\n");
      const start = lines.findIndex((l) =>
        l.includes("Disarm auto-merge if this workflow armed it"),
      );
      const runAt = lines.findIndex((l, i) => i > start && l.trim() === "run: |");
      const body: string[] = [];
      for (const line of lines.slice(runAt + 1)) {
        if (!line.startsWith(" ".repeat(10))) break;
        body.push(line.slice(10));
      }

      const disarm = (login: string) => {
        const dir = mkdtempSync(join(tmpdir(), "sigmacv-disarm-"));
        try {
          writeFileSync(join(dir, "step.sh"), `${body.join("\n")}\n`);
          writeFileSync(
            join(dir, "gh"),
            [
              "#!/bin/sh",
              'if [ "$1 $2" = "pr view" ]; then printf "%s\\n" "$STUB_LOGIN"; exit 0; fi',
              `echo "$*" >> "${dir.replace(/\\/g, "/")}/gh.calls"`,
            ].join("\n"),
            { mode: 0o755 },
          );
          const pathKey =
            Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";
          const r = runScript(join(dir, "step.sh"), {
            [pathKey]: `${dir}${delimiter}${process.env[pathKey] ?? ""}`,
            STUB_LOGIN: login,
            PR_URL: "https://github.com/o/r/pull/1",
          });
          const calls = existsSync(join(dir, "gh.calls"))
            ? readFileSync(join(dir, "gh.calls"), "utf8").trim()
            : "";
          return { ...r, calls };
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      };

      it("found the script in the workflow", () => {
        expect(body.join("\n")).toContain("enabledBy.login");
      });

      it.each(["github-actions", "github-actions[bot]"])(
        "disarms an arming made by %s",
        (login) => {
          const r = disarm(login);
          expect(r.code).toBe(0);
          expect(r.calls).toBe("pr merge --disable-auto https://github.com/o/r/pull/1");
        },
      );

      it("leaves a person's arming alone, and does nothing when not armed", () => {
        const byPerson = disarm("BasileChretien");
        expect(byPerson.calls).toBe("");
        expect(byPerson.out).toContain("armed by BasileChretien; left as it is");
        const none = disarm("");
        expect(none.calls).toBe("");
        expect(none.out).toContain("not armed; nothing to do");
      });
    });
  });

  it("the train runs hourly and pushes with the deploy key, never the workflow token", () => {
    const yml = read(".github/workflows/dependabot-train.yml");
    expect(yml).toMatch(/cron: "\d+ \* \* \* \*"/);
    expect(yml).toContain("DEPLOY_KEY: ${{ secrets.UPDATE_TRAIN_DEPLOY_KEY }}");
    // The key does not expire, and an action's update merges before anyone reads it.
    expect(yml).not.toMatch(/^\s*(- )?uses:/m);
    expect(yml).toMatch(/environment:\n {6}name: update-train\n/);
    expect(yml).not.toMatch(/^\s+[a-z-]+: write\b/m);
    expect(yml).toContain("node scripts/dependabot-automerge.mjs train");
  });

  it("the workflows that hold a write token pin every action to a full commit SHA", () => {
    for (const wf of ["dependabot-auto-merge.yml", "audit-fix.yml"]) {
      const uses = [...read(`.github/workflows/${wf}`).matchAll(/uses: (\S+)/g)].map((m) => m[1]);
      expect(uses.length, wf).toBeGreaterThan(0);
      for (const ref of uses) expect(ref, `${wf}: ${ref}`).toMatch(/@[0-9a-f]{40}$/);
    }
  });
});

// Nothing on the server pulls a floating tag again: PostgreSQL and Caddy sat
// releases behind until they were pinned, which is what Dependabot can move.
describe("the compose images", () => {
  // Two numbers are a full PostgreSQL release; elsewhere they are a floating line.
  const exact = (image: string): boolean =>
    /(^|\/)postgres:\d+\.\d+(-|$)/.test(image) || /:v?\d+\.\d+\.\d+/.test(image);
  // The line Plausible names for its release; it moves only with Plausible.
  const EXCEPTIONS = [/^clickhouse\/clickhouse-server:/];

  it.each([
    ["caddy:2.11.9-alpine", true],
    ["postgres:16.16-alpine", true],
    ["caddy:2.11-alpine", false],
    ["ghcr.io/plausible/community-edition:v3.2", false],
    ["postgres:16-alpine", false],
    ["caddy:latest", false],
  ])("%s is an exact version: %s", (image, expected) => {
    expect(exact(image)).toBe(expected);
  });

  it.each(["docker-compose.yml", "docker-compose.prod.yml", "docker-compose.e2e.yml"])(
    "%s names an exact version for every image",
    (file) => {
      const images = [...read(file).matchAll(/^\s*image:\s*(\S+)/gm)].map((m) => m[1] as string);
      expect(images.length).toBeGreaterThan(0);
      expect(images.filter((i) => !exact(i) && !EXCEPTIONS.some((e) => e.test(i)))).toEqual([]);
    },
  );
});
