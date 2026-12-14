import { expect, type Page, test } from "@playwright/test";

import { HOSTED_WEIGHTS } from "../hosts.ts";
import { AULA_VOICE_WEIGHTS } from "../../aula-narration/src/aula-voice.ts";

// The page's download of aula-voice's weight file from its host (#1530): one try, with no retry
// and no fallback. Every other test downloads the real file from the real host; these two break
// the download on purpose. A body with another SHA-256 and a request that fails each stop the app
// with the error screen, which names the URL of the file, and the page keeps no copy.

/** The error screen of `page`, with `message` in it. */
async function errorScreen(page: Page, message: string): Promise<void> {
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 2 * 60_000 });
  await expect(screen).toContainText(message);
  await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
}

/** The bytes of the page's kept copy of the weight file (0 when there is none). */
const kept = (page: Page): Promise<number> =>
  page.evaluate(async (url) => {
    if (!window.caches) return 0;
    const copy = await (await caches.open("aula-assets")).match(url);
    return copy ? (await copy.arrayBuffer()).byteLength : 0;
  }, HOSTED_WEIGHTS);

test("a weight file with another SHA-256 stops the app with the error screen, which names its URL, and is not kept", async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route(HOSTED_WEIGHTS, async (route) => {
    asked.push(route.request().url());
    await route.fulfill({
      status: 200,
      headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "application/octet-stream" },
      body: Buffer.alloc(AULA_VOICE_WEIGHTS.bytes),
    });
  });
  await page.goto("/");
  await errorScreen(page, `${HOSTED_WEIGHTS}: the file has the SHA-256`);
  expect(asked).toEqual([HOSTED_WEIGHTS]);
  expect(await kept(page)).toBe(0);
});

test("a request for the weight file that fails stops the app with the error screen, which names its URL, with no retry", async ({
  page,
}) => {
  const asked: string[] = [];
  await page.route(HOSTED_WEIGHTS, async (route) => {
    asked.push(route.request().url());
    await route.abort("connectionreset");
  });
  await page.goto("/");
  await errorScreen(page, HOSTED_WEIGHTS);
  expect(asked).toEqual([HOSTED_WEIGHTS]);
  expect(await kept(page)).toBe(0);
});
