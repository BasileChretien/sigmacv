import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET, HEAD } from "@/app/api/health/route";
import { bash, runScript } from "./helpers/bashScript";

/**
 * Guards the zero-downtime-redeploy wiring. The pieces only work together:
 * the `/api/health` endpoint must exist and answer 200, both compose files must
 * probe it, and Caddy must health-check it AND hold requests during a swap
 * (`lb_try_duration`). If any half is dropped, a redeploy silently goes back to
 * 502ing visitors mid-deploy — invisible until someone hits it at the wrong
 * moment (which is exactly how this started). So assert the contract here.
 */
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string): string => readFileSync(join(repoRoot, rel), "utf8");

describe("/api/health endpoint", () => {
  it("GET returns 200 with a JSON ok body (dependency-free liveness)", async () => {
    const res = GET();
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({ status: "ok" });
  });

  it("HEAD returns 200 with no body (some probes use HEAD)", () => {
    const res = HEAD();
    expect(res.status).toBe(200);
  });
});

describe("Docker healthchecks probe /api/health", () => {
  for (const file of ["docker-compose.yml", "docker-compose.prod.yml"]) {
    it(`${file} app service has a healthcheck hitting /api/health`, () => {
      const yml = read(file);
      expect(yml).toContain("healthcheck:");
      expect(yml).toContain("/api/health");
    });
  }
});

describe("Caddy holds requests during a redeploy", () => {
  const caddy = read("Caddyfile");
  it("actively health-checks the app on /api/health", () => {
    expect(caddy).toContain("health_uri /api/health");
  });
  it("retries requests during the swap instead of 502ing (lb_try_duration)", () => {
    expect(caddy).toMatch(/lb_try_duration\s+\d+s/);
  });
});

describe("scripts/deploy.sh builds before swapping", () => {
  const script = read("scripts/deploy.sh");
  // Comments aside — the header explains what it replaces, `up -d --build`
  // included, so assert against the executable lines only.
  const commands = script
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");

  it("builds the new image before recreating the container", () => {
    const build = commands.indexOf("build app");
    const up = commands.indexOf("up -d");
    expect(build).toBeGreaterThan(-1);
    expect(up).toBeGreaterThan(build);
  });
  it("does not run the downtime-causing `up -d --build`", () => {
    expect(commands).not.toContain("up -d --build");
  });
});

/**
 * Caddy is the only way in, so a deploy that replaces its container (an image
 * bump, a new variable) does take the site down for a few seconds. The last line
 * of the script is what people read, so it must not claim otherwise. This runs
 * the real script, with shell functions standing in for docker, git and flock.
 */
describe.skipIf(bash === null)("scripts/deploy.sh says whether the site stayed up", () => {
  // Warnings go to stderr, which runScript drops from a run that succeeds.
  const STAND_INS = `
exec 2>&1
git() { [ "$1" != rev-parse ] || echo abc123; }
flock() { :; }
sleep() { :; }
docker() {
  case "$*" in
    "compose ps -q caddy") cat caddy.id ;;
    "compose ps -q app") echo app-1 ;;
    inspect*) echo "\${APP_HEALTH:-healthy}" ;;
    "compose up -d") [ -z "\${SWAP_REPLACES_CADDY:-}" ] || echo caddy-2 >caddy.id ;;
    *"caddy reload"*) [ -z "\${RELOAD_FAILS:-}" ] ;;
    "compose up -d --force-recreate caddy") echo caddy-3 >caddy.id ;;
  esac
}
`;

  const deploy = (
    env: Record<string, string>,
    caddyId = "caddy-1\n",
  ): { code: number; out: string } => {
    const root = mkdtempSync(join(tmpdir(), "sigmacv-deploy-"));
    try {
      mkdirSync(join(root, "scripts"));
      copyFileSync(join(repoRoot, "scripts", "deploy.sh"), join(root, "scripts", "deploy.sh"));
      writeFileSync(join(root, "caddy.id"), caddyId);
      writeFileSync(join(root, "stand-ins.sh"), STAND_INS);
      return runScript(join(root, "scripts", "deploy.sh"), {
        BASH_ENV: join(root, "stand-ins.sh"),
        ...env,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  it("says so when Caddy kept running", () => {
    const { code, out } = deploy({});
    expect(code, out).toBe(0);
    expect(out).toContain("the site stayed up throughout");
  });

  it.each([
    ["the swap replaced Caddy", { SWAP_REPLACES_CADDY: "1" }],
    ["a failed reload replaced Caddy", { RELOAD_FAILS: "1" }],
  ])("does not when %s", (_, env) => {
    const { code, out } = deploy(env);
    expect(code, out).toBe(0);
    expect(out).not.toContain("stayed up");
    expect(out).toContain("Caddy was restarted");
  });

  it("says Caddy was down before, not restarted, when the deploy started it", () => {
    const { code, out } = deploy({ SWAP_REPLACES_CADDY: "1" }, "");
    expect(code, out).toBe(0);
    expect(out).not.toMatch(/stayed up|was restarted/);
    expect(out).toContain("Caddy was not running before this deploy");
  });

  it("warns when Caddy is not running at the end", () => {
    const { code, out } = deploy({}, "");
    expect(code, out).toBe(0);
    expect(out).not.toMatch(/stayed up|was restarted|✅/);
    expect(out).toContain("Caddy is not running");
  });

  it.each(["unhealthy", "starting"])("warns when the app is still %s after the wait", (health) => {
    const { code, out } = deploy({ APP_HEALTH: health });
    expect(code, out).toBe(0);
    expect(out).not.toMatch(/stayed up|✅/);
    expect(out).toContain(`the app reports "${health}"`);
  });
});
