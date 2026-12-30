import { describe, expect, it } from "vitest";
import { advisoriesByPackage, planOverrides } from "../scripts/audit-fix.mjs";

/**
 * scripts/audit-fix.mjs raises an `overrides` entry for an advisory in an indirect
 * dependency, which Dependabot never does. The case is December 2026's: mysql2 and
 * effect pinned by the Prisma CLI, with the Audit red until a person looked.
 */
const EFFECT = "GHSA-7589-6fvf-x4pw";
const via = (id: string) => ({ url: `https://github.com/advisories/${id}` });
const audit = (vulnerabilities: Record<string, unknown[]>) => ({
  vulnerabilities: Object.fromEntries(
    Object.entries(vulnerabilities).map(([name, v]) => [name, { via: v }]),
  ),
});
const lock = (versions: Record<string, string>) => ({
  packages: Object.fromEntries(Object.entries(versions).map(([p, version]) => [p, { version }])),
});
const advisory = (name: string, ...patched: Array<string | null>) => ({
  vulnerabilities: patched.map((first_patched_version) => ({
    package: { ecosystem: "npm", name },
    first_patched_version,
  })),
});
const plan = (over: Record<string, unknown>) =>
  planOverrides({
    audit: audit({ effect: [via(EFFECT)] }),
    lock: lock({ "node_modules/effect": "3.20.0" }),
    pkg: {},
    advisories: { [EFFECT]: advisory("effect", "3.22.1") },
    ...over,
  });

describe("advisoriesByPackage", () => {
  it("keeps the vulnerable package, not what only depends on it", () => {
    const report = audit({ effect: [via(EFFECT)], "@prisma/config": ["effect"] });
    expect(advisoriesByPackage(report)).toEqual({ effect: [EFFECT] });
    expect(advisoriesByPackage({})).toEqual({});
  });
});

describe("planOverrides", () => {
  it("overrides to the first patched version", () => {
    expect(plan({})).toEqual({ overrides: { effect: "^3.22.1" }, skipped: [] });
  });

  it("stays in the installed major, whichever the advisory lists first", () => {
    const advisories = { [EFFECT]: advisory("effect", "4.1.0", "3.22.1") };
    expect(plan({ advisories }).overrides).toEqual({ effect: "^3.22.1" });
  });

  it("covers every advisory on the package, comparing versions as numbers", () => {
    const other = "GHSA-aaaa-bbbb-cccc";
    const result = plan({
      audit: audit({ effect: [via(EFFECT), via(other)] }),
      advisories: { [EFFECT]: advisory("effect", "3.9.0"), [other]: advisory("effect", "3.22.1") },
    });
    expect(result.overrides).toEqual({ effect: "^3.22.1" });
  });

  it.each([
    ["no fix in the installed major", { advisories: { [EFFECT]: advisory("effect", "4.1.0") } }],
    ["no fix at all", { advisories: { [EFFECT]: advisory("effect", null) } }],
    [
      "a 0.x minor, which is breaking",
      {
        lock: lock({ "node_modules/effect": "0.3.0" }),
        advisories: { [EFFECT]: advisory("effect", "0.4.0") },
      },
    ],
    [
      "two majors installed",
      {
        lock: lock({
          "node_modules/effect": "3.20.0",
          "node_modules/a/node_modules/effect": "2.0.0",
        }),
      },
    ],
    ["a direct dependency", { pkg: { devDependencies: { effect: "^3.20.0" } } }],
  ])("leaves for a person: %s", (_label, over) => {
    const result = plan(over);
    expect(result.overrides).toEqual({});
    expect(result.skipped).toHaveLength(1);
  });
});
