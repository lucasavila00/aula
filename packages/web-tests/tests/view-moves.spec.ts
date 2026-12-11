import type { Locator, Page } from "@playwright/test";

import { expect, test, videosTab } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The moves between the videos and their views on the examples site (#1281): the page is one app,
// so the player keeps its place and its build across the views, and a hidden player (another view)
// holds no wake lock and paints nothing, and paints at its size when it shows again. A fake
// narrator speaks silence at once (fast-narrator.ts).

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

/** The number of frames that the render worker painted (`aulaPaintTimes`, render-task.ts). */
async function paints(page: Page): Promise<number> {
  for (const worker of page.workers()) {
    const count = await worker.evaluate(() => {
      const times: unknown = Reflect.get(self, "aulaPaintTimes");
      return Array.isArray(times) ? times.length : null;
    });
    if (count !== null) return count;
  }
  throw new Error("no worker paints the frames");
}

/** Waits until the canvas has the backing size of the stage and no texture waits to be made
 * (`data-textures-ready`, view.ts): after the window grows the stage, the render worker makes
 * textures again and paints between them, which takes longer than a screenshot, so a picture
 * of the stage settles only then. */
async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const canvas = document.querySelector<HTMLCanvasElement>(".stage > canvas.frame");
      const stage = document.querySelector<HTMLElement>("main .stage");
      if (!canvas || !stage || canvas.getAttribute("data-textures-ready") !== "true") return false;
      const rect = stage.getBoundingClientRect();
      return (
        canvas.width === Math.round(rect.width * window.devicePixelRatio) &&
        canvas.height === Math.round(rect.height * window.devicePixelRatio)
      );
    },
    undefined,
    { polling: "raf" },
  );
}

/** Two frames of the page go by. */
const frames = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

/** The picture of `stage` as the browser presents it: captures until two in a row are the same
 * bytes. Each capture is what presents the worker's last paint (the hidden-player test below),
 * and how many stale captures come first is not a fixed count: measured locally one blank
 * capture (9,660 bytes) then the full picture (57,521 bytes) with the paint count unchanged
 * in between, and CI has seen the third capture still differ from the fourth. Two equal
 * captures in a row are the presentation itself, so the loop stops on that condition alone;
 * the limit that the config sets on every test is the only guard against a picture that
 * never settles. */
async function presented(stage: Locator): Promise<Buffer> {
  let previous = await stage.screenshot();
  for (;;) {
    const next = await stage.screenshot();
    if (next.equals(previous)) return next;
    previous = next;
  }
}

test("a video, its article, the article of another video, that video, its article, then Back and Forward: the player is at its place, and the build does not run again", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  await page.goto("start-here/");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await views(page).getByRole("link", { name: "Article" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}start-here/article/`);
  await videosTab(page);
  await page
    .getByRole("list", { name: "Videos" })
    .getByRole("link", { name: /Short Dot$/ })
    .click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/article/`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Short Dot");
  await views(page).getByRole("link", { name: "Video" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/`);
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const target = Number(await seek.getAttribute("max")) * 0.5;
  await seek.fill(String(target));
  const place = Number(await seek.inputValue());
  // From here, each state of the build is kept: the moves give none.
  await page.evaluate(() => {
    const states: string[] = [];
    Reflect.set(window, "aulaBuilds", states);
    const shown = document.querySelector("main");
    if (shown === null) throw new Error("no main");
    new MutationObserver(() => {
      states.push(shown.dataset["build"] ?? "");
    }).observe(shown, { attributes: true, attributeFilter: ["data-build"] });
  });
  await views(page).getByRole("link", { name: "Article" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/article/`);
  await expect(main.locator("> .player")).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/`);
  await expect(main.locator("> .player")).toBeVisible();
  await expect(page.locator(".video-title")).toHaveText(/Short Dot$/);
  expect(Number(await seek.inputValue())).toBe(place);
  await page.goForward();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/article/`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Short Dot");
  expect(await page.evaluate(() => Reflect.get(window, "aulaBuilds"))).toEqual([]);
  await expect(main).toHaveAttribute("data-build", "done");
});

test("a hidden player holds no wake lock and paints nothing, also when the window changes size; it shows again at the size of its stage", async ({
  page,
}) => {
  // A wake lock that counts the locks held.
  await page.addInitScript(() => {
    let held = 0;
    Reflect.set(window, "aulaLocks", held);
    const wakeLock = {
      request: () => {
        held += 1;
        Reflect.set(window, "aulaLocks", held);
        const sentinel = Object.assign(new EventTarget(), {
          released: false,
          type: "screen",
          release: () => {
            if (!sentinel.released) held -= 1;
            Reflect.set(window, "aulaLocks", held);
            sentinel.released = true;
            return Promise.resolve();
          },
        });
        return Promise.resolve(sentinel);
      },
    };
    Object.defineProperty(navigator, "wakeLock", { value: wakeLock, configurable: true });
  });
  const main = page.locator("main");
  const stage = page.locator("main .stage");
  const seek = page.getByRole("slider", { name: "Seek" });
  const locks = () => page.evaluate(() => Number(Reflect.get(window, "aulaLocks")));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("image-scene/");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  // While it plays, the player holds a lock; another view pauses it, and the lock goes.
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(locks).toBe(1);
  await views(page).getByRole("link", { name: "Article" }).click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await expect.poll(locks).toBe(0);
  await page.goBack();
  await expect(main.locator("> .player")).toBeVisible();
  // A still frame, and its picture at a smaller window: the picture that the player must show
  // when it comes back at that size.
  await seek.fill(String(Number(await seek.getAttribute("max")) * 0.5));
  await page.setViewportSize({ width: 1000, height: 640 });
  await frames(page);
  // Settled is the condition, not a clock: the worker has the size of the stage, no texture
  // waits, and its last paint is drawn. Presenting that paint has no signal in Firefox here
  // (the canvas has no requestVideoFrameCallback in any browser in this environment, and a
  // captureStream video presents frames whether or not the canvas was repainted): the first
  // captures after the paint still catch the surface before the browser presents it
  // (measured blank, then the full picture, with no paint in between), and a capture is what
  // presents it — extra frames of the page do not; Chromium and WebKit present it by the
  // first capture already. So the picture is taken by presented(): captures until two in a
  // row are the same bytes, however many that takes under load, instead of a fixed count of
  // presenting captures that CI load has already exceeded.
  await settled(page);
  await frames(page);
  const small = await presented(stage);
  await page.setViewportSize({ width: 1280, height: 720 });
  await frames(page);
  const textures = await page.locator(".stage > canvas.frame").getAttribute("data-textures");
  // The article, and a change of the size of the window while the player is hidden.
  await views(page).getByRole("link", { name: "Article" }).click();
  await expect(main.locator("> .player")).toBeHidden();
  await frames(page);
  const before = await paints(page);
  await page.setViewportSize({ width: 1000, height: 640 });
  await frames(page);
  await frames(page);
  expect(await paints(page)).toBe(before);
  expect(await locks()).toBe(0);
  // Back: the player paints the same frame at the size of its stage now, with its textures.
  await page.goBack();
  await expect(main.locator("> .player")).toBeVisible();
  await settled(page);
  await frames(page);
  // As above: captures until the presented picture stands two captures in a row, then assert
  // it is byte for byte the picture taken before the player hid.
  expect((await presented(stage)).equals(small)).toBe(true);
  await expect(page.locator(".stage > canvas.frame")).toHaveAttribute("data-textures", textures ?? "");
});
