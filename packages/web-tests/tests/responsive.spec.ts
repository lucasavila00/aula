import type { Locator, Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The layout of the page on a phone, a tablet and a desktop (#1039), on `aula web` in fixtures with a
// fake narrator that answers at once (narrator-swap.ts), so CI downloads no model. Only what needs
// the layout of a real browser is here (ADR 05): the four layouts at their sizes, the controls over
// the picture, the place of the settings menu and of the voice dialog, and the safe areas. The rules
// of the controls (when they show, the taps, the keys, the tabs, the orientation lock) have tests
// with no browser (src/ui/ of aula-player). One test for each viewport, on one page load, with a step
// for each check (#1035). The video does not play: a paused player always shows its controls.
// - 390 × 844, the narrow layout, with touch; then turned to 844 × 390, the short layout;
// - 768 × 1024, the medium layout (a tablet), with touch;
// - 1280 × 800, the wide layout, with a mouse.
// Firefox has no `isMobile`: there the touch tests set the viewport and `hasTouch` only.

test.skip(({ browserName }) => browserName !== "chromium", "Chromium only");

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

/** Opens the player of the first video of the fixtures, with its first picture drawn. */
async function open(page: Page): Promise<void> {
  await fakeNarrator(page, clickBrowser, 0);
  await page.goto("/bank-funding-and-solvency/");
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

/** Checks the view switch (#1260): under the title, above the tab bar, in the title block and in
 * sight with no scroll; Video, Article and Slides (#1262) with a small MD segment (#1263), Video
 * open; each link `height` px high or more; no sideways scroll. */
async function viewSwitch(page: Page, height: number): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Views" });
  const links = nav.getByRole("link");
  await expect(links).toHaveText(["Video", "Article", "Slides", "MD"]);
  await expect(links.first()).toHaveAttribute("aria-current", "page");
  const shown = await box(nav);
  const title = await box(page.locator(".video-title"));
  const tabs = await box(page.getByRole("tablist"));
  expect(shown.y).toBeGreaterThanOrEqual(title.y + title.height - 0.5);
  expect(shown.y + shown.height).toBeLessThanOrEqual(tabs.y + 0.5);
  expect(inside(shown, await box(page.locator(".title-block")))).toBe(true);
  expect(shown.y + shown.height).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
  for (const link of await links.all()) expect((await box(link)).height).toBeGreaterThanOrEqual(height - 0.5);
  await noScroll(page, "with the view switch");
}

/** Opens the article of the chosen video with the switch (#1261), checks that it has no sideways
 * scroll, and goes back to the player. */
async function article(page: Page, check: () => Promise<void>): Promise<void> {
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Article" }).click();
  await expect(page).toHaveURL(/\/article\/(#.*)?$/);
  await expect(page.getByRole("main").getByRole("heading", { level: 2 }).first()).toBeVisible();
  await noScroll(page, "in the article");
  await check();
  await page.goBack();
  await expect(picture(page)).toBeVisible({ timeout: 60_000 });
  await expect(chapterRows(page).nth(1)).toBeVisible({ timeout: 60_000 });
  await expect(player(page)).toHaveAttribute("data-controls", "shown");
}

/** The panel of the selected tab: the one that shows. */
const shownPanel = (page: Page): Locator => page.locator(".side .panel:not([hidden])");

/** The boxes of the parts of each layout (#1202, #1393): the player, the playlist box, the title
 * block, the tab bar and the panel of the selected tab. */
const parts = async (page: Page) => ({
  player: await box(player(page)),
  playlist: await box(page.locator(".playlist")),
  title: await box(page.locator(".title-block")),
  tabs: await box(page.getByRole("tablist", { name: "Lists" })),
  panel: await box(shownPanel(page)),
});

/** Checks the levels of the side column (#1260, #1393) and the panel: the playlist box (its
 * header, `control` px high or more; open in the wide layout (`listOpen`), with the list of videos in
 * the box, else closed) first, then the title block, then the tab bar;
 * exactly one panel shows, 240 px high or more; the two tabs of the video fit in the bar, each
 * `control` px high or more (to half a pixel), with its name whole. */
async function tabsAndPanel(page: Page, control: number, listOpen: boolean): Promise<void> {
  const title = await box(page.locator(".title-block"));
  const playlist = await box(page.locator(".playlist"));
  const header = await box(page.locator(".playlist .series"));
  expect(header.height).toBeGreaterThanOrEqual(control - 0.5);
  expect(inside(header, playlist)).toBe(true);
  const videos = page.getByRole("region", { name: "Videos" });
  if (listOpen) {
    await expect(videos).toBeVisible();
    expect(inside(await box(videos), playlist)).toBe(true);
  } else await expect(videos).toBeHidden();
  expect(playlist.y + playlist.height).toBeLessThanOrEqual(title.y + 0.5);
  expect(title.y + title.height).toBeLessThanOrEqual((await box(page.getByRole("tablist"))).y + 0.5);
  await expect(page.locator(".side .panel")).toHaveCount(2);
  await expect(shownPanel(page)).toHaveCount(1);
  const bar = await box(page.getByRole("tablist", { name: "Lists" }));
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveText(["Chapters", "Transcript"]);
  for (const tab of await tabs.all()) {
    const found = await box(tab);
    // To half a pixel: Firefox lays the bar out at 43.99997 px.
    expect(found.height, `${await tab.innerText()} is ${String(control)} px high`).toBeGreaterThanOrEqual(
      control - 0.5,
    );
    expect(inside(found, bar)).toBe(true);
    expect(await tab.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
  expect((await box(shownPanel(page))).height).toBeGreaterThanOrEqual(240);
}

/** Checks the column of the narrow, medium and short layouts: the player, then the playlist box
 * directly under it, the title block, the tab bar and the panel, from the top, with no horizontal
 * scroll. No header: the player is at the top of the page. The picture has the shape of the scene,
 * but in the short layout (`shaped` false). */
async function oneColumn(page: Page, shaped: boolean): Promise<Awaited<ReturnType<typeof parts>>> {
  const found = await parts(page);
  await expect(page.locator(".site-header")).toHaveCount(0);
  expect(found.player.y + found.player.height).toBeLessThanOrEqual(found.playlist.y);
  expect(found.playlist.y + found.playlist.height).toBeLessThanOrEqual(found.title.y);
  expect(found.title.y + found.title.height).toBeLessThanOrEqual(found.tabs.y);
  expect(found.tabs.y + found.tabs.height).toBeLessThanOrEqual(found.panel.y + 0.5);
  await tabsAndPanel(page, 44, false);
  if (shaped) await sceneShape(page);
  await noScroll(page, "at the start");
  return found;
}

/** Checks that the page does not scroll, and that the panel goes to the bottom of the viewport. */
async function fillsViewport(page: Page): Promise<void> {
  const { scroll, height } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollHeight,
    height: window.innerHeight,
  }));
  expect(scroll, "the page does not scroll").toBeLessThanOrEqual(height);
  const panel = await box(shownPanel(page));
  expect(Math.abs(panel.y + panel.height - height)).toBeLessThanOrEqual(1);
}

/** True when the one element of the shown panel that matches `selector` (the current block or
 * chapter) is inside the panel, to half a pixel, and the panel scrolled to it (`scrolled`). One
 * read in the page: during play the app makes the rows of the transcript and of the chapters again
 * when the build adds a chapter, so a row found in one read can be gone in the next. */
const currentInView = (page: Page, selector: string, scrolled: boolean): Promise<boolean> =>
  shownPanel(page).evaluate(
    (panel, [match, mustScroll]) => {
      const rows = panel.querySelectorAll(match);
      const row = rows[0];
      if (rows.length !== 1 || !row || (mustScroll && panel.scrollTop <= 0)) return false;
      const inner = row.getBoundingClientRect();
      const outer = panel.getBoundingClientRect();
      return (
        inner.width > 0 &&
        inner.top >= outer.top - 0.5 &&
        inner.left >= outer.left - 0.5 &&
        inner.bottom <= outer.bottom + 0.5 &&
        inner.right <= outer.right + 0.5
      );
    },
    [selector, scrolled] as const,
  );

/** Plays from the last block of the transcript (its panel does not show), then checks that the
 * Transcript tab shows the current block, and the Chapters tab the current chapter, with no scroll by the
 * user and no scroll of the page; then pauses. */
async function showsCurrent(page: Page, press: (target: Locator) => Promise<void>): Promise<void> {
  // The rows with times: a chapter that is not narrated yet has grey rows with no time (#1252).
  const cues = page.locator(".transcript .cue:not(.untimed)");
  await expect(cues.first()).toBeAttached({ timeout: 60_000 });
  // A click event on the time of the last block: the panel of the transcript does not show.
  await cues.last().locator(".at").dispatchEvent("click");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const scrollY = await page.evaluate(() => window.scrollY);
  await press(page.getByRole("tab", { name: "Transcript" }));
  await expect(shownPanel(page)).toHaveId("panel-transcript");
  // During play the current block changes, and between two blocks (or in a chapter that is not
  // drawn yet) no block is current: the check waits for a current block in view. The block is
  // under the first screen of the transcript: the panel scrolled to it.
  const block = (): Promise<boolean> => currentInView(page, ".cue[aria-current=true]", true);
  await expect.poll(block, { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(1_500);
  await expect.poll(block, { message: "the current block in view during play", timeout: 15_000 }).toBe(true);
  await press(page.getByRole("tab", { name: "Chapters" }));
  await expect(shownPanel(page)).toHaveId("panel-chapters");
  await expect.poll(() => currentInView(page, "button[aria-current=true]", false)).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  // The controls may have hidden during play: a click event on the play button of the bar.
  await page.locator("main .controls button.play").dispatchEvent("click");
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused");
  await expect(player(page)).toHaveAttribute("data-controls", "shown");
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
    return at != null && element.contains(at);
  });
  expect(hit, `${control.toString()} takes the pointer`).toBe(true);
}

/** The aula link of the control bar (#1253). */
const aulaLink = (page: Page): Locator => page.getByRole("link", { name: "aula", exact: true });

/** Checks that the row of buttons of the control bar fits: it does not overflow. */
async function rowFits(page: Page): Promise<void> {
  const row = page.locator(".controls .buttons");
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth), "the row of buttons fits").toBe(
    true,
  );
}

/** Checks the control bar over the bottom of the picture, and each control in it, the aula link
 * too, and that the row of buttons fits. With touch the center buttons are in the middle of the
 * picture, and the play button of the bar hides. */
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
  await reachable(page, aulaLink(page), touch);
  await rowFits(page);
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

/** Checks that each row of the open menu `menu` can be reached: it shows inside the menu, after a
 * scroll of the menu when it is higher than its room. Gives the box of the menu. */
async function rowsInside(menu: Locator): Promise<Box> {
  await expect(menu).toBeVisible();
  const sheet = await box(menu);
  for (const row of await menu.getByRole("menuitem").all()) {
    await row.scrollIntoViewIfNeeded();
    expect(inside(await box(row), sheet), `${row.toString()} is inside the menu`).toBe(true);
  }
  return sheet;
}

/** Opens the settings menu and its Advanced submenu, goes back, and opens the voice dialog with
 * `press`; gives the boxes of the menu and of the dialog, and closes the dialog (the menu closes
 * when the dialog opens). Each row of the menu and of the Advanced submenu can be reached. */
async function menus(page: Page, press: (target: Locator) => Promise<void>): Promise<{ menu: Box; dialog: Box }> {
  await press(page.getByRole("button", { name: "Settings" }));
  const main = page.getByRole("menu", { name: "Settings" });
  const sheet = await rowsInside(main);
  await noScroll(page, "with the menu open");
  await press(main.getByRole("menuitem", { name: "Advanced" }));
  const advanced = page.getByRole("menu", { name: "Advanced" });
  await rowsInside(advanced);
  await noScroll(page, "with the Advanced submenu open");
  await press(advanced.getByRole("menuitem", { name: "Back: Advanced" }));
  await press(main.getByRole("menuitem", { name: /^Narrator/ }));
  const dialog = page.getByRole("dialog", { name: "Narrator" });
  await expect(dialog).toBeVisible();
  const covered = await box(dialog);
  await noScroll(page, "with the voice dialog open");
  await press(dialog.getByRole("button", { name: "Close" }));
  await expect(dialog).toBeHidden();
  await expect(page.locator("#settings-menu")).toBeHidden();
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

test.describe("on a phone, 390 × 844, with touch", () => {
  test.use({ viewport: { width: 390, height: 844 }, ...touchDevice });

  test("the narrow layout: one column edge to edge, the controls for touch, the sheet, the full-screen dialog, the safe areas; turned, the short layout", async ({
    page,
    browserName,
  }) => {
    await open(page);

    await test.step("one column, edge to edge: the player, the title block, the tab bar and the panel; the page does not scroll, and the panel goes to the bottom", async () => {
      const found = await oneColumn(page, true);
      expect(found.player).toMatchObject({ x: 0, y: 0, width: 390 });
      await fillsViewport(page);
    });

    await test.step("a screen too short for the panel: the page scrolls, and the player sticks to the top", async () => {
      await page.setViewportSize({ width: 390, height: 560 });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await expect.poll(async () => (await box(player(page))).y).toBe(0);
      expect((await box(shownPanel(page))).height).toBeGreaterThanOrEqual(240);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });

    await test.step("the view switch is under the player and the title, above the tabs, in sight at 390 and 360 px; the article has no sideways scroll at 360 px", async () => {
      await viewSwitch(page, 44);
      await page.setViewportSize({ width: 360, height: 844 });
      await viewSwitch(page, 44);
      await article(page, () => Promise.resolve());
      await page.setViewportSize({ width: 390, height: 844 });
    });

    await test.step("the controls are over the picture, 44 px or more; mute and the volume slider hide", async () => {
      await controlsOverPicture(page, true);
      await expect(page.getByRole("button", { name: "Mute" })).toBeHidden();
      await expect(page.getByRole("slider", { name: "Volume" })).toBeHidden();
    });

    await test.step("at 360 px, the narrowest width, the aula link shows and the row of buttons fits", async () => {
      await page.setViewportSize({ width: 360, height: 844 });
      await controlsOverPicture(page, true);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(async () => (await box(player(page))).width).toBe(390);
    });

    await test.step("the settings menu is a sheet at the bottom of the viewport; the voice dialog covers it", async () => {
      const { menu, dialog } = await menus(page, tap);
      expect(menu).toMatchObject({ x: 0, width: 390 });
      expect(Math.abs(menu.y + menu.height - 844)).toBeLessThanOrEqual(1);
      expect(dialog).toEqual({ x: 0, y: 0, width: 390, height: 844 });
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
        expect((await edges(".controls .settings-button")).right).toBeLessThanOrEqual(390 - insets.right);
        expect((await edges(".controls .aula-link")).right).toBeLessThanOrEqual(390 - insets.right);
        const row = await edges(".chapters .row");
        expect(row.left).toBeGreaterThanOrEqual(insets.left);
        expect(row.right).toBeLessThanOrEqual(390 - insets.right);
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: 0, right: 0, bottom: 0 } });
        await cdp.detach();
      });

    await test.step("turned to 844 × 390, the player fills the viewport, and the title block, the tab bar and the panel are under it; turned back, the portrait layout returns", async () => {
      await page.setViewportSize({ width: 844, height: 390 });
      await expect.poll(() => box(player(page))).toEqual({ x: 0, y: 0, width: 844, height: 390 });
      expect(await box(picture(page))).toEqual({ x: 0, y: 0, width: 844, height: 390 });
      const bar = await box(page.locator(".controls"));
      expect(bar.y + bar.height).toBe(390);
      await oneColumn(page, false);
      await noScroll(page, "turned");
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(async () => (await box(player(page))).width).toBe(390);
      await oneColumn(page, true);
      await fillsViewport(page);
    });

    await test.step("the Transcript and the Chapters tabs show the current block and chapter during play, with no scroll of the page", async () => {
      await showsCurrent(page, tap);
    });
  });
});

test.describe("on a tablet, 768 × 1024, with touch", () => {
  test.use({ viewport: { width: 768, height: 1024 }, ...touchDevice });

  test("the medium layout: one centered column, the controls for touch, the menu in the player", async ({ page }) => {
    await open(page);

    await test.step("one column, centered, as wide as the player; the player as high as the viewport allows", async () => {
      const found = await oneColumn(page, true);
      const { x, width } = found.player;
      // 768 px wide less 48 px: the width, not the height of the viewport, limits the player.
      expect(width).toBe(720);
      expect(Math.abs(x - (768 - x - width))).toBeLessThanOrEqual(1);
      expect(Math.abs(found.title.width - width)).toBeLessThanOrEqual(1);
      expect(Math.abs(found.panel.width - width)).toBeLessThanOrEqual(1);
      await fillsViewport(page);
    });

    await test.step("the controls are over the picture, 44 px or more", async () => {
      await controlsOverPicture(page, true);
    });

    await test.step("the view switch is under the title, above the tabs, in sight", async () => {
      await viewSwitch(page, 44);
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

  test("the wide layout: the side column with the playlist box, the title block, the tabs and the panel, the controls for a mouse, the menu in the player", async ({
    page,
  }) => {
    await open(page);

    await test.step("no header; the player alone in its column, as high as the viewport; a side column of 360 px with the playlist box first, then the title block, the tab bar and the panel; the page does not scroll", async () => {
      await noScroll(page, "at the start");
      await expect(page.locator(".site-header")).toHaveCount(0);
      const found = await parts(page);
      const side = await box(page.locator(".side"));
      expect(side).toMatchObject({ x: 920, y: 0, width: 360, height: 800 });
      // 800 px high at 16:9 is 1422 px wide: the width of the column (920 less 24 px) limits it,
      // and it is centred in its column.
      expect(found.player.width).toBe(896);
      expect(found.player.x + found.player.width).toBeLessThanOrEqual(side.x);
      expect(Math.abs(found.player.x - (920 - found.player.x - found.player.width))).toBeLessThanOrEqual(1);
      expect(Math.abs(found.player.y - (800 - found.player.y - found.player.height))).toBeLessThanOrEqual(1);
      for (const part of [found.playlist, found.title, found.tabs, found.panel])
        expect(part.x >= side.x && part.x + part.width <= side.x + side.width + 0.5).toBe(true);
      expect(found.playlist.y + found.playlist.height).toBeLessThanOrEqual(found.title.y);
      expect(found.title.y + found.title.height).toBeLessThanOrEqual(found.tabs.y);
      expect(found.tabs.y + found.tabs.height).toBeLessThanOrEqual(found.panel.y + 0.5);
      await tabsAndPanel(page, 40, true);
      await sceneShape(page);
      const { scroll } = await page.evaluate(() => ({ scroll: document.documentElement.scrollHeight }));
      expect(scroll, "the page does not scroll").toBeLessThanOrEqual(800);
    });

    await test.step("the view switch is in the side column, above the tabs; the article has the side column of 360 px", async () => {
      await viewSwitch(page, 40);
      await article(page, async () => {
        const side = await box(page.locator('main[data-view="article"] > .side'));
        const width = await page.evaluate(() => document.documentElement.clientWidth);
        expect(side).toMatchObject({ y: 0, width: 360, height: 800 });
        expect(Math.abs(side.x + side.width - width)).toBeLessThanOrEqual(1);
        await expect(page.getByRole("list", { name: "Chapters" })).toBeVisible();
      });
    });

    await test.step("the playlist box starts open; its header closes the list with the focus on the header, and opens it in the box with the focus on the current video; the list scrolls in the box; its rows share the columns of the number and of the title", async () => {
      // The series of the video (Basics) has 5 videos: in a window 520 px high, still the wide
      // layout, the open list is higher than the box shows (40% of the height).
      await page.setViewportSize({ width: 1280, height: 520 });
      const header = page.locator(".playlist .series");
      const list = page.getByRole("region", { name: "Videos" });
      await expect(header).toHaveAttribute("aria-expanded", "true");
      await header.click();
      await expect(header).toHaveAttribute("aria-expanded", "false");
      await expect(header).toBeFocused();
      await expect(list).toBeHidden();
      await header.click();
      await expect(header).toHaveAttribute("aria-expanded", "true");
      await expect(list).toBeVisible();
      await expect(page.locator(".playlist-list .row[aria-current=true]")).toBeFocused();
      expect(inside(await box(list), await box(page.locator(".playlist")))).toBe(true);
      await expect(page.getByRole("tablist", { name: "Lists" })).toBeVisible();
      const title = await box(page.locator(".title-block"));
      await list.evaluate((panel) => panel.scrollBy(0, 300));
      await expect.poll(() => list.evaluate((panel) => panel.scrollTop)).toBeGreaterThan(0);
      expect(await box(page.locator(".title-block"))).toEqual(title);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const columns = await list.evaluate((panel) => {
        const left = (selector: string): number[] => [
          ...new Set(
            [...panel.querySelectorAll(selector)].map((element) => Math.round(element.getBoundingClientRect().left)),
          ),
        ];
        return { numbers: left(".row .number"), titles: left(".row .title") };
      });
      expect(columns.numbers).toHaveLength(1);
      expect(columns.titles).toHaveLength(1);
      await page.setViewportSize({ width: 1280, height: 800 });
    });

    await test.step("the controls are over the picture; no center buttons", async () => {
      await controlsOverPicture(page, false);
    });

    await test.step("in a window 360 px wide, with a mouse, the aula link hides and the row of buttons fits", async () => {
      await page.setViewportSize({ width: 360, height: 800 });
      await expect(aulaLink(page)).toBeHidden();
      await reachable(page, page.getByRole("button", { name: "Play", exact: true }), false);
      if (await page.evaluate(() => document.fullscreenEnabled))
        await reachable(page, page.getByRole("button", { name: "Full screen" }), false);
      await rowFits(page);
      await page.setViewportSize({ width: 1280, height: 800 });
      await expect(aulaLink(page)).toBeVisible();
    });

    await test.step("the settings menu is in the player; the voice dialog is in the viewport, at most 480 px wide", async () => {
      const { menu, dialog } = await menus(page, (target) => target.click());
      expect(inside(menu, await box(player(page)))).toBe(true);
      expect(inside(dialog, { x: 0, y: 0, width: 1280, height: 800 })).toBe(true);
      expect(dialog.width).toBeLessThanOrEqual(480);
    });

    await test.step("the Transcript and the Chapters tabs show the current block and chapter during play, with no scroll of the page", async () => {
      await showsCurrent(page, (target) => target.click());
    });
  });
});
