import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import type { SavedScene, VideoTimes } from "aula-contract";
import { press } from "../controls.ts";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { isSiteWeights } from "../hosts.ts";
import { fixtureSiteList, pageDataIn } from "../site-names.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The pages of the list of a library (#1642), on the site that `aula build` made of fixtures/ (see
// sites.ts): the page of a playlist at `<site>/<playlist>/`, and the way
// up from a video. A page of the list hides the player and builds
// no video. landing.spec.ts checks the landing page, and routes.spec.ts the page of a
// root playlist. Only a page that plays a video downloads the voice. A fake voice speaks silence
// at once (fake-voice.ts).

test.beforeEach(async ({ page }) => {
  await fakeVoice(page, quietVoice, 50);
});

/** The names of the files of the saved scene `scene`. */
const namesOf = ({ scene, pictures }: SavedScene): string[] => [scene, ...pictures].map(({ name }) => name);

/** The names of the saved files that `page` and its workers ask for from now. */
function savedFilesOf(page: Page): Set<string> {
  const asked = new Set<string>();
  page.context().on("request", (request) => {
    const name = /^\/aula-mix\/(.+)$/.exec(new URL(request.url()).pathname)?.[1];
    if (name != null) asked.add(name);
  });
  return asked;
}

/** The names of the thumbnails of the site list. */
const THUMBNAILS = fixtureSiteList()
  .list.playlists.flatMap(({ videos }) => videos)
  .map(({ thumbnail }) => thumbnail.replace(/^aula-mix\//, ""));

/** The width of the file of `image`: 0 before it is there. */
const widthOf = (image: HTMLImageElement): number => image.naturalWidth;

test("a list asks for the picture of a video when its box comes near the view, and for no other saved file", async ({
  page,
}) => {
  const asked = savedFilesOf(page);
  await page.goto("");
  const pictures = page.locator(".landing .thumbnail img");
  await expect(pictures).toHaveCount(THUMBNAILS.length);
  for (const picture of await pictures.all()) {
    // The browser decides how near the view a picture loads.
    await expect(picture).toHaveAttribute("loading", "lazy");
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate(widthOf), { timeout: 30_000 }).toBe(960);
  }
  expect([...asked].toSorted()).toEqual([...new Set(THUMBNAILS)].toSorted());
});

test("the player of one video loads the saved files of that video, and only the pictures of its playlist", async ({
  page,
}) => {
  const asked = savedFilesOf(page);
  await page.goto("bank-funding-and-solvency/");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const video = pageDataIn(FIXTURES_SITE).videos["bank-funding-and-solvency"];
  if (video == null) throw new Error("the site has no video bank-funding-and-solvency");
  const own = Object.values(video.times);
  const [name = ""] = own;
  const times: VideoTimes = JSON.parse(readFileSync(join(FIXTURES_SITE, "aula-mix", name), "utf8"));
  const files = new Set([
    ...own,
    ...namesOf(video.thumbnail),
    ...times.chapters.flatMap(({ scene }) => namesOf(scene)),
  ]);
  // The playlist next to the video shows the picture of each of its videos.
  const pictures = page.locator(".playlist .thumbnail img");
  await expect(pictures).toHaveCount(4);
  for (const picture of await pictures.all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => picture.evaluate(widthOf), { timeout: 10_000 }).toBe(960);
  }
  const ofPlaylist = new Set(
    fixtureSiteList()
      .list.playlists.filter(({ videos }) => videos.some(({ localId }) => localId === "bank-funding-and-solvency"))
      .flatMap(({ videos }) => videos.map(({ thumbnail }) => thumbnail.replace(/^aula-mix\//, ""))),
  );
  expect(ofPlaylist.size).toBe(4);
  expect([...asked].filter((file) => files.has(file)).length).toBeGreaterThan(1);
  expect(new Set([...asked].filter((file) => !files.has(file)))).toEqual(ofPlaylist);
});

test("the page of a playlist: a link up to the page of all videos, its thumbnails, its title and counts, Play, the numbered list of its videos, and a link to the next playlist", async ({
  page,
}) => {
  await page.goto("basics/");
  const playlist = page.locator(".playlist-page");
  await expect(playlist.getByRole("heading", { level: 1 })).toHaveText("Basics");
  await expect(page).toHaveTitle("Basics");
  await expect(page.locator("main")).toHaveAttribute("data-view", "list");
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(playlist.locator(".up-link")).toHaveText("All videos");
  await expect(playlist.locator(".counts")).toHaveText(/^\d+ videos? · \d+ chapters?$/);
  await expect(playlist).toContainText(
    "Whole videos with the kit: a first video, a formula and a bank, and a light theme.",
  );
  await test.step("the picture of each video", async () => {
    const thumbnails = playlist.locator(".item .thumbnail");
    await expect(thumbnails.first()).toHaveAttribute("data-video", "bank-funding-and-solvency");
    await expect(thumbnails).toHaveCount(await playlist.locator("ol.videos .item").count());
    const picture = thumbnails.first().locator("img");
    await expect(picture).toBeVisible({ timeout: 30_000 });
    await expect(picture).toHaveAttribute("alt", "");
  });
  await test.step("the list: a row for each video, with its number, its title and its count of chapters", async () => {
    const items = playlist.locator("ol.videos .item");
    await expect(items.first()).toHaveAttribute("data-id", "bank-funding-and-solvency");
    await expect(items.first().locator(".title")).toHaveText("1. Bank Funding and Solvency");
    await expect(items.first()).toContainText(/\d+ chapters?/);
  });
  await test.step("Play plays the first video of the playlist at its URL, with a link up to the page", async () => {
    await page.locator(".playlist-page .play-first").click();
    await expect(page).toHaveURL((url) => url.pathname === "/bank-funding-and-solvency/");
    await expect(page.locator("main")).toHaveAttribute("data-view", "video");
    await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    await expect(page.locator(".side .up-link")).toHaveText("Basics");
  });
});

test("the way up from a video: its link opens the page of the playlist, whose link opens the page of all videos, with no load of the page, and pauses the player; Back shows the player again", async ({
  page,
}) => {
  await page.goto("equity-formula/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
  });
  await page.locator(".side .up-link").click();
  await expect(page).toHaveURL((url) => url.pathname === "/basics/");
  await expect(page.locator(".playlist-page h1")).toHaveText("Basics");
  const all = page.locator(".playlist-page .up-link");
  await expect(all).toHaveText("All videos");
  await all.click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.locator(".landing h1")).toHaveText("Aula fixtures");
  await expect(page).toHaveTitle("Aula fixtures");
  await expect(main).toHaveAttribute("data-view", "list");
  await expect(main.locator("> .player")).toBeHidden();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === "/equity-formula/");
  await expect(main.locator("> .player")).toBeVisible();
  await expect(page.locator(".video-title")).toHaveText(/Equity Formula$/);
  expect(documents).toEqual([]);
});

/** The requests of `page` for aula-voice's weight file. */
function weightRequests(page: Page): string[] {
  const seen: string[] = [];
  page.on("request", (request) => {
    if (isSiteWeights(request.url())) seen.push(request.url());
  });
  return seen;
}

// aula-voice's weight file (34 MB) downloads only on a page that plays a video. The landing page
// and the page of a playlist do not ask for it. A move from the landing page to a video starts its
// one download, and the video plays.
test("the landing page and the page of a playlist do not download the voice; a move to a video downloads it one time", async ({
  page,
}) => {
  const weights = weightRequests(page);
  await page.goto("basics/");
  await expect(page.locator(".playlist-page .thumbnail img").first()).toBeVisible({ timeout: 30_000 });
  await page.goto("");
  const card = page.locator('.landing .card[data-id="equity-formula"]');
  await expect(card.locator("img")).toBeVisible({ timeout: 30_000 });
  expect(weights).toEqual([]);
  await card.click();
  await expect(page).toHaveURL((url) => url.pathname === "/equity-formula/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => weights.length).toBe(1);
});

test("the page of a video downloads the voice one time", async ({ page }) => {
  const weights = weightRequests(page);
  await page.goto("equity-formula/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  await press(main.locator("button.play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => weights.length).toBe(1);
});
