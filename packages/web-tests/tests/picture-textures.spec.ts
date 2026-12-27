import type { Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { playerChunk } from "../site-names.ts";
import { waitForPage } from "../test.ts";

// The bitmaps of the pictures (#896, #3375): the paint worker plans each one from the scene for the backing size of the
// canvas (its CSS size times the device pixel ratio), and the bitmap worker makes it with the Rust code of the export. A
// chapter is ready only when the paint worker has all its bitmaps: the canvas then has it in `data-prepared` ("1:4": the
// chapter and the number of its scene). `data-textures-ready` says that the bitmaps for the size of the canvas are there.

const canvas = (page: Page) => page.locator(".stage > canvas.frame");

/** Opens the example image-scene: it has pictures in each chapter, and none in the title card. */
async function open(page: Page): Promise<void> {
  await fakeVoice(page, quietVoice, 20);
  await page.goto("image-scene/");
  await expect(page.locator("main")).toHaveAttribute("data-working", "false", { timeout: 60_000 });
}

/** The start of chapter 1 on the seek bar, in seconds. */
const chapterStart = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const seek = document.querySelector<HTMLInputElement>(".seek");
    const tick = document.querySelector<HTMLElement>(".ticks span");
    if (!seek || !tick) throw new Error("no seek bar");
    return (Number.parseFloat(tick.style.left) / 100) * Number(seek.max);
  });

/** Seeks to `seconds`, as the viewer does when they let go of the seek bar. */
const seek = (page: Page, seconds: number): Promise<void> =>
  page.evaluate((to) => {
    const element = document.querySelector<HTMLInputElement>(".seek");
    if (!element) throw new Error("no seek bar");
    element.value = String(to);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, seconds);

/** Waits until the canvas has the size of the stage and its bitmaps, and gives its width. */
async function settledWidth(page: Page): Promise<number> {
  await waitForPage(
    page,
    () => {
      const frame = document.querySelector<HTMLCanvasElement>(".stage > canvas.frame");
      const stage = document.querySelector<HTMLElement>("main .stage");
      if (!frame || !stage || frame.getAttribute("data-textures-ready") !== "true") return false;
      const rect = stage.getBoundingClientRect();
      return (
        frame.width === Math.round(rect.width * window.devicePixelRatio) &&
        frame.height === Math.round(rect.height * window.devicePixelRatio)
      );
    },
    undefined,
    {},
  );
  return Number(await canvas(page).getAttribute("width"));
}

test.use({ deviceScaleFactor: 1, viewport: { width: 1000, height: 700 } });

test("a chapter is ready on the seek bar, and plays, only when its bitmaps are there", async ({ page }) => {
  // The script of the bitmap worker waits: no picture gets its bitmaps.
  const script = Promise.withResolvers<void>();
  await page.route(`**/${playerChunk("bitmap-worker")}`, async (route) => {
    await script.promise;
    await route.fallback();
  });
  await open(page);
  // Each chapter is loaded with its sound, and only the title card, which has no picture, is ready.
  await expect(canvas(page)).toHaveAttribute("data-scenes", /(^| )1:/u);
  await expect(canvas(page)).toHaveAttribute("data-prepared", /^0:\d+$/u);
  const start = await chapterStart(page);
  const ready = page.locator(".bar .ready");
  const end = async (): Promise<number> => Number((await ready.getAttribute("data-span"))?.split("-").at(-1));
  expect(await end()).toBeCloseTo(start, 1);
  // A seek into chapter 1 waits for its picture.
  await seek(page, start + 1);
  await page.locator("main .player").press("k");
  await expect(page.locator("main .player .busy")).toHaveAttribute("data-wait", "picture");
  script.resolve();
  await expect(page.locator("main .player .busy")).toBeHidden();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing");
  await expect(canvas(page)).toHaveAttribute("data-prepared", /(^| )1:/u);
  await expect.poll(end).toBeGreaterThan(start + 1);
});

test("a picture file that does not decode shows the error screen, not a wait with no end", async ({ page }) => {
  // Each PNG file of the video has its signature and then only zeros.
  await page.route("**/aula-mix/*", async (route) => {
    const answer = await route.fetch();
    const body = await answer.body();
    if (body.toString("latin1", 1, 4) === "PNG") body.fill(0, 8);
    await route.fulfill({ response: answer, body });
  });
  await fakeVoice(page, quietVoice, 20);
  await page.goto("image-scene/");
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 30_000 });
  await expect(screen).toContainText("a picture of the video: PNG:");
  // The other files of the video can still load: a test that ends while the handler reads an answer fails.
  await page.unrouteAll({ behavior: "wait" });
});

test("a smaller window keeps the bitmaps, and a larger one gets those that need more pixels", async ({ page }) => {
  await open(page);
  const first = await settledWidth(page);
  const prepared = (await canvas(page).getAttribute("data-prepared")) ?? "";
  await page.setViewportSize({ width: 700, height: 500 });
  await expect.poll(() => settledWidth(page)).toBeLessThan(first);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect.poll(() => settledWidth(page)).toBeGreaterThan(first);
  // A prepared chapter stays prepared at each size.
  await expect(canvas(page)).toHaveAttribute("data-prepared", prepared);
});

test("a change of the device pixel ratio gets larger bitmaps, as a larger window does", async ({ page }) => {
  // Headless Chromium changes the ratio for the DevTools protocol, but it sends no "change" event
  // to the media queries. The page keeps its resolution queries here, and sends them the event when
  // the test asks for it.
  await page.addInitScript(() => {
    const queries: MediaQueryList[] = [];
    const match = window.matchMedia.bind(window);
    window.matchMedia = (query: string): MediaQueryList => {
      const list = match(query);
      if (query.includes("dppx")) queries.push(list);
      return list;
    };
    window.addEventListener("test-resolution", () => {
      // The listeners watch the new ratio with a new query: send the event to the old queries only.
      for (const list of queries.splice(0)) list.dispatchEvent(new Event("change"));
    });
  });
  await open(page);
  const first = await settledWidth(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1000,
    height: 700,
    deviceScaleFactor: 2,
    mobile: false,
  });
  await page.evaluate(() => {
    if (window.devicePixelRatio !== 2) throw new Error("the pixel ratio did not change");
    window.dispatchEvent(new Event("test-resolution"));
  });
  await expect.poll(() => settledWidth(page)).toBe(2 * first);
});
