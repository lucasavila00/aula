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

// The views of a video and the place of a URL (#1260, #1261): the fragment `#c1p1` is paragraph 1
// of chapter 1, in the player and in the article. The theme of next-steps turns its article off.

const chapterRows = (page: Page) => page.getByRole("list", { name: "Chapters" }).getByRole("button");
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });

/** Waits for the player paused at chapter 1. */
async function pausedAtChapterOne(page: Page): Promise<void> {
  await expect(chapterRows(page).nth(1)).toHaveAttribute("aria-current", "true", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");
  await expect.poll(() => page.locator("main .seek").inputValue().then(Number)).toBeGreaterThan(0);
}

test("a link to a paragraph opens the player paused there, and the switch opens the article at that paragraph; back returns to the player", async ({
  page,
}) => {
  await page.goto("start-here/#c1p1");
  await pausedAtChapterOne(page);
  await expect(views(page).getByRole("link", { name: "Video" })).toHaveAttribute("aria-current", "page");
  const article = views(page).getByRole("link", { name: "Article" });
  await expect(article).toHaveAttribute("href", "start-here/article/#c1p1");
  await article.click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/article/` && url.hash === "#c1p1");
  await expect(page).toHaveTitle("Start Here · Article");
  await expect(page.locator("#c1p1")).toBeInViewport();
  await expect(page.locator("#c1p1")).toHaveText(/^A dot appears\./);
  await expect(views(page).getByRole("link", { name: "Article" })).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/` && url.hash === "#c1p1");
  await pausedAtChapterOne(page);
});

test("the link of a paragraph of the article opens the player paused at it; back returns to the article at the paragraph", async ({
  page,
}) => {
  await page.goto("start-here/article/#c1p1");
  await page.getByRole("link", { name: "Play this paragraph in the video" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/` && url.hash === "#c1p1");
  await pausedAtChapterOne(page);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${BASE_PATH}start-here/article/` && url.hash === "#c1p1");
  await expect(page.locator("#c1p1")).toBeInViewport();
});

test("a video whose theme turns the article off has no switch, and its article is not found", async ({ page }) => {
  expect((await page.request.get("next-steps/article/")).status()).toBe(404);
  await page.goto("next-steps/");
  await expect(page.locator(".video-title")).toHaveText("2. Next Steps");
  await expect(views(page)).toHaveCount(0);
});
