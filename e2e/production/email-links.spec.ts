import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { SERVER_ENV } from "./env";

// `next.config.ts` replaces a header the route sets itself, which only a served
// build shows. The token is not valid, so no database is needed.
for (const page of ["unsubscribe", "confirm"]) {
  test(`the ${page} link's page sends no referrer`, async ({ request }) => {
    const res = await request.get(`/api/email/${page}?token=not-a-token`);
    expect(res.status()).toBe(400);
    expect(res.headers()["referrer-policy"]).toBe("no-referrer");
    expect(res.headers()["x-frame-options"]).toBe("DENY");
  });
}

test("other pages keep the site-wide referrer policy", async ({ request }) => {
  const res = await request.get("/about");
  expect(res.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
});

test("the unsubscribe page asks, and its button posts to the same address", async ({ page }) => {
  // Signed as `unsubscribeToken.ts` signs it, with this server's own secret.
  const sig = createHmac("sha256", SERVER_ENV.AUTH_SECRET!).update("digest-unsubscribe:u1");
  const token = `${Buffer.from("u1").toString("base64url")}.${sig.digest("base64url")}`;
  const link = `/api/email/unsubscribe?token=${token}&lang=fr-FR`;

  const opened = await page.goto(link);
  expect(opened?.status()).toBe(200);
  await expect(page.getByText("Désactiver les alertes e-mail ?")).toBeVisible();

  // There is no database here, so the browser's request is answered by the test.
  await page.route("**/api/email/unsubscribe**", (route) => route.fulfill({ body: "posted" }));
  const posted = page.waitForRequest((r) => r.method() === "POST");
  await page.getByRole("button", { name: "Désactiver les alertes" }).click();
  expect(new URL((await posted).url()).search).toBe(new URL(link, "http://x").search);
});
