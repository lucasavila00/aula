import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";
import type { SavedScene, SavedSite, VideoTimes } from "aula-engine/contract";
import { press } from "../controls.ts";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { isSiteWeights } from "../hosts.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The pages of the list of a library (#1642), on the site that `aula build` made of fixtures/ (an
// AulaLibrary, see sites.ts): the page of a playlist at `<site>/<playlist>/`, and the way
// up from a video. A page of the list hides the player and builds
// no video. landing.spec.ts checks the landing page, and routes.spec.ts the page of a
// root playlist. Only a page that plays a video downloads the voice. A fake voice speaks silence
// at once (fake-voice.ts).

test.beforeEach(async ({ page }) => {
  await fakeVoice(page, quietVoice, 50);
});

/** The names of the files of the saved scene `scene`. */
const namesOf = ({ scene, pictures }: SavedScene): string[] => [scene, ...pictures].map(({ name }) => name);

/** The saved files of the site, from the data of its page. */
function savedSite(): SavedSite {
  const page = readFileSync(join(FIXTURES_SITE, "index.html"), "utf8");
  const data: unknown = JSON.parse(
    /<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(page)?.[1] ?? "",
  );
  return Reflect.get(Object(Reflect.get(Object(data), "host")), "saved");
}

/** The names of the saved files that `page` and its workers ask for from now. */
function savedFilesOf(page: Page): Set<string> {
  const asked = new Set<string>();
  page.context().on("request", (request) => {
    const name = /^\/aula-mix\/(.+)$/.exec(new URL(request.url()).pathname)?.[1];
    if (name != null) asked.add(name);
  });
  return asked;
}

// The thumbnails of the first screen show together
// because of how they are made, which the test checks in place of a clock: each is
// one bitmap of the paint worker, painted on one canvas, with no PNG.
test("the landing page draws each thumbnail one time, with no picture file", async ({ page }) => {
  // Each canvas that a thumbnail adds, by its video, the time of the frame that first shows it,
  // and the blob URLs of the page.
  await page.addInitScript(() => {
    const canvases: Record<string, number> = {};
    const shown: Record<string, number> = {};
    const blobs = { count: 0 };
    Reflect.set(window, "thumbnails", { canvases, shown, blobs });
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (object) => {
      blobs.count += 1;
      return create(object);
    };
    new MutationObserver((changes) => {
      for (const change of changes)
        for (const added of change.addedNodes) {
          if (!(added instanceof HTMLCanvasElement)) continue;
          const video = added.closest(".thumbnail")?.getAttribute("data-video");
          if (video == null) continue;
          canvases[video] = (canvases[video] ?? 0) + 1;
          if (!(video in shown)) {
            requestAnimationFrame((time) => {
              shown[video] ??= time;
            });
          }
        }
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto("");
  const landing = page.locator(".landing");
  await expect(landing.locator(".thumbnail canvas").first()).toBeVisible({ timeout: 30_000 });
  // The thumbnails of the first screen: the boxes that show in the viewport (a row of a playlist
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
  interface Thumbnails {
    canvases: Record<string, number>;
    shown: Record<string, number>;
    blobs: { count: number };
  }
  const state = (): Promise<Thumbnails> => page.evaluate((): Thumbnails => Reflect.get(window, "thumbnails"));
  await expect
    .poll(
      async () => {
        const { shown } = await state();
        return firstScreen.filter((id) => !(id in shown));
      },
      { timeout: 30_000 },
    )
    .toEqual([]);
  const { canvases, blobs } = await state();
  // One paint for each thumbnail: one canvas each, never made again; a bitmap, with no PNG blob.
  for (const id of firstScreen) expect(canvases[id], id).toBe(1);
  expect(blobs.count).toBe(0);
  await expect(landing.locator(".thumbnail img")).toHaveCount(0);
});

// The browser does not scale the canvas of a thumbnail: a scaled canvas breaks the thin lines of the picture.
for (const ratio of [1, 2])
  test(`each pixel of a thumbnail is one pixel of a screen with ${String(ratio)} pixels for each CSS pixel, also after a change of the width of the page`, async ({
    browser,
  }) => {
    await using context = await browser.newContext({
      deviceScaleFactor: ratio,
      viewport: { width: 1280, height: 720 },
    });
    await using page = await context.newPage();
    await fakeVoice(page, quietVoice, 50);
    await page.goto("basics/");
    const picture = page.locator(".playlist-page .thumbnail canvas").first();
    await expect(picture).toBeVisible({ timeout: 30_000 });
    /** The width of the picture and of its box, in device pixels. */
    const widths = () =>
      picture.evaluate((canvas: HTMLCanvasElement) => ({
        picture: canvas.width,
        box: Math.round((canvas.parentElement?.getBoundingClientRect().width ?? 0) * window.devicePixelRatio),
      }));
    const same = async (): Promise<number> => {
      await expect
        .poll(async () => {
          const now = await widths();
          return now.picture - now.box;
        })
        .toBe(0);
      return (await widths()).box;
    };
    const wide = await same();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect.poll(async () => (await widths()).box).not.toBe(wide);
    await same();
  });

test("the landing page and the page of a playlist draw every thumbnail from its saved scene, and ask for no other saved file", async ({
  page,
}) => {
  const asked = savedFilesOf(page);
  for (const [path, boxes] of [
    ["basics/", ".playlist-page .thumbnail"],
    ["", ".landing .thumbnail"],
  ] as const) {
    await page.goto(path);
    const thumbnails = page.locator(boxes);
    await expect(thumbnails.first()).toBeVisible({ timeout: 30_000 });
    const count = await thumbnails.count();
    expect(count).toBeGreaterThan(1);
    for (let at = 0; at < count; at += 1) {
      const box = thumbnails.nth(at);
      await box.scrollIntoViewIfNeeded();
      await expect(box.locator("canvas"), (await box.getAttribute("data-video")) ?? "").toBeVisible({
        timeout: 30_000,
      });
    }
  }
  const { videos } = savedSite();
  const scenes = new Set(Object.values(videos).flatMap(({ thumbnail }) => namesOf(thumbnail)));
  expect(asked.size).toBeGreaterThan(1);
  expect([...asked].filter((name) => !scenes.has(name))).toEqual([]);
});

test("the player of one video loads the saved files of that video only", async ({ page }) => {
  const asked = savedFilesOf(page);
  await page.goto("bank-funding-and-solvency/");
  await press(page.locator("main button.play"));
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const own = Object.values(savedSite().videos["bank-funding-and-solvency"]?.times ?? {});
  const [name = ""] = own;
  const times: VideoTimes = JSON.parse(readFileSync(join(FIXTURES_SITE, "aula-mix", name), "utf8"));
  const files = new Set([...own, ...times.chapters.flatMap(({ scene }) => namesOf(scene))]);
  expect(asked.size).toBeGreaterThan(1);
  expect([...asked].filter((file) => !files.has(file))).toEqual([]);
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
  await test.step("the thumbnail of each video, drawn in the page", async () => {
    const thumbnails = playlist.locator(".item .thumbnail");
    await expect(thumbnails).toHaveCount(5);
    await expect(thumbnails.first()).toHaveAttribute("data-video", "bank-funding-and-solvency");
    const picture = thumbnails.first().locator("canvas");
    await expect(picture).toBeVisible({ timeout: 30_000 });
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
  await expect(page.locator(".playlist-page .thumbnail canvas").first()).toBeVisible({ timeout: 30_000 });
  await page.goto("");
  const card = page.locator('.landing .card[data-id="equity-formula"]');
  await expect(card.locator("canvas")).toBeVisible({ timeout: 30_000 });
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
