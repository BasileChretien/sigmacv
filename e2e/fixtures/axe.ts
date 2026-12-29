import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";

/**
 * Automated accessibility checks (axe-core) for the journeys.
 *
 * axe finds what a machine can decide: names, roles, contrast, structure. It does
 * not replace a keyboard or screen-reader pass. It also skips, without a word, a
 * frame whose sandbox allows no script, such as the CV preview.
 */

/** WCAG 2.1 levels A and AA: axe tags each success criterion with the version that introduced it. */
const WCAG_21_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

/**
 * One accepted violation: this rule, on elements this selector matches, for this
 * reason. Never a whole rule. An entry that no longer matches anything fails the
 * check, so a fixed problem takes its exception with it.
 */
export interface AxeException {
  rule: string;
  /** CSS selector of the offending element itself. */
  selector: string;
  reason: string;
}

interface CheckOptions {
  /** What is on screen, for the failure message ("editor: content, dark"). */
  label: string;
  /** Limit the check to this part of the page (default: all of it). */
  include?: string;
  exceptions?: readonly AxeException[];
}

type AxeViolation = Awaited<ReturnType<AxeBuilder["analyze"]>>["violations"][number];
type AxeNode = AxeViolation["nodes"][number];

function describeNode(node: AxeNode): string {
  const why = (node.failureSummary ?? "").split("\n").slice(1).join(" ").trim();
  return `    ${node.target.flat().join(" >> ")}\n      ${node.html.slice(0, 160)}\n      ${why}`;
}

/** Whether the node axe reported matches the exception's selector (main document only). */
async function matches(page: Page, node: AxeNode, selector: string): Promise<boolean> {
  const [target] = node.target;
  if (node.target.length !== 1 || typeof target !== "string") return false;
  return page
    .locator(target)
    .first()
    .evaluate((el, sel) => el.matches(sel), selector);
}

/** Fail, listing every offending element, when what is on screen breaks WCAG 2.1 A or AA. */
export async function expectAccessible(
  page: Page,
  testInfo: TestInfo,
  { label, include, exceptions = [] }: CheckOptions,
): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags(WCAG_21_AA);
  const results = await (include ? builder.include(include) : builder).analyze();
  await testInfo.attach(`axe: ${label}`, {
    body: JSON.stringify(
      { violations: results.violations, undecided: results.incomplete },
      null,
      2,
    ),
    contentType: "application/json",
  });
  // What axe could not decide (text over a gradient, mostly) does not fail the
  // check, but it is named in the report: someone has to look at it.
  for (const { id, nodes } of results.incomplete) {
    testInfo.annotations.push({
      type: `undecided in "${label}"`,
      description: `${id}: ${nodes.map((node) => node.target.flat().join(" >> ")).join(", ")}`,
    });
  }

  const used = new Set<AxeException>();
  const failures: string[] = [];
  for (const violation of results.violations) {
    const nodes: AxeNode[] = [];
    for (const node of violation.nodes) {
      let accepted: AxeException | undefined;
      for (const exception of exceptions) {
        if (exception.rule !== violation.id) continue;
        if (await matches(page, node, exception.selector)) accepted = exception;
      }
      if (accepted) used.add(accepted);
      else nodes.push(node);
    }
    if (nodes.length > 0) {
      failures.push(
        `  ${violation.id} (${violation.impact}): ${violation.help}\n${nodes.map(describeNode).join("\n")}`,
      );
    }
  }
  expect.soft(failures.join("\n"), `accessibility violations in "${label}"`).toBe("");
  expect
    .soft(
      exceptions.filter((e) => !used.has(e)).map((e) => `${e.rule} on ${e.selector}`),
      `exceptions that no longer match anything in "${label}": remove them`,
    )
    .toEqual([]);
}
