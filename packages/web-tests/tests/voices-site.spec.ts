import { test } from "../test.ts";
import { expect } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { ISOLATION_SITE } from "../sites.ts";

// A page that is not cross-origin isolated (#1315), on the site of the examples served with no
// isolation headers (ISOLATION_SITE) and with service workers blocked (playwright.config.ts): it
// shows the error screen, with the cause and a Reload button, and plays nothing. There is no
// fallback to aula-voice: a project that recommends phonon/maeve never plays with it here, and
// the page asks for no Phonon file. A fake narrator speaks silence at once (fast-narrator.ts).

test("a page that is not isolated shows the error screen instead of playing a project that recommends Phonon with aula-voice", async ({
  page,
}) => {
  await fakeNarrator(page, fastNarrators, 50);
  const phonon: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/phonon/")) phonon.push(request.url());
  });
  await page.goto(`${ISOLATION_SITE}voice-phonon/`);
  const screen = page.getByRole("alert");
  await screen.waitFor();
  await expect(screen).toContainText("This page is not cross-origin isolated, so the voices cannot run.");
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.locator("main")).toBeHidden();
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  expect(phonon).toEqual([]);
});
