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

// The thumbnails of the landing page come from their own files (ADR 16): the page imports the
// thumbnail module of each video, and never the code of the videos. The times are from the start
// of the page, in a cold browser context.
test("the landing page draws its thumbnails from their own files, with no download of the code of the videos", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the times are of Chromium");
  // The time of the frame that first shows each thumbnail's canvas, by its video, from the start
  // of the page.
  await page.addInitScript(() => {
    const shown: Record<string, number> = {};
    Reflect.set(window, "thumbnailTimes", shown);
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const added of change.addedNodes) {
          if (!(added instanceof HTMLCanvasElement)) continue;
          const video = added.closest(".thumbnail")?.getAttribute("data-video");
          if (video != null && !(video in shown))
            requestAnimationFrame((time) => {
              shown[video] ??= time;
            });
        }
    }).observe(document, { childList: true, subtree: true });
  });
  const asked: string[] = [];
  page.context().on("request", (request) => {
    asked.push(new URL(request.url()).pathname);
  });
  await page.goto("");
  const landing = page.locator(".landing");
  await expect(landing.locator(".thumbnail canvas").first()).toBeVisible({ timeout: 30_000 });
  // The thumbnails of the first screen: the boxes that show in the viewport (a row of a series
  // scrolls, and clips the boxes past its end).
  const firstScreen = await landing.locator(".thumbnail").evaluateAll(
    (boxes) =>
      new Promise<string[]>((resolve) => {
        const observer = new IntersectionObserver((entries) => {
          observer.disconnect();
          resolve(
            entries
              .filter((entry) => entry.isIntersecting)
              .map((entry) => entry.target.getAttribute("data-video") ?? ""),
          );
        });
        for (const box of boxes) observer.observe(box);
      }),
  );
  expect(firstScreen.length).toBeGreaterThan(1);
  const times = (): Promise<Record<string, number>> =>
    page.evaluate((): Record<string, number> => Reflect.get(window, "thumbnailTimes"));
  await expect
    .poll(
      async () => {
        const loaded = await times();
        return firstScreen.filter((id) => !(id in loaded));
      },
      { timeout: 30_000 },
    )
    .toEqual([]);
  const loaded = await times();
  const first = Math.min(...firstScreen.map((id) => loaded[id] ?? Infinity));
  expect(first).toBeLessThanOrEqual(2000);
  for (const id of firstScreen) expect((loaded[id] ?? Infinity) - first, id).toBeLessThanOrEqual(100);
  // The entry file of the code, which the site bundle names, was never asked for: only the
  // files of the thumbnails.
  const bundle = asked.find((path) => /\/bundle-[0-9a-f]+\.json$/.test(path));
  if (bundle == null) throw new Error("the page asked for no site bundle");
  const json: unknown = await (await page.request.get(bundle)).json();
  const code: unknown = Reflect.get(Object(Reflect.get(Object(json), "right")), "code");
  if (typeof code !== "string") throw new Error("the site bundle names no code");
  expect(asked.filter((path) => path.includes("/code/")).length).toBeGreaterThan(0);
  expect(asked.filter((path) => path.endsWith(`/${code}`))).toEqual([]);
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
