import { db } from "../fixtures/db";
import { expect, test } from "../fixtures/auth";
import { openEditorPart, saveCv } from "../fixtures/editor";

/**
 * Study 2026-0310: the person opens the research panel themself, takes part
 * (checkbox ① alone enables the button), then stops. A save is recorded only
 * between the two. Each act leaves a
 * ResearchConsentRecord beside the User fields, and stopping deletes the
 * research events. Needs RESEARCH_LOGGING_ENABLED=true on the test server
 * (playwright.config.ts sets it there and nowhere else).
 */
test.describe.configure({ timeout: 180_000 });

test("open the research panel → take part → stop taking part", async ({ page, authedUserId }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("sigmacv:coachmarkDismissed", "1");
  });
  await page.goto("/cv");

  // Nothing about the study shows by itself.
  await expect(page.getByTestId("research-panel")).toHaveCount(0);

  const hideFirstWork = async () => {
    await openEditorPart(page, "content");
    const expand = page.getByRole("button", { name: "Expand section" }).first();
    if (await expand.isVisible().catch(() => false)) await expand.click();
    const visible = page.locator(".cv-item-row").getByRole("button", { name: "Hide" });
    await visible.first().click();
    await saveCv(page);
  };
  const openPanel = async () => {
    await page.locator(".account-trigger").click();
    await page
      .locator(".account-panel")
      .getByRole("button", { name: "Research participation" })
      .click();
  };
  const loggedTypes = async () =>
    (await db.researchEvent.findMany({ where: { userId: authedUserId } })).map((e) => e.type);

  // The study is open on this server, yet a save records nothing without consent.
  await hideFirstWork();
  expect(await loggedTypes()).toEqual([]);

  // Opened from the account menu (the editor's foot link opens the same panel).
  await expect(page.locator(".research-entry")).toContainText("Research participation");
  await openPanel();
  const panel = page.getByTestId("research-panel");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Take part in a Nagoya University research study? (optional)");

  const takePart = panel.getByRole("button", { name: "Take part" });
  await expect(takePart).toBeDisabled();
  await expect(panel.getByTestId("research-agree")).not.toBeChecked();
  await expect(panel.getByTestId("research-secondary")).not.toBeChecked();
  await panel.getByTestId("research-agree").check();
  await expect(takePart).toBeEnabled();
  await takePart.click();

  const status = panel.getByTestId("research-status");
  await expect(status).toContainText("You have been taking part since", { timeout: 15_000 });
  // The document read, never the internal version integer.
  await expect(status).toContainText("Information sheet Version 1.0 (2026-06-05)");
  let user = await db.user.findUnique({ where: { id: authedUserId } });
  expect(user?.researchConsent).toBe(true);
  expect(user?.researchConsentVersion).toBe(2);
  let records = await db.researchConsentRecord.findMany({
    where: { userId: authedUserId },
    orderBy: { at: "asc" },
  });
  expect(
    records.map((r) => [r.action, r.version, r.locale, r.agreeRequired, r.secondaryUse]),
  ).toEqual([["grant", 2, "en-US", true, false]]);

  // A save is now recorded, and stopping must delete what it recorded.
  await panel.locator(".research-panel-close").click();
  await hideFirstWork();
  await expect
    .poll(loggedTypes, { timeout: 15_000 })
    .toEqual(expect.arrayContaining(["curation_correction", "composition_snapshot"]));
  await openPanel();

  await panel.getByRole("button", { name: "Stop taking part" }).click();
  await panel
    .getByRole("group", { name: "Stop taking part?" })
    .getByRole("button", {
      name: "Stop taking part",
    })
    .click();
  await expect(panel).toContainText("You have stopped taking part.", { timeout: 15_000 });
  await expect(panel.getByTestId("research-agree")).not.toBeChecked();

  user = await db.user.findUnique({ where: { id: authedUserId } });
  expect(user?.researchConsent).toBe(false);
  expect(user?.researchConsentAt).toBeNull();
  expect(await db.researchEvent.count({ where: { userId: authedUserId } })).toBe(0);
  records = await db.researchConsentRecord.findMany({
    where: { userId: authedUserId },
    orderBy: { at: "asc" },
  });
  expect(records.map((r) => [r.action, r.version])).toEqual([
    ["grant", 2],
    ["withdraw", 2],
  ]);

  // "Not now" just closes.
  await panel.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByTestId("research-panel")).toHaveCount(0);
});
