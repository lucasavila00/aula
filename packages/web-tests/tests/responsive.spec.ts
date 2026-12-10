import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The layout of the page on a phone, a tablet and a desktop (#1039), on `aula web examples` with a
// fake narrator that answers at once (narrator-swap.ts), so CI downloads no model. Only what needs
// the layout of a real browser is here (ADR 05): the four layouts at their sizes, the controls over
// the picture, the place of the settings menu and of the voice dialog, and the safe areas. The rules
// of the controls (when they show, the taps, the keys, the panels, the orientation lock) have tests
// with no browser (src/ui/ of aula-app). One test for each viewport, on one page load, with a step
// for each check (#1035). The video does not play: a paused player always shows its controls.
// - 360 × 740, the narrow layout, with touch; then turned to 740 × 360, the short layout;
// - 768 × 1024, the medium layout (a tablet), with touch;
// - 1280 × 800, the wide layout, with a mouse.
// Firefox has no `isMobile`: there the touch tests set the viewport and `hasTouch` only.

/** A box on the page, in CSS pixels. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The box of `locator`: it must show. */
const box = async (locator: Locator): Promise<Box> => {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`${locator.toString()} does not show`);
  return found;
};

/** True when `inner` is inside `outer`, to half a pixel. */
const inside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x - 0.5 &&
  inner.y >= outer.y - 0.5 &&
  inner.x + inner.width <= outer.x + outer.width + 0.5 &&
  inner.y + inner.height <= outer.y + outer.height + 0.5;

const player = (page: Page): Locator => page.locator(".player");
const picture = (page: Page): Locator => page.locator(".stage > canvas.frame");
const chapterRows = (page: Page): Locator => page.getByRole("list", { name: "Chapters" }).getByRole("button");

/** Opens the page, with the first video chosen and its first picture drawn. */
async function open(page: Page): Promise<void> {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
  await expect(picture(page)).toBeVisible({ timeout: 60_000 });
  await expect(chapterRows(page).nth(1)).toBeVisible({ timeout: 60_000 });
  await expect(player(page)).toHaveAttribute("data-controls", "shown");
}

/** Checks that the page has no horizontal scroll. */
async function noScroll(page: Page, what: string): Promise<void> {
  const { scroll, width } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    width: window.innerWidth,
  }));
  expect(scroll, `no horizontal scroll ${what}`).toBeLessThanOrEqual(width);
}

/** Checks that the picture has the aspect ratio of the scene. */
async function sceneShape(page: Page): Promise<void> {
  const ratio = await page.locator("main").evaluate((main) => {
    const [width = 16, height = 9] = getComputedStyle(main).getPropertyValue("--aula-ratio").split("/").map(Number);
    return width / height;
  });
  const shown = await box(picture(page));
  expect(Math.abs(shown.width / shown.height - ratio)).toBeLessThan(0.02);
}

/** The boxes of the player, the title block and the three panels. */
const parts = async (page: Page) => ({
  player: await box(player(page)),
  title: await box(page.locator(".title-block")),
  transcript: await box(page.locator(".side .panel[data-list=transcript]")),
  chapters: await box(page.locator(".side .panel[data-list=chapters]")),
  videos: await box(page.locator(".side .panel[data-list=videos]")),
});

/** Checks the column of the narrow and medium layouts: the player, the title block, Transcript,
 * Chapters and Videos, from the top, with no horizontal scroll. No header: the player is at the
 * top of the page. Transcript starts open, in a box of its own height. */
async function oneColumn(page: Page): Promise<Awaited<ReturnType<typeof parts>>> {
  const found = await parts(page);
  await expect(page.locator(".site-header")).toHaveCount(0);
  expect(found.player.y + found.player.height).toBeLessThanOrEqual(found.title.y);
  expect(found.title.y + found.title.height).toBeLessThanOrEqual(found.transcript.y);
  expect(found.transcript.y + found.transcript.height).toBeLessThanOrEqual(found.chapters.y);
  expect(found.chapters.y + found.chapters.height).toBeLessThanOrEqual(found.videos.y);
  await expect(page.getByRole("region", { name: "Transcript text" })).toBeVisible();
  await sceneShape(page);
  await noScroll(page, "at the start");
  return found;
}

/** Checks that `control` shows over the picture, that the element at its center is the control,
 * and, with touch, that it is 44 px or more. */
async function reachable(page: Page, control: Locator, touch: boolean): Promise<void> {
  await expect(control).toBeVisible();
  const found = await box(control);
  expect(inside(found, await box(picture(page))), `${control.toString()} is over the picture`).toBe(true);
  if (touch) {
    expect(found.width, `${control.toString()} is 44 px wide`).toBeGreaterThanOrEqual(44);
    expect(found.height, `${control.toString()} is 44 px high`).toBeGreaterThanOrEqual(44);
  }
  const hit = await control.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const at = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return at !== null && element.contains(at);
  });
  expect(hit, `${control.toString()} takes the pointer`).toBe(true);
}

/** Checks the control bar over the bottom of the picture, and each control in it. With touch the
 * center buttons are in the middle of the picture, and the play button of the bar hides. */
async function controlsOverPicture(page: Page, touch: boolean): Promise<void> {
  const bar = await box(page.locator(".controls"));
  const shown = await box(picture(page));
  expect(inside(bar, shown), "the bar is over the picture").toBe(true);
  expect(Math.abs(bar.y + bar.height - (shown.y + shown.height)), "the bar is at the bottom").toBeLessThanOrEqual(1);
  const names = touch
    ? ["Back 10 seconds", "Play", "Forward 10 seconds", "Captions", "Settings"]
    : ["Play", "Mute", "Captions", "Settings"];
  for (const name of names) await reachable(page, page.getByRole("button", { name, exact: true }), touch);
  if (await page.evaluate(() => document.fullscreenEnabled))
    await reachable(page, page.getByRole("button", { name: "Full screen" }), touch);
  await reachable(page, page.getByRole("slider", { name: "Seek" }), false);
  const center = page.locator(".center");
  if (touch) {
    const middle = await box(center);
    expect(Math.abs(middle.x + middle.width / 2 - (shown.x + shown.width / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(middle.y + middle.height / 2 - (shown.y + shown.height / 2))).toBeLessThanOrEqual(1);
    await expect(page.locator(".controls .play")).toBeHidden();
  } else {
    await expect(center).toBeHidden();
    await reachable(page, page.getByRole("slider", { name: "Volume" }), false);
  }
}

/** Opens the settings menu and then the voice dialog with `press`, gives their boxes, and closes
 * the dialog (the menu closes when the dialog opens). */
async function menus(page: Page, press: (target: Locator) => Promise<void>): Promise<{ menu: Box; dialog: Box }> {
  await press(page.getByRole("button", { name: "Settings" }));
  const menu = page.getByRole("menu", { name: "Settings" });
  await expect(menu).toBeVisible();
  const sheet = await box(menu);
  // With its last row, Info (#1203), the menu can be higher than a picture of a tablet: it
  // scrolls, and each row shows inside it.
  for (const row of await menu.getByRole("menuitem").all()) {
    await row.scrollIntoViewIfNeeded();
    expect(inside(await box(row), sheet)).toBe(true);
  }
  await noScroll(page, "with the menu open");
  await press(menu.getByRole("menuitem", { name: /^Narrator/ }));
  const dialog = page.getByRole("dialog", { name: "Narrator" });
  await expect(dialog).toBeVisible();
  const covered = await box(dialog);
  await noScroll(page, "with the voice dialog open");
  await press(dialog.getByRole("button", { name: "Close" }));
  await expect(dialog).toBeHidden();
  await expect(menu).toBeHidden();
  return { menu: sheet, dialog: covered };
}

/** A tap on `target`. */
const tap = (target: Locator): Promise<void> => target.tap();

/** Touch: the phone and the tablet. */
const touchDevice = {
  hasTouch: true,
  isMobile: async ({ browserName }: { browserName: string }, use: (value: boolean) => Promise<void>) => {
    await use(browserName !== "firefox");
  },
};

test.describe("on a phone, 360 × 740, with touch", () => {
  test.use({ viewport: { width: 360, height: 740 }, ...touchDevice });

  test("the narrow layout: one column edge to edge, the controls for touch, the sheet, the full-screen dialog, the safe areas; turned, the short layout", async ({
    page,
    browserName,
  }) => {
    await open(page);

    await test.step("one column, edge to edge; the player sticks to the top", async () => {
      const found = await oneColumn(page);
      expect(found.player).toMatchObject({ x: 0, y: 0, width: 360 });
      // The title of the site names the Videos panel (its head is the button that folds it). The
      // open panel makes the page long enough to scroll the player past the top.
      const videos = page.locator("nav.panel .panel-toggle");
      await expect(videos).toHaveText(/^Aula examples · /);
      await tap(videos);
      await expect(videos).toHaveAttribute("aria-expanded", "true");
      await page.evaluate(() => window.scrollTo(0, 400));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
      await expect.poll(async () => (await box(player(page))).y).toBe(0);
      await tap(videos);
      await expect(videos).toHaveAttribute("aria-expanded", "false");
      // The head of Videos is under the transcript: the tap scrolls to it. Back to the top.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });

    await test.step("the controls are over the picture, 44 px or more; mute and the volume slider hide", async () => {
      await controlsOverPicture(page, true);
      await expect(page.getByRole("button", { name: "Mute" })).toBeHidden();
      await expect(page.getByRole("slider", { name: "Volume" })).toBeHidden();
    });

    await test.step("the settings menu is a sheet at the bottom of the viewport; the voice dialog covers it", async () => {
      const { menu, dialog } = await menus(page, tap);
      expect(menu).toMatchObject({ x: 0, width: 360 });
      expect(Math.abs(menu.y + menu.height - 740)).toBeLessThanOrEqual(1);
      expect(dialog).toEqual({ x: 0, y: 0, width: 360, height: 740 });
    });

    // Only Chromium can set the safe areas of a page (DevTools).
    if (browserName === "chromium")
      await test.step("the safe areas: the bar and the lists keep out of them", async () => {
        const cdp = await page.context().newCDPSession(page);
        const insets = { top: 0, left: 24, right: 32, bottom: 0 };
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
        const edges = async (selector: string): Promise<{ left: number; right: number }> => {
          const found = await box(page.locator(selector).first());
          return { left: found.x, right: found.x + found.width };
        };
        await expect.poll(async () => (await edges(".video-title")).left).toBeGreaterThanOrEqual(insets.left);
        expect((await edges(".controls .time")).left).toBeGreaterThanOrEqual(insets.left);
        expect((await edges(".controls .settings-button")).right).toBeLessThanOrEqual(360 - insets.right);
        const row = await edges(".chapters .row");
        expect(row.left).toBeGreaterThanOrEqual(insets.left);
        expect(row.right).toBeLessThanOrEqual(360 - insets.right);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: 0, right: 0, bottom: 0 } });
        await cdp.detach();
      });

    await test.step("turned to 740 × 360, the player fills the viewport; turned back, the portrait layout returns", async () => {
      await page.setViewportSize({ width: 740, height: 360 });
      await expect.poll(() => box(player(page))).toEqual({ x: 0, y: 0, width: 740, height: 360 });
      expect(await box(picture(page))).toEqual({ x: 0, y: 0, width: 740, height: 360 });
      const bar = await box(page.locator(".controls"));
      expect(bar.y + bar.height).toBe(360);
      await noScroll(page, "turned");
      await page.setViewportSize({ width: 360, height: 740 });
      await expect.poll(async () => (await box(player(page))).width).toBe(360);
      await oneColumn(page);
    });
  });
});

test.describe("on a tablet, 768 × 1024, with touch", () => {
  test.use({ viewport: { width: 768, height: 1024 }, ...touchDevice });

  test("the medium layout: one centered column, the controls for touch, the menu in the player", async ({ page }) => {
    await open(page);

    await test.step("one column, centered, as wide as the player; the player as high as the viewport allows", async () => {
      const found = await oneColumn(page);
      const { x, width } = found.player;
      // 768 px wide less 48 px: the width, not the height of the viewport, limits the player.
      expect(width).toBe(720);
      expect(Math.abs(x - (768 - x - width))).toBeLessThanOrEqual(1);
      expect(Math.abs(found.title.width - width)).toBeLessThanOrEqual(1);
      expect(Math.abs(found.chapters.width - width)).toBeLessThanOrEqual(1);
    });

    await test.step("the controls are over the picture, 44 px or more", async () => {
      await controlsOverPicture(page, true);
    });

    await test.step("the settings menu is in the player; the voice dialog is in the viewport", async () => {
      const { menu, dialog } = await menus(page, tap);
      expect(inside(menu, await box(player(page)))).toBe(true);
      expect(inside(dialog, { x: 0, y: 0, width: 768, height: 1024 })).toBe(true);
      expect(dialog.width).toBeLessThan(768);
    });
  });
});

test.describe("on a desktop, 1280 × 800, with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the wide layout: the side column with both lists, the controls for a mouse, the menu in the player", async ({
    page,
  }) => {
    await open(page);

    await test.step("no header; the player alone in its column, as high as the viewport; a side column of 360 px with the title of the site, the title block and the panels", async () => {
      await noScroll(page, "at the start");
      await expect(page.locator(".site-header")).toHaveCount(0);
      const found = await parts(page);
      const side = await box(page.locator(".side"));
      expect(side).toMatchObject({ x: 920, y: 0, width: 360, height: 800 });
      // 800 px high at 16:9 is 1422 px wide: the width of the column (920 less 24 px) limits it,
      // and it is centred in its column.
      expect(found.player.width).toBe(896);
      expect(Math.abs(found.player.x - (920 - found.player.x - found.player.width))).toBeLessThanOrEqual(1);
      expect(Math.abs(found.player.y - (800 - found.player.y - found.player.height))).toBeLessThanOrEqual(1);
      const site = await box(page.locator(".site-title"));
      for (const part of [site, found.title, found.transcript, found.chapters, found.videos])
        expect(part.x >= side.x && part.x + part.width <= side.x + side.width + 0.5).toBe(true);
      expect(site.y + site.height).toBeLessThanOrEqual(found.title.y);
      expect(found.title.y + found.title.height).toBeLessThanOrEqual(found.transcript.y);
      expect(found.transcript.y + found.transcript.height).toBeLessThanOrEqual(found.chapters.y);
      expect(found.chapters.y + found.chapters.height).toBeLessThanOrEqual(found.videos.y);
      await sceneShape(page);
      // Every panel shows, and the heads are not buttons.
      await expect(page.getByRole("region", { name: "Transcript text" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Chapters" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Videos" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^(Transcript|Chapters|Videos)/ })).toHaveCount(0);
    });

    await test.step("the controls are over the picture; no center buttons", async () => {
      await controlsOverPicture(page, false);
    });

    await test.step("the settings menu is in the player; the voice dialog is in the viewport, at most 480 px wide", async () => {
      const { menu, dialog } = await menus(page, (target) => target.click());
      expect(inside(menu, await box(player(page)))).toBe(true);
      expect(inside(dialog, { x: 0, y: 0, width: 1280, height: 800 })).toBe(true);
      expect(dialog.width).toBeLessThanOrEqual(480);
    });
  });
});
