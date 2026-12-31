import { db } from "../fixtures/db";
import { expect, test } from "../fixtures/auth";
import { togglePublish } from "../fixtures/editor";

test("the owner allows one website to show their publications, then stops", async ({
  page,
  context,
  authedUserId,
}) => {
  await page.goto("/cv");
  await togglePublish(page, true);

  // Off by default; turning it on opens it to no website.
  const toggle = page.getByTestId("embed-toggle");
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked({ timeout: 15_000 });
  const options = page.locator(".publish-embed-options");
  const link = options.locator("a[href*='/embed?section=publications']");
  const href = (await link.getAttribute("href"))!;
  const read = async () => {
    const anon = await context.browser()!.newContext();
    try {
      const res = await anon.request.get(new URL(href, page.url()).toString());
      return {
        status: res.status(),
        body: await res.text(),
        policy: res.headers()["content-security-policy"] ?? "",
      };
    } finally {
      await anon.close();
    }
  };
  expect((await read()).policy).toContain("frame-ancestors 'self';");

  // One website, pasted as a page's address.
  await options.locator("textarea").first().fill("https://www.example.org/staff/me");
  await options.getByRole("button").first().click();
  await expect(options.locator("textarea").first()).toHaveValue("https://www.example.org", {
    timeout: 15_000,
  });
  const row = await db.cv.findUnique({ where: { userId: authedUserId } });
  expect(row?.embedOrigins).toEqual(["https://www.example.org"]);
  const shown = await read();
  expect(shown.status).toBe(200);
  expect(shown.policy).toContain("frame-ancestors 'self' https://www.example.org;");
  expect(shown.body).toContain("Chrétien");
  await expect(page.getByTestId("embed-code")).toHaveValue(
    /^<iframe src="[^"]+section=publications"/,
  );

  await toggle.click();
  await expect(toggle).not.toBeChecked({ timeout: 15_000 });
  expect((await read()).status).toBe(404);
});
