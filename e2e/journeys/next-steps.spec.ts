import { expect, test } from "../fixtures/auth";

/**
 * A first visit ends in a finished document: the steps open the right places, and
 * the export both closes them and brings up the offer of a public page, which
 * used to wait behind every other message and so was hardly ever seen.
 */
test.describe.configure({ timeout: 180_000 });

test("first visit → the steps open Content and Design → an export brings the page offer", async ({
  page,
  authedUserId,
}) => {
  expect(authedUserId).toBeTruthy(); // activates the authed-session fixture
  await page.goto("/cv");
  const steps = page.locator(".next-steps");
  await expect(steps).toBeVisible({ timeout: 15_000 });

  await steps.getByRole("button", { name: "Open Design" }).click();
  await expect(page.locator("#cv-part-tab-design")).toBeFocused();
  await expect(page.locator("#cv-part-tab-design")).toHaveAttribute("aria-selected", "true");
  await steps.getByRole("button", { name: "See my entries" }).click();
  await expect(page.locator("#cv-part-tab-content")).toHaveAttribute("aria-selected", "true");

  await steps.getByRole("button", { name: "Go to download" }).click();
  await expect(page.locator(".export-btn")).toBeFocused();
  // A browser draws no focus ring after a mouse click: the ring is ours.
  await expect(page.locator(".export-split")).not.toHaveCSS("box-shadow", "none");
  await page.locator(".export-format").selectOption("latex");
  await Promise.all([page.waitForEvent("download"), page.locator(".export-btn").click()]);

  await expect(steps).toHaveCount(0);
  const offer = page.locator(".publish-nudge");
  await expect(offer).toBeVisible();
  await offer.getByRole("button", { name: "Not now" }).click();
  await expect(offer).toHaveCount(0);

  // Neither comes back.
  await page.reload();
  await expect(page.locator(".export-btn")).toBeVisible();
  await expect(steps).toHaveCount(0);
  await page.locator(".export-format").selectOption("latex");
  await Promise.all([page.waitForEvent("download"), page.locator(".export-btn").click()]);
  await expect(page.locator(".export-btn")).toBeEnabled();
  await expect(offer).toHaveCount(0);
});

test("on a phone the steps leave room for the editor and bring it back from the preview", async ({
  page,
  authedUserId,
}) => {
  expect(authedUserId).toBeTruthy();
  await page.setViewportSize({ width: 375, height: 667 });
  await page.goto("/cv");
  const steps = page.locator(".next-steps");
  await expect(steps).toBeVisible({ timeout: 15_000 });
  expect((await steps.boundingBox())?.height).toBeLessThan(210);

  await page.locator(".pane-tab").last().click();
  await expect(page.locator("#cv-part-tab-design")).toBeHidden();
  await steps.getByRole("button", { name: "Open Design" }).click();
  await expect(page.locator("#cv-part-tab-design")).toBeFocused();

  // Held sideways it is wider than the phone breakpoint, but lower than ever.
  await page.setViewportSize({ width: 844, height: 390 });
  expect((await steps.boundingBox())?.height).toBeLessThan(130);
});
