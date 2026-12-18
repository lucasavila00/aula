import type { Page, Route } from "@playwright/test";

import { videosTab } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { isSiteWeights } from "../hosts.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The site is one app (#1281): each URL form of a site opens cold on a static host, and a move
// between the videos and the views does not load the page again. It runs on the series under a
// base path (the "base" group) and on the fixtures at the root of their host (the "site" group):
// the two sites have start-here (with its article) and next-steps (whose theme turns its article
// off). A fake narrator speaks silence at once (fast-narrator.ts).

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

/** The path of the site root on its host. */
const rootOf = (baseURL: string | undefined | null): string => {
  if (baseURL == null) throw new Error("the project has no baseURL");
  return new URL(baseURL).pathname;
};

const views = (page: Page) => page.getByRole("navigation", { name: "Views" });

test("the player of a video opens cold from its folder and from its index.html", async ({ page, baseURL }) => {
  const root = rootOf(baseURL);
  for (const path of ["start-here/", "start-here/index.html"]) {
    await page.goto(path);
    await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/`);
    await expect(page.locator("h1.video-title")).toHaveText(/Start Here$/, { timeout: 60_000 });
    await expect(page).toHaveTitle("Start Here");
    await expect(views(page).getByRole("link", { name: "Video" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("main > .player")).toBeVisible();
  }
});

test("the article of a video opens cold from its folder and from its index.html, at its section; it waits for the engine, then shows there (#1283)", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  // The engine waits: the article reads the loaded video, so it shows nothing yet — the splash
  // stays, and no file of its own is asked for.
  let release = false;
  const held: Route[] = [];
  await page.route("**/*.wasm", async (route) => {
    if (release) await route.continue();
    else held.push(route);
  });
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("article.json")) asked.push(request.url());
  });
  const forms: [string, string][] = [
    ["start-here/article/", ""],
    ["start-here/article/index.html", ""],
    ["start-here/article/#c1p1", "#c1p1"],
    ["start-here/article/index.html#c1p1", "#c1p1"],
  ];
  for (const [path, hash] of forms) {
    held.length = 0;
    await page.goto(path);
    await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/article/` && url.hash === hash);
    await expect(page.locator("#splash")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
    await expect(page.locator("main")).not.toHaveAttribute("data-build", "done");
  }
  // The engine was asked for, and still waits. Only the routes of the last load are released:
  // the ones of the loads before it went away with their navigation.
  await expect.poll(() => held.length).toBeGreaterThan(0);
  // Let it load: the article shows, at the section of the cold link. This is a whole cold start
  // (the engine downloads and compiles, the build runs, beside the 32 MB voice download), so it
  // has the cold start's time, as the player above.
  release = true;
  await Promise.all(held.splice(0).map(async (route) => route.continue()));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start Here", { timeout: 60_000 });
  await expect(page.locator("#splash")).toBeHidden();
  await expect(page).toHaveTitle("Start Here · Article");
  await expect(views(page).getByRole("link", { name: "Article" })).toHaveAttribute("aria-current", "page");
  // The MD segment, opened cold on the article (its page has a `<base>` at the site root):
  // its href resolved against the URL of the page is the Markdown of the article.
  const markdown = views(page).getByRole("link", { name: "MD" });
  await expect(markdown).toHaveAttribute("href", /#markdown$/);
  const markdownUrl = new URL((await markdown.getAttribute("href")) ?? "", page.url());
  expect(`${markdownUrl.pathname}${markdownUrl.hash}`).toBe(`${root}start-here/article/#markdown`);
  await expect(page.locator("main > .player")).toBeHidden();
  await expect(page.locator("#c1p1")).toBeInViewport();
  expect(asked).toEqual([]);
});

test("a move between the videos and the views keeps the page: no load, the same player, the same workers, no new engine, weight file or article.json; the player plays after it", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  /** The button of the chosen video in the list. */
  const chosen = page.locator("nav ol button[aria-current=true]");
  await page.goto("start-here/");
  await expect(page.locator("h1.video-title")).toHaveText(/Start Here$/, { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(views(page).getByRole("link", { name: "Video" })).toHaveAttribute("aria-current", "page");
  await videosTab(page);
  await expect(chosen).toHaveAccessibleName(/Start Here$/);
  await page.evaluate(() => {
    Reflect.set(window, "aulaKept", document.querySelector(".player"));
  });
  const documents: string[] = [];
  const files: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
    const url = request.url();
    const pathname = new URL(url).pathname;
    if (isSiteWeights(url) || pathname.endsWith(".wasm") || pathname.endsWith("article.json")) files.push(url);
  });
  const closed: string[] = [];
  const workers = page.workers();
  for (const worker of workers) worker.on("close", () => closed.push(worker.url()));
  // A click in the list changes the URL; back returns to the list, forward opens the video again.
  await page.getByRole("button", { name: /^\d+\. Next Steps$/ }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}next-steps/`);
  await expect(page.locator("h1.video-title")).toHaveText(/Next Steps$/);
  await expect(chosen).toHaveAccessibleName(/Next Steps$/);
  await expect(page).toHaveTitle("Next Steps");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await page.goBack();
  await videosTab(page);
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/`);
  await expect(chosen).toHaveAccessibleName(/Start Here$/);
  await expect(page.locator("main")).not.toHaveAttribute("data-playback", "playing");
  await page.goForward();
  await videosTab(page);
  await expect(page).toHaveURL((url) => url.pathname === `${root}next-steps/`);
  await expect(chosen).toHaveAccessibleName(/Next Steps$/);
  // The files of the site still come from its root after the URL changed.
  await press(page.locator("main .play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/`);
  await expect(page.locator("h1.video-title")).toHaveText(/Start Here$/);
  // The switch opens the article of the video, back returns to the player, and the switch of the
  // article opens the player.
  await views(page).getByRole("link", { name: "Article" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/article/`);
  await expect(page).toHaveTitle("Start Here · Article");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start Here");
  await expect(views(page).getByRole("link", { name: "Article" })).toHaveAttribute("aria-current", "page");
  // After the move in the app, the MD href resolved against the article's URL is still the
  // Markdown of the article.
  const markdown = views(page).getByRole("link", { name: "MD" });
  await expect(markdown).toHaveAttribute("href", /#markdown$/);
  const markdownUrl = new URL((await markdown.getAttribute("href")) ?? "", page.url());
  expect(`${markdownUrl.pathname}${markdownUrl.hash}`).toBe(`${root}start-here/article/#markdown`);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/`);
  await expect(page.locator(".video-title")).toHaveText(/Start Here$/, { timeout: 60_000 });
  await page.goForward();
  await views(page).getByRole("link", { name: "Video" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/` && url.hash === "");
  expect(documents).toEqual([]);
  expect(files).toEqual([]);
  expect(closed).toEqual([]);
  expect(page.workers()).toEqual(expect.arrayContaining(workers));
  expect(await page.evaluate(() => document.querySelector(".player") === Reflect.get(window, "aulaKept"))).toBe(true);
  // The player is the one of the first load, and it plays.
  await press(page.locator("main .play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
});

test("a path that is not a page of the site is the 404 of its host", async ({ page }) => {
  const paths = [
    "nothing/",
    "start-here/nothing/",
    "start-here/article.json",
    "next-steps/article/",
    "next-steps/article.json",
  ];
  const statuses = await Promise.all(paths.map(async (path) => (await page.request.get(path)).status()));
  expect(statuses).toEqual(paths.map(() => 404));
});
