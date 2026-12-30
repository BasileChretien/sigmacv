import { expect, test, type Page } from "@playwright/test";
import { BASE_URL } from "./env";

/**
 * Framing, as a browser enforces it on a PRODUCTION build. The embed route
 * (`/p/<slug>/embed`) may be shown inside another website's page; nothing else
 * may. Only a production build can say so: the headers come from the route, from
 * next.config.ts and from how the two combine, and `next dev` is not the server
 * that ships.
 *
 * No database: a request without `section` is answered by the embed route's
 * notice before any lookup, and a malformed slug by the public page's notice,
 * which is what an iframe on a researcher's lab page would get for a link that
 * no longer works.
 *
 * The framing pages live at made-up origins and the app at another, all
 * fulfilled here (the app's requests are passed to the server under test with
 * its response headers kept): the embed allows https sites to frame it, and a
 * page on https may not frame an http URL.
 */

const APP = "https://app.e2e.test";
const HTTPS_HOST = "https://lab.e2e.test";
const HTTP_HOST = "http://plain.e2e.test";

/** Open a page at `host` that frames `path` of the app; collect what the console says. */
async function frame(page: Page, host: string, path: string): Promise<string[]> {
  const messages: string[] = [];
  page.on("console", (m) => messages.push(m.text()));
  await page.route(`${APP}/**`, async (route) => {
    const url = new URL(route.request().url());
    const response = await route.fetch({ url: `${BASE_URL}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
  await page.route(`${host}/`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><title>Lab</title><iframe id="f" src="${APP}${path}"></iframe>`,
    }),
  );
  await page.goto(`${host}/`);
  return messages;
}

const refused = (messages: string[]) => messages.some((m) => /Refused to (display|frame)/.test(m));

test("an https site can show the embed route", async ({ page }) => {
  const messages = await frame(page, HTTPS_HOST, "/p/x/embed");
  await expect(page.frameLocator("#f").locator("body")).toContainText(
    "This content is not available.",
  );
  expect(refused(messages)).toBe(false);
});

test("an http page cannot show the embed route", async ({ page }) => {
  const messages = await frame(page, HTTP_HOST, "/p/x/embed");
  await expect.poll(() => refused(messages)).toBe(true);
});

test("no other site can show a public CV page", async ({ page }) => {
  const messages = await frame(page, HTTPS_HOST, "/p/Not_A_Slug");
  await expect.poll(() => refused(messages)).toBe(true);
});

test("no other site can show the rest of SigmaCV", async ({ page }) => {
  const messages = await frame(page, HTTPS_HOST, "/about");
  await expect.poll(() => refused(messages)).toBe(true);
});

test("the headers that decide it", async ({ request }) => {
  const embed = await request.get(`${BASE_URL}/p/x/embed`);
  expect(embed.status()).toBe(404);
  expect(embed.headers()["x-frame-options"]).toBeUndefined();
  expect(embed.headers()["content-security-policy"]).toContain("frame-ancestors 'self' https:");

  for (const path of ["/about", "/p/Not_A_Slug", "/p/x/embedded"]) {
    const res = await request.get(`${BASE_URL}${path}`);
    expect(res.headers()["x-frame-options"], path).toBe("DENY");
  }
});
