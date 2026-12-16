import { expect, test } from "@playwright/test";
import { press } from "../controls.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The pages of the list of a library (#1642), on the site that `aula site` made of fixtures/ (an
// AulaLibrary, see sites.ts): the page of a series at `<site>/<series>/`, and the link "All
// videos" of the player back to the landing page. A page of the list hides the player and builds
// no video. shared.spec.ts checks the landing page on `aula web`, and routes.spec.ts the page of a
// root series. A fake narrator speaks silence at once (fast-narrator.ts).

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, 50);
});

/** The videos of the series "Basics" of fixtures/index.ts, in its order. */
const BASICS = ["bank-funding-and-solvency", "equity-formula", "first-video", "first-video-draft", "light-theme"];

test("the page of a series: a trail to the landing page, its thumbnails, its title and counts, Play, the numbered list of its videos, and a link to the next series", async ({
  page,
}) => {
  await page.goto("basics/");
  const series = page.locator(".series-page");
  await expect(series.getByRole("heading", { level: 1 })).toHaveText("Basics");
  await expect(page).toHaveTitle("Basics");
  await expect(page.locator("main")).toHaveAttribute("data-view", "list");
  await expect(page.locator("main > .player")).toBeHidden();
  const trail = series.locator(".trail");
  await expect(trail.getByRole("link")).toHaveText("Aula fixtures");
  await expect(trail.locator("[aria-current=page]")).toHaveText("Basics");
  await expect(series.locator(".counts")).toHaveText("5 videos · 9 chapters");
  await expect(series).toContainText(
    "Whole videos with the kit: a first video, a formula and a bank, and a light theme.",
  );
  await test.step("the thumbnails of its first four videos, drawn in the page", async () => {
    const thumbnails = series.locator(".mosaic .thumbnail");
    await expect(thumbnails).toHaveCount(4);
    await expect(thumbnails.first()).toHaveAttribute("data-video", "bank-funding-and-solvency");
    const picture = thumbnails.first().locator("img");
    await expect(picture).toHaveAttribute("src", /^blob:/, { timeout: 30_000 });
    await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1280);
  });
  await test.step("the list: a row for each video, with its number, its title and its count of chapters", async () => {
    const items = series.locator("ol.videos .item");
    await expect(items).toHaveCount(BASICS.length);
    for (const [index, id] of BASICS.entries()) await expect(items.nth(index)).toHaveAttribute("data-id", id);
    await expect(items.first().locator(".number")).toHaveText("1.");
    await expect(items.first().locator(".title")).toHaveText("Bank Funding and Solvency");
    await expect(items.first()).toContainText("5 chapters");
  });
  await test.step("Next series opens the page of the next series; Back returns", async () => {
    const next = series.locator(".next-series");
    await expect(next).toContainText("Short");
    await expect(next).toContainText("2 videos");
    await next.click();
    await expect(page).toHaveURL((url) => url.pathname === "/short/");
    await expect(page.locator(".series-page h1")).toHaveText("Short");
    await expect(page.locator(".series-page .next-series")).toContainText("Layouts and clips");
    await page.goBack();
    await expect(page).toHaveURL((url) => url.pathname === "/basics/");
    await expect(page.locator(".series-page h1")).toHaveText("Basics");
  });
  await test.step("Play plays the first video of the series at its URL; its playlist box has only the series", async () => {
    await page.locator(".series-page .play").click();
    await expect(page).toHaveURL((url) => url.pathname === "/bank-funding-and-solvency/");
    await expect(page.locator("main")).toHaveAttribute("data-view", "video");
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(page.locator(".playlist .series-name")).toHaveText("Basics");
    await expect(page.locator(".playlist .video-meta")).toHaveText("Video 1 of 5");
  });
});

test("the link All videos of the player opens the landing page with no load of the page, and pauses the player; Back shows the player again", async ({
  page,
}) => {
  await page.goto("equity-formula/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
  });
  const all = page.locator(".all-videos");
  await expect(all).toHaveText("All videos");
  await all.click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.locator(".landing h1")).toHaveText("Aula fixtures");
  await expect(page).toHaveTitle("Aula fixtures");
  await expect(main).toHaveAttribute("data-view", "list");
  await expect(main.locator("> .player")).toBeHidden();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/equity-formula/");
  await expect(main.locator("> .player")).toBeVisible();
  await expect(page.locator(".video-title")).toHaveText(/Equity Formula$/);
  expect(documents).toEqual([]);
});
