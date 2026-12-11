import type { Page, Route } from "@playwright/test";

import { expect, test, videosTab } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { HOSTED_WEIGHTS } from "../hosts.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The site is one app (#1281): each URL form of a site opens cold on a static host, and a move
// between the videos and the views does not load the page again. It runs on the series under a
// base path (the "base" group) and on the examples at the root of their host (the "site" group):
// the two sites have start-here (with its article) and next-steps (whose theme turns its article
// off). A fake narrator speaks silence at once (fast-narrator.ts).

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

/** The path of the site root on its host. */
const rootOf = (baseURL: string | undefined): string => {
  if (baseURL === undefined) throw new Error("the project has no baseURL");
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

test("the article of a video opens cold from its folder and from its index.html, at its section; it shows before the engine is ready", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  // The engine waits: the article needs only its own data.
  const held: Route[] = [];
  await page.route("**/*.wasm", (route) => {
    held.push(route);
  });
  const forms: [string, string][] = [
    ["start-here/article/", ""],
    ["start-here/article/index.html", ""],
    ["start-here/article/#c1p1", "#c1p1"],
    ["start-here/article/index.html#c1p1", "#c1p1"],
  ];
  for (const [path, hash] of forms) {
    await page.goto(path);
    await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/article/` && url.hash === hash);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start Here");
    await expect(page.locator("#splash")).toBeHidden();
    await expect(page).toHaveTitle("Start Here · Article");
    await expect(views(page).getByRole("link", { name: "Article" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("main > .player")).toBeHidden();
    if (hash !== "") await expect(page.locator(hash)).toBeInViewport();
    await expect(page.locator("main")).not.toHaveAttribute("data-build", "done");
  }
  // The engine was asked for, and still waits.
  expect(held.length).toBeGreaterThan(0);
});

test("a move between the videos and the views keeps the page: no load, the same player, the same workers, no new engine or weight file; the player plays after it", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  await page.goto("start-here/");
  await expect(page.locator("h1.video-title")).toHaveText(/Start Here$/, { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await page.evaluate(() => {
    Reflect.set(window, "aulaKept", document.querySelector(".player"));
  });
  const documents: string[] = [];
  const files: string[] = [];
  page.on("request", (request) => {
    if (request.resourceType() === "document") documents.push(request.url());
    const url = request.url();
    if (url === HOSTED_WEIGHTS || new URL(url).pathname.endsWith(".wasm")) files.push(url);
  });
  const closed: string[] = [];
  const workers = page.workers();
  for (const worker of workers) worker.on("close", () => closed.push(worker.url()));
  // The article, back to the player, the player of the next video, back.
  await views(page).getByRole("link", { name: "Article" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/article/`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start Here");
  await page.goBack();
  await expect(page.locator("h1.video-title")).toHaveText(/Start Here$/);
  await videosTab(page);
  await page.getByRole("button", { name: /^\d+\. Next Steps$/ }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}next-steps/`);
  await expect(page.locator("h1.video-title")).toHaveText(/Next Steps$/);
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/`);
  await expect(page.locator("h1.video-title")).toHaveText(/Start Here$/);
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
  const paths = ["nothing/", "start-here/nothing/", "next-steps/article/", "next-steps/article.json"];
  const statuses = await Promise.all(paths.map(async (path) => (await page.request.get(path)).status()));
  expect(statuses).toEqual(paths.map(() => 404));
});
