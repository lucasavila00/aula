import type { Locator, Page } from "@playwright/test";

import { openPlaylist, playlistItems, views, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The moves between the videos and their views on the fixtures site (#1281): the page is one app,
// so the player keeps its place and its build across the views, and a hidden player (another view)
// holds no wake lock and paints nothing, and paints at its size when it shows again. A fake
// narrator speaks silence at once (fast-narrator.ts).

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, fastNarrators, SPEAK_MS);
});

/** The path of the site root on its host. */
const rootOf = (baseURL: string | undefined | null): string => {
  if (baseURL == null) throw new Error("the project has no baseURL");
  return new URL(baseURL).pathname;
};

/** The number of frames that the render worker painted (`aulaPaintTimes`, render-task.ts). */
async function paints(page: Page): Promise<number> {
  for (const worker of page.workers()) {
    const count = await worker.evaluate(() => {
      const times: unknown = Reflect.get(self, "aulaPaintTimes");
      return Array.isArray(times) ? times.length : null;
    });
    if (count != null) return count;
  }
  throw new Error("no worker paints the frames");
}

/** Waits until the canvas has the backing size of the stage and no texture waits to be made
 * (`data-textures-ready`, view.ts): after the window grows the stage, the render worker makes
 * textures again and paints between them, which takes longer than a screenshot, so a picture
 * of the stage settles only then. */
async function settled(page: Page): Promise<void> {
  await waitForPage(
    page,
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
    {},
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

/** The distinct colors of the pixels of a capture (the picture is decoded by the browser, as in
 * routes.spec.ts). */
async function colors(page: Page, shot: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.addEventListener("load", () => resolve(true), { once: true });
      img.addEventListener("error", () => reject(new Error("the screenshot did not decode")), { once: true });
      img.src = `data:image/png;base64,${base64}`;
    });
    const copy = document.createElement("canvas");
    copy.width = img.naturalWidth;
    copy.height = img.naturalHeight;
    const context = copy.getContext("2d");
    if (!context) return -1;
    context.drawImage(img, 0, 0);
    const data = context.getImageData(0, 0, copy.width, copy.height).data;
    const seen = new Set<number>();
    for (let i = 0; i < data.length; i += 4) {
      seen.add(((data[i] ?? 0) << 24) | ((data[i + 1] ?? 0) << 16) | ((data[i + 2] ?? 0) << 8) | (data[i + 3] ?? 0));
    }
    return seen.size;
  }, shot.toString("base64"));
}

/** The picture of `stage` as the browser presents it: captures until two in a row are the same
 * bytes, and that picture is not the blank surface. Each capture is what presents the worker's
 * last paint (the hidden-player test below), and how many stale captures come first is not a
 * fixed count. The blank surface is itself stable — measured in Firefox, the only captures are
 * the blank surface (9,660 bytes, 483 colors) and the presented picture (57,521 bytes, 5,308
 * colors), and under contention (one core, a spinner) the surface stayed blank for two captures
 * in a row at either step of that test, paint count unchanged — so a repeated pair alone can be
 * the blank surface presented twice, which the color count rejects: 1,500 sits between 483 and
 * 5,308, more than three times each. The loop stops on its condition alone; the limit that the
 * config sets on every test is the only guard against a picture that never presents. */
async function presented(page: Page, stage: Locator): Promise<Buffer> {
  let previous = await stage.screenshot();
  for (;;) {
    const next = await stage.screenshot();
    if (next.equals(previous) && (await colors(page, next)) > 1_500) return next;
    previous = next;
  }
}

/** Captures of `stage` until one is byte for byte `expected`: the picture shown again after the
 * player hid, known from before it hid. A blank surface can repeat itself, but it is not that
 * picture, so this loop cannot stop on it. */
async function untilEquals(stage: Locator, expected: Buffer): Promise<Buffer> {
  for (;;) {
    const next = await stage.screenshot();
    if (next.equals(expected)) return next;
  }
}

test("a video, its article, the article of another video, that video, its article, then Back and Forward: the player is at its place, and the build does not run again", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  // Short Formula, then Short Dot: the two videos of the playlist "Short".
  await page.goto("short-formula/");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await views(page).getByRole("tab", { name: "Article" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-formula/article/`);
  await openPlaylist(page);
  await playlistItems(page).filter({ hasText: "Short Dot" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/`);
  await views(page).getByRole("tab", { name: "Article" }).click();
  await expect(page).toHaveURL((url) => url.pathname === `${root}short-dot/article/`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Short Dot");
  await views(page).getByRole("tab", { name: "Video" }).click();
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
    if (shown == null) throw new Error("no main");
    new MutationObserver(() => {
      states.push(shown.dataset["build"] ?? "");
    }).observe(shown, { attributes: true, attributeFilter: ["data-build"] });
  });
  await views(page).getByRole("tab", { name: "Article" }).click();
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
  await views(page).getByRole("tab", { name: "Article" }).click();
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
  // row are the same bytes and are not the blank surface (itself stable under contention),
  // however many that takes under load, instead of a fixed count of presenting captures
  // that CI load has already exceeded.
  await settled(page);
  await frames(page);
  const small = await presented(page, stage);
  await page.setViewportSize({ width: 1280, height: 720 });
  await frames(page);
  const textures = await page.locator(".stage > canvas.frame").getAttribute("data-textures");
  // The article, and a change of the size of the window while the player is hidden.
  await views(page).getByRole("tab", { name: "Article" }).click();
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
  // As above: captures until one is byte for byte the picture taken before the player hid,
  // then assert that equality. The picture is known here, so no stable pair is needed — and
  // none is trusted: the blank surface repeats itself under contention, but it is not `small`.
  expect((await untilEquals(stage, small)).equals(small)).toBe(true);
  await expect(page.locator(".stage > canvas.frame")).toHaveAttribute("data-textures", textures ?? "");
});
