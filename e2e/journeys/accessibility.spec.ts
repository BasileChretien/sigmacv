import type { Page } from "@playwright/test";
import { safeParseCanonicalCv, type CanonicalCv } from "../../src/lib/canonical/schema";
import { expectAccessible } from "../fixtures/axe";
import { expect, test } from "../fixtures/auth";
import { db } from "../fixtures/db";
import { openEditorPart, publicPageLink, togglePublish, type EditorPart } from "../fixtures/editor";
import { TEST_ORCID } from "../fixtures/seed";

/**
 * WCAG 2.1 A and AA, as far as axe can tell, on the four surfaces a researcher
 * and their readers meet: the home page, the no-login preview, the editor and
 * the published page. The app has a light and a dark palette, so each app
 * surface is checked in both; the published page has one.
 *
 * Every failure names the element. Fix it, or add an exception for that rule on
 * that element with the reason (see e2e/fixtures/axe.ts); never turn a rule off.
 */
test.describe.configure({ timeout: 180_000 });

const THEMES = ["light", "dark"] as const;

// Transitions would have axe measure half-faded text.
test.use({ contextOptions: { reducedMotion: "reduce" } });

async function storedCv(userId: string): Promise<CanonicalCv> {
  const row = await db.cv.findUnique({ where: { userId } });
  const parsed = safeParseCanonicalCv(row?.document);
  if (!parsed.success) throw new Error("the seeded CV does not parse");
  return parsed.data;
}

/** Open every closed `<details>` of an editor panel: what it hides, axe does not see. */
async function openAllDetails(page: Page, part: EditorPart): Promise<void> {
  await page.locator(`#cv-part-panel-${part}`).evaluate((panel) => {
    for (const d of panel.querySelectorAll("details")) d.open = true;
  });
}

/** Expand every collapsed section: a collapsed one has no rows in the page. */
async function expandAllSections(page: Page): Promise<void> {
  // Each click takes a toggle out of the set, so always click the first that is left.
  const collapsed = page.locator('.section-toggle[aria-expanded="false"]');
  for (let left = await collapsed.count(); left > 0; left--) {
    await collapsed.first().click();
    await expect(collapsed).toHaveCount(left - 1);
  }
  await expect(page.locator(".cv-item-row")).not.toHaveCount(0);
}

for (const theme of THEMES) {
  test.describe(`${theme} palette`, () => {
    test.use({ colorScheme: theme });

    test("home page", async ({ page }, testInfo) => {
      await page.goto("/");
      await expect(page.getByTestId("see-it-first")).toBeVisible();
      await expectAccessible(page, testInfo, { label: `home, ${theme}` });
    });

    test("no-login preview", async ({ page, browser, authedUserId }, testInfo) => {
      // The build asks some twenty public APIs, of which only OpenAlex has a local
      // stand-in. Its answer is given here instead: the seeded CV, as the stream
      // the page reads. Everything after that answer is the real page.
      const cv = await storedCv(authedUserId);
      await page.goto("/cv");
      const html = await page.evaluate(async (document) => {
        const res = await fetch("/api/cv/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ document }),
        });
        return ((await res.json()) as { html: string }).html;
      }, cv);

      const anon = await browser.newContext({ colorScheme: theme, reducedMotion: "reduce" });
      const anonPage = await anon.newPage();
      await anonPage.route("**/api/preview/build", (route) =>
        route.fulfill({
          contentType: "application/x-ndjson",
          body: `${JSON.stringify({
            type: "done",
            status: "ok",
            name: cv.owner.displayName,
            html,
            cv,
            sourceCounts: { openalex: 3 },
          })}\n`,
        }),
      );
      await anonPage.goto(`/preview/${TEST_ORCID}`);
      await expect(anonPage.getByTestId("preview-banner")).toBeVisible({ timeout: 60_000 });
      for (const part of ["profile", "design", "content"] as const) {
        await openEditorPart(anonPage, part);
        if (part === "content") await expandAllSections(anonPage);
        await openAllDetails(anonPage, part);
        await expectAccessible(anonPage, testInfo, { label: `preview: ${part}, ${theme}` });
      }
      await anon.close();
    });

    test("editor: every part and every menu", async ({ page, authedUserId }, testInfo) => {
      expect(authedUserId).toBeTruthy();
      await page.goto("/cv");
      await expect(page.frameLocator("iframe.cv-preview-frame").locator("body")).toContainText(
        "Chrétien",
      );

      await openEditorPart(page, "content");
      // One section of every kind the menu offers, so each kind's fields are checked.
      const add = page.locator(".add-section-row button");
      for (const name of await add.allTextContents()) {
        await page.getByRole("button", { name, exact: true }).click();
      }
      await expandAllSections(page);

      for (const part of ["profile", "design", "content", "openAccess"] as const) {
        await openEditorPart(page, part);
        await openAllDetails(page, part);
        await expectAccessible(page, testInfo, { label: `editor: ${part}, ${theme}` });
      }

      await togglePublish(page, true);
      await expectAccessible(page, testInfo, {
        label: `editor: Publish menu, ${theme}`,
        include: ".topbar",
      });
      await publicPageLink(page);
      await expectAccessible(page, testInfo, {
        label: `editor: Share menu, ${theme}`,
        include: ".topbar",
      });
      await page.locator(".account-trigger").click();
      await expect(page.locator(".account-panel")).toBeVisible();
      await expectAccessible(page, testInfo, {
        label: `editor: Account menu, ${theme}`,
        include: ".topbar",
      });
    });
  });
}

test("CV document in the editor's preview", async ({ page, browser, authedUserId }, testInfo) => {
  expect(authedUserId).toBeTruthy();
  await page.goto("/cv");
  const frame = page.locator("iframe.cv-preview-frame");
  await expect(frame.contentFrame().locator("body")).toContainText("Chrétien");
  // axe cannot run inside the frame (its sandbox allows no script), so the same
  // document is opened as a page of its own.
  const html = await frame.getAttribute("srcdoc");
  const context = await browser.newContext({ reducedMotion: "reduce" });
  const documentPage = await context.newPage();
  await documentPage.setContent(html ?? "");
  await expect(documentPage.locator("ol.cv-bib")).not.toHaveCount(0);
  await expectAccessible(documentPage, testInfo, { label: "CV document" });
  await context.close();
});

test("published public page", async ({ page, browser, authedUserId }, testInfo) => {
  await page.goto("/cv");
  await togglePublish(page, true);
  const row = await db.cv.findUnique({ where: { userId: authedUserId } });

  const anon = await browser.newContext({ reducedMotion: "reduce" });
  const anonPage = await anon.newPage();
  const res = await anonPage.goto(`/p/${row!.publicSlug}`);
  expect(res?.status()).toBe(200);
  await expect(anonPage.locator("body")).toContainText("Chrétien");
  await expectAccessible(anonPage, testInfo, { label: "public page" });
  await anon.close();
});
