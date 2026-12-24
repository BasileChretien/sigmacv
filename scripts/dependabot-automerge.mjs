#!/usr/bin/env node
/**
 * Which Dependabot pull requests merge themselves, and how they get there.
 *
 * Two commands, one per workflow:
 *
 *   decide  (.github/workflows/dependabot-auto-merge.yml, on each Dependabot PR)
 *           reads the update's metadata from the environment and writes
 *           `merge=true|false` to $GITHUB_OUTPUT. The workflow then arms
 *           GitHub's auto-merge, which merges once the required checks pass,
 *           or disarms it.
 *
 *   train   (.github/workflows/dependabot-train.yml, hourly)
 *           merges main into ONE armed PR that has fallen behind it; or starts
 *           the checks of an armed PR that has none. First it completes the
 *           Playwright PR, whose Dockerfile tag Dependabot cannot move.
 *
 * What the train cannot fix waits for a person, with a warning in its log: a
 * conflict with main, and a required check that failed. Once the train has pushed
 * to a branch, Dependabot no longer rebases it.
 *
 * Why the train exists: main requires branches to be up to date, and auto-merge
 * never updates a branch. Dependabot rebases only on a conflict, so once one PR
 * merges, an armed PR with no conflict waits behind main forever.
 *
 * It pushes with git and a deploy key, never with the workflow token: a push made
 * with that token starts no usable check. Runs started by workflow_dispatch
 * instead pass on the commit, but GitHub does not count them for the PR.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const PATCH = "version-update:semver-patch";
const MINOR = "version-update:semver-minor";
const MAJOR = "version-update:semver-major";

/**
 * Dependabot's name for each ecosystem, and the updates that merge themselves in
 * it. The required checks are the gate, majors included. An image's major is not
 * something they can judge (its data and its configuration live on the server).
 */
export const AUTO_MERGE_UPDATE_TYPES = {
  npm_and_yarn: new Set([PATCH, MINOR, MAJOR]),
  github_actions: new Set([PATCH, MINOR, MAJOR]),
  docker: new Set([PATCH, MINOR]),
  docker_compose: new Set([PATCH, MINOR]),
};

/**
 * ClickHouse moves only with Plausible, and cannot be moved back. (Postgres does
 * merge within its major, 16.16 to 16.17: same data directory. Its majors are a
 * dump and restore, which dependabot.yml ignores and "major" below refuses.)
 */
const DATA_IMAGE = /(^|\/)clickhouse-server$/;

/**
 * Plausible pins its ClickHouse per release line, so only a patch is safe alone.
 * scripts/auto-deploy.sh deploys exactly that and holds the rest: merging more
 * than it deploys would block every later deploy.
 */
const PLAUSIBLE_IMAGE = /(^|\/)plausible\/community-edition$/;

/** One PR carries both, or neither merges: they must be the same version. */
export const PLAYWRIGHT_PAIR = ["playwright", "@playwright/test"];

/** The checks branch protection requires on main (ci.yml and e2e.yml job names). */
export const REQUIRED_CHECKS = ["Format · Typecheck · Test · Build", "Playwright journeys"];

/** The branch .github/workflows/audit-fix.yml opens its PR from. */
export const AUDIT_FIX_BRANCH = "auto/audit-fix";

/** The workflows that produce REQUIRED_CHECKS, one each and in the same order. */
export const REQUIRED_WORKFLOWS = ["ci.yml", "e2e.yml"];

/**
 * @param {{ ecosystem?: string, updateType?: string, dependencyNames?: string }} update
 *   fetch-metadata's `package-ecosystem`, `update-type` (the highest in a group)
 *   and `dependency-names` (comma-separated).
 * @returns {{ merge: boolean, reason: string }}
 */
export function autoMergeDecision({ ecosystem = "", updateType = "", dependencyNames = "" }) {
  const allowed = Object.hasOwn(AUTO_MERGE_UPDATE_TYPES, ecosystem)
    ? AUTO_MERGE_UPDATE_TYPES[ecosystem]
    : null;
  if (!allowed) return { merge: false, reason: `ecosystem "${ecosystem}" is merged by hand` };
  if (!allowed.has(updateType)) {
    return { merge: false, reason: `${ecosystem} update type "${updateType}" is merged by hand` };
  }
  const names = dependencyNames
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  if (names.length === 0) return { merge: false, reason: "no dependency names in the metadata" };
  const data = names.filter((name) => DATA_IMAGE.test(name));
  if (data.length > 0) {
    return { merge: false, reason: `${data.join(", ")} can be a data migration` };
  }
  if (updateType !== PATCH && names.some((name) => PLAUSIBLE_IMAGE.test(name))) {
    return { merge: false, reason: "plausible beyond a patch can need another ClickHouse" };
  }
  const pair = PLAYWRIGHT_PAIR.filter((name) => names.includes(name));
  if (pair.length === 1) {
    return { merge: false, reason: `${pair[0]} must move with the other Playwright package` };
  }
  return {
    merge: true,
    reason: `${updateType.replace("version-update:", "")} of ${names.join(", ")}`,
  };
}

/**
 * The Dockerfile with its Playwright runtime image at `version` and its builder on
 * the Node major that image ships, or null when it already is.
 *
 * @param {string} dockerfile
 * @param {string} version
 * @param {string} nodeMajor
 */
export function coupleDockerfile(dockerfile, version, nodeMajor) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`not an exact version: "${version}"`);
  if (!/^\d+$/.test(nodeMajor)) throw new Error(`not a Node major: "${nodeMajor}"`);
  const runner = /^(FROM mcr\.microsoft\.com\/playwright:v)\d+\.\d+\.\d+(-\S+ AS runner)$/m;
  const builder = /^(FROM node:)\d+(-\S+ AS builder)$/m;
  if (!runner.test(dockerfile) || !builder.test(dockerfile)) {
    throw new Error("the Dockerfile's builder or runner FROM line was not found");
  }
  const next = dockerfile
    .replace(runner, (_, a, b) => `${a}${version}${b}`)
    .replace(builder, (_, a, b) => `${a}${nodeMajor}${b}`);
  return next === dockerfile ? null : next;
}

const FAILED = new Set([
  "FAILURE",
  "ERROR",
  "TIMED_OUT",
  "CANCELLED",
  "STARTUP_FAILURE",
  "ACTION_REQUIRED",
]);

/** The rollup entries for the required checks: CheckRun has `name`, StatusContext has `context`. */
function requiredEntries(pr) {
  return (pr.statusCheckRollup ?? []).filter((c) => REQUIRED_CHECKS.includes(c.name ?? c.context));
}

function isPending(entry) {
  if (entry.status !== undefined) return entry.status !== "COMPLETED";
  return entry.state === "PENDING" || entry.state === "EXPECTED";
}

function isFailed(entry) {
  return FAILED.has(entry.conclusion ?? entry.state ?? "");
}

const byAge = (a, b) => String(a.createdAt).localeCompare(String(b.createdAt));

/**
 * What the train does this hour, from `gh pr list --json` rows of open Dependabot
 * PRs. Only PRs with auto-merge armed count, oldest first.
 *
 *   wait      an armed PR's required checks are running. One PR at a time, since
 *             a merge would put any PR updated now behind main again.
 *   restart   an armed PR is blocked and its head carries no required check at
 *             all: the workflow token pushed it, as audit-fix.yml does.
 *   update    armed PRs behind main, in the order to try them: one can conflict
 *             with main, and the train then moves on to the next.
 *   none      nothing to do.
 *
 * @param {Array<Record<string, any>>} prs
 * @returns {{ action: "none" | "wait" | "restart" | "update", reason: string,
 *   prs: Array<{ number: number, headRefName: string, headRefOid: string }> }}
 */
export function pickNextToUpdate(prs) {
  const armed = prs.filter((pr) => pr.autoMergeRequest).sort(byAge);
  const running = armed.find((pr) => requiredEntries(pr).some(isPending));
  if (running) {
    return { action: "wait", reason: `#${running.number} is running its checks`, prs: [] };
  }
  const unchecked = armed.find(
    (pr) => pr.mergeStateStatus === "BLOCKED" && requiredEntries(pr).length === 0,
  );
  if (unchecked) {
    return {
      action: "restart",
      reason: `#${unchecked.number} carries no required check on its head`,
      prs: [unchecked],
    };
  }
  const behind = armed
    .filter((pr) => pr.mergeStateStatus === "BEHIND")
    .filter((pr) => !requiredEntries(pr).some(isFailed));
  if (behind.length === 0) return { action: "none", reason: "no armed PR is behind main", prs: [] };
  return {
    action: "update",
    reason: `${behind.map((pr) => `#${pr.number}`).join(", ")} behind main, oldest first`,
    prs: behind,
  };
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

const BOT = [
  ...["-c", "user.name=github-actions[bot]"],
  ...["-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"],
];

/** The empty commit that starts a PR's checks. Its subject tells the next run it was tried. */
export const RESTART_MESSAGE = "ci: start the required checks";

/**
 * Checks out the PR's head in `cwd`, lets `change` commit on top of it, and pushes.
 * Refuses when the branch is no longer at the commit the decision was made on, and
 * never forces: a push that lost a race fails.
 *
 * @param {string} cwd  a full clone whose `origin` is the repository
 * @param {{ headRefName: string, headRefOid: string }} pr
 * @param {(git: (...args: string[]) => string) => void} change
 * @returns {string} the new head
 */
export function pushOnto(cwd, { headRefName, headRefOid }, change) {
  // The key may be able to push past main's protection, and main deploys itself.
  if (headRefName === "main") throw new Error("the train never pushes to main");
  const git = (...args) =>
    execFileSync("git", [...BOT, ...args], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim();
  git("fetch", "--quiet", "origin", "+refs/heads/main:refs/remotes/origin/main");
  git("fetch", "--quiet", "origin", `refs/heads/${headRefName}`);
  if (git("rev-parse", "FETCH_HEAD") !== headRefOid) {
    throw new Error(`${headRefName} moved since it was listed`);
  }
  git("checkout", "--quiet", "--force", "--detach", headRefOid);
  change(git);
  git("push", "--quiet", "origin", `HEAD:refs/heads/${headRefName}`);
  return git("rev-parse", "HEAD");
}

/** Merges main into the PR's branch. Throws on a conflict, leaving the clone clean. */
export function updateBranch(cwd, pr) {
  return pushOnto(cwd, pr, (git) => {
    try {
      git("merge", "--quiet", "--no-ff", "-m", `Merge main into ${pr.headRefName}`, "origin/main");
    } catch {
      git("reset", "--quiet", "--hard", pr.headRefOid);
      throw new Error("it conflicts with main");
    }
  });
}

/** Starts the checks of a PR whose head has none, once: an empty commit, pushed with the key. */
export function restartChecks(cwd, pr) {
  return pushOnto(cwd, pr, (git) => {
    if (git("log", "-1", "--format=%s") === RESTART_MESSAGE) {
      throw new Error("its checks were already restarted and did not start");
    }
    git("commit", "--quiet", "--allow-empty", "-m", RESTART_MESSAGE);
  });
}

function decide() {
  const decision = autoMergeDecision({
    ecosystem: process.env.ECOSYSTEM,
    updateType: process.env.UPDATE_TYPE,
    dependencyNames: process.env.DEPENDENCIES,
  });
  console.log(`${decision.merge ? "auto-merge" : "leave for a person"}: ${decision.reason}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `merge=${decision.merge}\n`);
  }
}

const REGISTRY = "https://mcr.microsoft.com/v2/playwright";
const MANIFESTS = [
  "application/vnd.oci.image.index.v1+json",
  "application/vnd.oci.image.manifest.v1+json",
  "application/vnd.docker.distribution.manifest.list.v2+json",
  "application/vnd.docker.distribution.manifest.v2+json",
].join(",");

async function registryJson(path) {
  const res = await fetch(`${REGISTRY}/${path}`, { headers: { accept: MANIFESTS } });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** The Node major the runtime image was built with, from its build history. */
async function playwrightNodeMajor(version) {
  const index = await registryJson(`manifests/v${version}-noble`);
  const amd64 = index.manifests?.find((m) => m.platform?.architecture === "amd64");
  if (!amd64) throw new Error(`no amd64 image for v${version}`);
  const manifest = await registryJson(`manifests/${amd64.digest}`);
  const config = JSON.stringify(await registryJson(`blobs/${manifest.config.digest}`));
  const major = config.match(/NODE_VERSION=(\d+)/)?.[1];
  if (!major) throw new Error(`v${version} does not say which Node it ships`);
  return major;
}

/**
 * Dependabot cannot touch the Dockerfile from an npm PR, so its Playwright PR is
 * red until the image tag follows. Commits that to its branch, which starts the
 * checks again. True when it did.
 */
async function couplePlaywright(cwd, repo, prs) {
  const pr = prs.find(
    (p) => p.autoMergeRequest && p.headRefName.startsWith("dependabot/npm_and_yarn/playwright"),
  );
  if (!pr) return false;
  const file = (path) =>
    Buffer.from(
      JSON.parse(gh(["api", `repos/${repo}/contents/${path}?ref=${pr.headRefOid}`])).content,
      "base64",
    ).toString("utf8");
  const version = JSON.parse(file("package.json")).dependencies.playwright;
  if (file("Dockerfile").includes(`/playwright:v${version}-`)) return false;
  moveDockerfile(cwd, pr, version, await playwrightNodeMajor(version));
  console.log(`#${pr.number}: Dockerfile moved to Playwright v${version}`);
  return true;
}

/** Commits the Dockerfile that goes with a Playwright version to the PR's branch. */
export function moveDockerfile(cwd, pr, version, nodeMajor) {
  return pushOnto(cwd, pr, (git) => {
    const path = join(cwd, "Dockerfile");
    const next = coupleDockerfile(readFileSync(path, "utf8"), version, nodeMajor);
    if (!next) throw new Error("the Dockerfile already matches");
    writeFileSync(path, next);
    const message = `chore(deps): move the Playwright runtime image to v${version}`;
    git("commit", "--quiet", "-m", message, "--", "Dockerfile");
  });
}

/** Open PRs by Dependabot, and the Audit fix workflow's own. */
function listPrs(repo, fields) {
  const list = (...filter) =>
    JSON.parse(
      gh([
        ...["pr", "list", "--repo", repo, "--state", "open", "--limit", "50"],
        ...["--json", fields],
        ...filter,
      ]),
    );
  return [
    ...list("--author", "app/dependabot"),
    ...list("--author", "app/github-actions", "--head", AUDIT_FIX_BRANCH),
  ];
}

/**
 * Pushes to the first PR that accepts it. One that refuses is set aside and the
 * choice made again without it, so it cannot hold the others back.
 *
 * @param {Array<Record<string, any>>} prs
 * @param {Record<"update" | "restart", (pr: any) => string>} push  returns the new head
 * @returns {number | null} the PR pushed to
 */
export function pushNext(prs, push) {
  let left = prs;
  for (;;) {
    const next = pickNextToUpdate(left);
    console.log(`${next.action}: ${next.reason}`);
    if (next.action !== "update" && next.action !== "restart") return null;
    const [pr] = next.prs;
    try {
      console.log(`#${pr.number} is now at ${push[next.action](pr).slice(0, 7)}; its checks start`);
      return pr.number;
    } catch (error) {
      // A warning, not a failure: a conflict lasts until a person acts, and a red
      // run every hour would only bury it. The PR stays open for a person.
      console.log(`::warning::#${pr.number} was not pushed to (${error.message})`);
      left = left.filter((other) => other !== pr);
    }
  }
}

async function train() {
  const repo = process.env.REPO;
  if (!repo) throw new Error("REPO (owner/name) is not set");
  const cwd = process.cwd();
  const fields =
    "number,headRefName,headRefOid,mergeStateStatus,autoMergeRequest,statusCheckRollup,createdAt";
  const prs = listPrs(repo, fields);
  try {
    if (await couplePlaywright(cwd, repo, prs)) return;
  } catch (error) {
    console.log(`::warning::the Playwright PR was not completed (${error.message})`);
  }
  pushNext(prs, {
    update: (pr) => updateBranch(cwd, pr),
    restart: (pr) => restartChecks(cwd, pr),
  });
}

/* v8 ignore next 9 -- CLI entry point; the pure functions above are what the tests cover */
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const command = process.argv[2];
  if (command === "decide") decide();
  else if (command === "train") await train();
  else {
    console.error("usage: dependabot-automerge.mjs decide|train");
    process.exit(2);
  }
}
