import { expect, test } from "@playwright/test";

import { idleNarrators } from "../idle-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// `aula web` sends the cross-origin isolation headers itself (#933): its page is isolated on its
// first load, with no service worker and no load again. Service workers are allowed here (the
// other tests block them, playwright.config.ts), so the test sees that the page registers none.

test.use({ serviceWorkers: "allow" });

test("the page of aula web is isolated on its first load, loads one time, and no service worker controls it", async ({
  page,
}) => {
  await fakeNarrator(page, idleNarrators);
  let documents = 0;
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents += 1;
  });
  await page.goto("/");
  await expect(page.locator("nav ol button").first()).toBeVisible({ timeout: 60_000 });
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  expect(documents).toBe(1);
});
