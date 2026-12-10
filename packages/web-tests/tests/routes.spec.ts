import type { Page } from "@playwright/test";

import { expect, test, videosTab } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { BASE_PATH } from "../sites.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The URL of each video (#904), on the site of examples/series that `aula site --base` made,
// served under a base path (sites.ts). A click in the list puts the URL and the title of the video
// in the page, and back and forward move between the list and the videos. The rules of the URL and
// the title are in aula-app's workspace.test.ts: this test checks them with the real history and
// base path. A fake narrator speaks silence at once (fast-narrator.ts).

const SPEAK_MS = 50;

/** The button of the chosen video in the list. */
const chosen = (page: Page) => page.locator("nav ol button[aria-current=true]");

const button = (page: Page, title: string) => page.getByRole("button", { name: new RegExp(`^\\d+\\. ${title}$`) });

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

test("a click in the list changes the URL, back returns to the list, and forward opens the video again", async ({
  page,
}) => {
  await page.goto("");
  await videosTab(page);
  await expect(chosen(page)).toHaveAccessibleName(/Start Here$/);
  await button(page, "Next Steps").click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}next-steps/`);
  await expect(chosen(page)).toHaveAccessibleName(/Next Steps$/);
  await expect(page).toHaveTitle("Next Steps");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await page.goBack();
  await videosTab(page);
  await expect(page).toHaveURL((url) => url.pathname === BASE_PATH);
  await expect(chosen(page)).toHaveAccessibleName(/Start Here$/);
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  await page.goForward();
  await videosTab(page);
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}next-steps/`);
  await expect(chosen(page)).toHaveAccessibleName(/Next Steps$/);
  // The files of the site still come from its root after the URL changed.
  await press(page.locator("main .play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});
