import type { Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { fastNarrators } from "../fast-narrator.ts";
import { waitForPage } from "../test.ts";

// The textures of the pictures (#896): the render worker plans each texture from the scene for the
// backing size of the canvas (its CSS size times the device pixel ratio) and makes it with the
// Rust code of the export. The canvas marks the number of textures that the worker made for each
// chapter, the ones it made again too (`data-textures`, "1:5"). When the backing size grows, the worker makes again the textures that need a
// larger level 0. When it gets smaller, it makes none: a frame takes a smaller level. A change of
// the device pixel ratio is a change of the backing size.

/** The textures that the worker made for chapter 1. */
async function made(page: Page): Promise<number> {
  const marks = (await page.locator(".stage > canvas.frame").getAttribute("data-textures")) ?? "";
  return Number(
    marks
      .split(" ")
      .find((m) => m.startsWith("1:"))
      ?.slice(2) ?? 0,
  );
}

/** Opens the example image-scene (five pictures in its chapter 1) and shows chapter 1. */
async function open(page: Page): Promise<void> {
  await page.addInitScript(fastNarrators, 20);
  await page.goto("image-scene/");
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 2 * 60_000 });
  await page.evaluate(() => {
    const seek = document.querySelector<HTMLInputElement>(".seek");
    const tick = document.querySelector<HTMLElement>(".ticks span");
    if (!seek || !tick) throw new Error("no seek bar");
    seek.value = String((Number.parseFloat(tick.style.left) / 100) * Number(seek.max) + 10);
    seek.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.locator(".stage > canvas.frame")).toHaveAttribute("data-index", "1", { timeout: 60_000 });
  await expect.poll(() => made(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(5);
}

test.use({ deviceScaleFactor: 1, viewport: { width: 1000, height: 700 } });

test("a smaller window makes no texture, and a larger one makes the textures that need more pixels", async ({
  page,
}) => {
  test.setTimeout(4 * 60_000);
  await open(page);
  const first = await made(page);
  await page.setViewportSize({ width: 700, height: 500 });
  // The worker gets the new size, and paints with smaller levels: it has the size of the stage
  // and no texture waits to be made (`data-textures-ready`, view.ts of aula-player).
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
  expect(await made(page)).toBe(first);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect.poll(() => made(page), { timeout: 60_000 }).toBeGreaterThan(first);
});

test("a change of the device pixel ratio makes the textures again, as a larger window does", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "only Chromium changes the pixel ratio of an open page (DevTools protocol)");
  test.setTimeout(4 * 60_000);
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
  const first = await made(page);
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
  await expect.poll(() => made(page), { timeout: 60_000 }).toBeGreaterThan(first);
});
