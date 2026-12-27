import type { Locator, Page, Route } from "@playwright/test";

import { openPlaylist, playlistItems, views, waitForPage } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { press } from "../controls.ts";

// The moves between the videos and their views on the fixtures site (#1281): the page is one app,
// so the player keeps its place and its sound across the views, and a hidden player (another view)
// holds no wake lock and paints nothing, and paints at its size when it shows again. A fake
// voice speaks silence at once (fake-voice.ts).

const SPEAK_MS = 50;

test.beforeEach(async ({ page }) => {
  await fakeVoice(page, quietVoice, SPEAK_MS);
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
 * (`data-textures-ready`, view.ts): after the window grows the stage, the paint worker gets
 * larger bitmaps and paints again with each one, which takes longer than a screenshot, so a picture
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

test("a video, its article, the article of another video, that video, its article, then Back and Forward: the player is at its place, and the files do not load again", async ({
  page,
  baseURL,
}) => {
  const root = rootOf(baseURL);
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  // Short Formula, then Short Dot: the two videos of the playlist "Short".
  await page.goto("short-formula/");
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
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
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  const target = Number(await seek.getAttribute("max")) * 0.5;
  await seek.fill(String(target));
  const place = Number(await seek.inputValue());
  // From here, each change of `data-working` is kept: the moves give none.
  await page.evaluate(() => {
    const states: string[] = [];
    Reflect.set(window, "aulaWork", states);
    const shown = document.querySelector("main");
    if (shown == null) throw new Error("no main");
    new MutationObserver(() => {
      states.push(shown.dataset["working"] ?? "");
    }).observe(shown, { attributes: true, attributeFilter: ["data-working"] });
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
  expect(await page.evaluate(() => Reflect.get(window, "aulaWork"))).toEqual([]);
  await expect(main).toHaveAttribute("data-working", "false");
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
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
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
  const prepared = await page.locator(".stage > canvas.frame").getAttribute("data-prepared");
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
  await expect(page.locator(".stage > canvas.frame")).toHaveAttribute("data-prepared", prepared ?? "");
});

/** A video with five chapters, each with several paragraphs. */
const LONG = "bank-funding-and-solvency";

/** What the article shows while it loads: the figures whose pictures came, in that order, how many figures of the first
 * view had none when the loading screen left, and the number of pictures at that moment. */
interface ArticleLoad {
  order: number[];
  atEnd: { missing: number; pictures: number } | null | undefined;
}

/** Opens the article of `LONG` with the scenes of its chapters after `chapters` held, and records its load. The function
 * that it returns lets them go, and ends the route: a test that ends while its handler reads an answer fails. */
async function openArticle(page: Page, chapters: number): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const load: ArticleLoad = { order: [], atEnd: null };
    Reflect.set(window, "articleLoad", load);
    new MutationObserver(() => {
      const figures = [...document.querySelectorAll("main article figure")];
      figures.forEach((figure, at) => {
        if (figure.querySelector("img") != null && !load.order.includes(at)) load.order.push(at);
      });
      if (load.atEnd != null || figures.length === 0 || document.querySelector("#splash:not([data-state=done])"))
        return;
      const missing = figures.filter((figure) => {
        const { top, bottom } = figure.getBoundingClientRect();
        return top < innerHeight && bottom > 0 && figure.querySelector("img") == null;
      }).length;
      load.atEnd = { missing, pictures: load.order.length };
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state"] });
  });
  const later = new Set<string>();
  const held: Route[] = [];
  let free = false;
  await page.route("**/aula-mix/**", async (route) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1) ?? "";
    if (later.has(name) && !free) {
      held.push(route);
      return;
    }
    const response = await route.fetch();
    const body = await response.body();
    // The file of the times is JSON, and comes before the scenes: they are gzip.
    if (body.at(0) === "{".charCodeAt(0)) {
      const times: {
        chapters?: { scene: { scene: { name: string } } }[] | null | undefined;
      } = JSON.parse(body.toString());
      // The first one is the title card.
      for (const { scene } of times.chapters?.slice(chapters + 1) ?? []) later.add(scene.scene.name);
    }
    await route.fulfill({ response, body });
  });
  await page.goto(`${LONG}/article/`);
  return async () => {
    free = true;
    await Promise.all(held.splice(0).map((route) => route.continue()));
    await page.unrouteAll({ behavior: "wait" });
  };
}

/** The load of the article until now (`openArticle`). */
const articleLoad = (page: Page): Promise<ArticleLoad> =>
  page.evaluate((): ArticleLoad => Reflect.get(window, "articleLoad"));

test("the article: the loading screen stays until the first picture, which waits for no later chapter; the others come in the order of the page (#3330)", async ({
  page,
}) => {
  const free = await openArticle(page, 1);
  await expect(page.locator("#splash")).toBeHidden({ timeout: 30_000 });
  const figures = page.locator("main article figure");
  await expect(figures.first().locator("img")).toBeInViewport();
  const { atEnd } = await articleLoad(page);
  expect(atEnd?.missing).toBe(0);
  expect(atEnd?.pictures).toBeGreaterThan(0);
  await free();
  const count = await figures.count();
  await expect(figures.locator("img")).toHaveCount(count, { timeout: 30_000 });
  expect((await articleLoad(page)).order).toEqual(Array.from({ length: count }, (_, at) => at));
});

test("the article with no picture in the first view shows at once, and the pictures in the view come first after a scroll (#3330)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 120 });
  const free = await openArticle(page, 0);
  await expect(page.locator("#splash")).toBeHidden({ timeout: 30_000 });
  expect((await articleLoad(page)).order).toEqual([]);
  const last = page.locator("main article figure").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await free();
  await expect(last.locator("img")).toBeVisible({ timeout: 30_000 });
  // The page asked for the first picture before the scroll.
  const { order } = await articleLoad(page);
  expect(order.slice(0, 2)).toEqual([0, (await page.locator("main article figure").count()) - 1]);
});
