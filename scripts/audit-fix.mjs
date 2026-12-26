#!/usr/bin/env node
/**
 * Fixes npm advisories Dependabot cannot, for .github/workflows/audit-fix.yml.
 *
 * Dependabot bumps what package.json names. A vulnerable package deep in the tree
 * whose parent pins it (mysql2 and effect inside the Prisma CLI, December 2026)
 * needs an `overrides` entry, which it never writes, so the Audit stayed red until
 * a person looked. This runs `npm audit fix`, then raises an override for what is
 * left, to the first patched version of the SAME major. It changes package.json
 * and package-lock.json only, installs nothing and runs no package's scripts.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const parts = (version) => version.split(/[.+-]/).slice(0, 3).map(Number);

/** The range `^` keeps to: the major, or the minor below 1.0. */
const line = (version) => {
  const [major, minor] = parts(version);
  return major === 0 ? `0.${minor}` : String(major);
};

function newest(versions) {
  return [...versions].sort((a, b) => {
    const [x, y] = [parts(a), parts(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  })[versions.length - 1];
}

/** The GHSA ids reported against each package itself, not against what depends on it. */
export function advisoriesByPackage(audit) {
  return Object.fromEntries(
    Object.entries(audit.vulnerabilities ?? {})
      .map(([name, v]) => [
        name,
        v.via
          .filter((via) => typeof via === "object")
          .map((via) => via.url?.match(/GHSA(?:-[a-z0-9]{4}){3}/)?.[0])
          .filter(Boolean),
      ])
      .filter(([, ids]) => ids.length > 0),
  );
}

/**
 * @param {{ audit: any, lock: any, pkg: any, advisories: Record<string, any> }} input
 *   `npm audit --json`, package-lock.json, package.json, and GitHub's global
 *   advisory for each GHSA id.
 * @returns {{ overrides: Record<string, string>, skipped: string[] }}
 */
export function planOverrides({ audit, lock, pkg, advisories }) {
  const overrides = {};
  const skipped = [];
  const direct = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const [name, ids] of Object.entries(advisoriesByPackage(audit))) {
    if (direct[name]) {
      skipped.push(`${name}: a direct dependency, which Dependabot updates`);
      continue;
    }
    const lines = new Set(
      Object.entries(lock.packages)
        .filter(([path]) => path.endsWith(`node_modules/${name}`))
        .map(([, entry]) => line(entry.version)),
    );
    if (lines.size !== 1) {
      skipped.push(`${name}: installed in ${lines.size} major versions`);
      continue;
    }
    const patched = ids.map((id) =>
      (advisories[id]?.vulnerabilities ?? [])
        .filter((v) => v.package.ecosystem === "npm" && v.package.name === name)
        .map((v) => v.first_patched_version)
        .find((version) => version && lines.has(line(version))),
    );
    if (patched.some((version) => !version)) {
      skipped.push(`${name}: no patched version in the installed major`);
      continue;
    }
    overrides[name] = `^${newest(patched)}`;
  }
  return { overrides, skipped };
}

/* v8 ignore start -- the runner: npm, the network and the files */
const NPM_FLAGS = ["--package-lock-only", "--ignore-scripts", "--no-fund"];
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

function npm(args) {
  return execFileSync("npm", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

/** npm audit and audit fix exit 1 while anything is left; only their output says more. */
function npmAllowingFindings(args) {
  try {
    return npm(args);
  } catch (error) {
    if (error.status === 1 && error.stdout) return error.stdout;
    throw error;
  }
}

function runAudit() {
  const audit = JSON.parse(npmAllowingFindings(["audit", "--package-lock-only", "--json"]));
  if (!audit.metadata) throw new Error(`npm audit gave no report: ${JSON.stringify(audit)}`);
  return audit;
}

async function fetchAdvisory(id) {
  const headers = process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {};
  const res = await fetch(`https://api.github.com/advisories/${id}`, { headers });
  if (!res.ok) throw new Error(`advisory ${id}: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const before = runAudit().metadata.vulnerabilities.total;
  if (before > 0) npmAllowingFindings(["audit", "fix", ...NPM_FLAGS]);
  let audit = before > 0 ? runAudit() : null;
  if (audit?.metadata.vulnerabilities.total) {
    const ids = [...new Set(Object.values(advisoriesByPackage(audit)).flat())];
    const advisories = Object.fromEntries(
      await Promise.all(ids.map(async (id) => [id, await fetchAdvisory(id)])),
    );
    const pkg = readJson("package.json");
    const plan = planOverrides({ audit, lock: readJson("package-lock.json"), pkg, advisories });
    for (const reason of plan.skipped) console.log(`::warning::not overridden: ${reason}`);
    if (Object.keys(plan.overrides).length > 0) {
      const next = { ...pkg, overrides: { ...pkg.overrides, ...plan.overrides } };
      writeFileSync("package.json", `${JSON.stringify(next, null, 2)}\n`);
      npm(["install", "--no-audit", ...NPM_FLAGS]);
      audit = runAudit();
    }
  }
  const after = audit?.metadata.vulnerabilities.total ?? 0;
  console.log(`npm audit: ${before} before, ${after} after`);
  if (after > 0) console.log(`::warning::${after} vulnerabilities still need a person`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `fixed=${after < before}\n`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
/* v8 ignore stop */
