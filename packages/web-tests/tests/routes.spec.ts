import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { BASE_PATH } from "../sites.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The URL of each video (#904), on the site of examples/playlist that `aula site --base` made,
// served under a base path (sites.ts). The page of a video opens that video, ready to play. A
// click in the list puts the URL of the video in the history, and back and forward move between
// the list and the videos. A name that is not a video shows the list. A fake narrator speaks
// silence at once (fast-narrator.ts).

const SPEAK_MS = 50;

/** The path of `url` from the base path. */
const pathOf = (page: Page): string => new URL(page.url()).pathname.slice(BASE_PATH.length);

/** The button of the chosen video in the list. */
const chosen = (page: Page) => page.locator("nav ol button.on");

const button = (page: Page, title: string) => page.getByRole("button", { name: new RegExp(`^\\d+\\. ${title}$`) });

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

test("the URL of a video opens it, ready to play, and play plays it", async ({ page }) => {
  await page.goto("next-steps/");
  await expect(page).toHaveTitle("Next Steps");
  await expect(chosen(page)).toHaveText(/Next Steps$/);
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 120_000 });
  await expect(main).not.toHaveAttribute("data-playback", "playing");
  await page.locator("main .play").click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(pathOf(page)).toBe("next-steps/");
});

test("a click in the list changes the URL, back returns to the list, and forward opens the video again", async ({
  page,
}) => {
  await page.goto("");
  await expect(chosen(page)).toHaveText(/Start Here$/);
  await button(page, "Next Steps").click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}next-steps/`);
  await expect(chosen(page)).toHaveText(/Next Steps$/);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === BASE_PATH);
  await expect(chosen(page)).toHaveText(/Start Here$/);
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  await page.goForward();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}next-steps/`);
  await expect(chosen(page)).toHaveText(/Next Steps$/);
  // The files of the site still come from its root after the URL changed.
  await page.locator("main .play").click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a name that is not a video shows the list", async ({ page }) => {
  await page.goto("nothing/");
  await expect(button(page, "Start Here")).toBeVisible();
  await expect(button(page, "Next Steps")).toBeVisible();
  await expect(chosen(page)).toHaveText(/Start Here$/);
  await expect(page.getByRole("alert")).toBeHidden();
});
