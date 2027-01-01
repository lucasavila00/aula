import type { Locator, Page } from "@playwright/test";

import { expect, test } from "@playwright/test";
import { clickToHear } from "../click-browser.ts";
import { holdClose, press } from "../controls.ts";

// The settings menu of the player keeps each row on one line (#1026), on the site of
// the fixtures. The voice is a fake that speaks at once, so CI
// downloads no model. The
// values of the rows come from a kept setting: the values, their names and their tooltips are
// tested with no browser (src/ui/ of aula-player, #1049). Only the layout needs a browser.

/** The narrowest width of the page (a phone, #1039: there the menu is a bottom sheet), and a
 * desktop width. */
const WIDTHS = [
  { name: "the narrowest width", viewport: { width: 360, height: 740 } },
  { name: "a desktop width", viewport: { width: 1280, height: 800 } },
];

/** The Captions row of the open settings menu `menu`: it has the longest value of the menu. */
const captions = (menu: Locator): Locator => menu.getByRole("menuitem", { name: /^Captions/ });

/** Waits for the splash to go: the player is ready. */
const ready = async (page: Page): Promise<void> => {
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
};

/** Opens the settings menu with a click. */
const openMenu = async (page: Page): Promise<Locator> => {
  await press(page.getByRole("button", { name: "Settings" }));
  const menu = page.getByRole("menu", { name: "Settings" });
  await expect(menu).toBeVisible();
  return menu;
};

/** Opens the settings menu with a click, then its Advanced submenu (#1245): the Appearance row is
 * there. */
const openAdvanced = async (page: Page): Promise<Locator> => {
  await (await openMenu(page)).getByRole("menuitem", { name: "Advanced" }).click();
  const menu = page.getByRole("menu", { name: "Advanced" });
  await expect(menu).toBeVisible();
  return menu;
};

/** For each element of `selector` that shows on the page: its text, and true when it is one line
 * (its height is less than one and a half of its line). */
const lines = (page: Page, selector: string): Promise<[string, boolean][]> =>
  page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element): [string, boolean] => {
        const style = getComputedStyle(element);
        const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
        return [element.textContent, element.getBoundingClientRect().height < line * 1.5];
      }),
  );

/** Checks that each row of the panel `panel` of the open settings menu is one line: its name and
 * its value, with the same height for each row. */
const oneLine = async (page: Page, menu: Locator, panel: "main" | "advanced"): Promise<void> => {
  for (const [text, single] of await lines(
    page,
    `#settings-menu [data-panel=${panel}] .name, #settings-menu [data-panel=${panel}] .value`,
  ))
    expect(single, `"${text}" is one line`).toBe(true);
  const heights = await menu
    .getByRole("menuitem")
    .evaluateAll((rows) =>
      rows.filter((row) => row.getClientRects().length > 0).map((row) => row.getBoundingClientRect().height),
    );
  expect(new Set(heights).size).toBe(1);
};

/** At each width, each row of the settings menu and of its Advanced submenu is one line, with the
 * value `value` in the Captions row. */
const eachWidth = async (page: Page, value: string): Promise<void> => {
  for (const { name, viewport } of WIDTHS) {
    await test.step(`at ${name}, each row of the settings menu is one line, with "${value}" in the Captions row`, async () => {
      await page.setViewportSize(viewport);
      const menu = await openMenu(page);
      await expect(captions(menu).locator(".value")).toHaveText(value);
      await oneLine(page, menu, "main");
      await page.keyboard.press("Escape");
      await oneLine(page, await openAdvanced(page), "advanced");
      await page.keyboard.press("Escape");
    });
  }
};

// The tests share one page, in order: it opens once, at the narrowest width, and each test sets
// the width or mode it needs. The style of a narrow menu stays on the page: the ellipsis test
// below adds it, and its reload takes it away.
test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  const [narrowest] = WIDTHS;
  if (!narrowest) throw new Error("no width");
  await page.setViewportSize(narrowest.viewport);
  await clickToHear(page);
  await page.goto("/bank-funding-and-solvency/");
});

test.afterAll(async () => {
  await page.close();
});

// One page for each value of the Captions row: the video's, then the longest one that a viewer keeps. The style of a narrow menu stays on the page: the ellipsis is last on
// the first page, and the reload takes the style away.
test("each row of the settings menu is one line at each width, and a value too long for its row ends with an ellipsis", async () => {
  await ready(page);
  await eachWidth(page, "Auto · On · Medium");
  await test.step("a value too long for its row ends with an ellipsis, and the name of the row has its full text", async () => {
    // A menu narrower than its rows: the value of the Captions row does not fit.
    await page.addStyleTag({ content: ".settings-menu { max-width: 150px !important; min-width: 0 !important; }" });
    const menu = await openMenu(page);
    const row = captions(menu);
    const value = row.locator(".value");
    await expect(value).toHaveText("Auto · On · Medium");
    expect(
      await value.evaluate((element) => ({
        cut: element.scrollWidth > element.clientWidth,
        overflow: getComputedStyle(element).textOverflow,
      })),
    ).toEqual({ cut: true, overflow: "ellipsis" });
    await expect(row).toHaveAccessibleName("Captions: Auto · On · Medium");
    await oneLine(page, menu, "main");
  });
  await page.evaluate(() => localStorage.setItem("aula.captions", '{"on":true,"size":"large"}'));
  await page.reload();
  await ready(page);
  await eachWidth(page, "On · Large");
});

/** The mode of the page, its background colour (`bg-page-bg` on the body, #2156) and the color
 * scheme of the document. */
const pageMode = (target: Page): Promise<{ mode: string | null | undefined; background: string; scheme: string }> =>
  target.evaluate(() => {
    const root = document.documentElement;
    return {
      mode: root.getAttribute("data-mode"),
      background: getComputedStyle(document.body).backgroundColor,
      scheme: getComputedStyle(root).colorScheme,
    };
  });

/** The accent of the page and the colour of the player box. */
const themeColors = async (target: Page): Promise<{ accent: string; stage: string }> => ({
  accent: await target.locator("main").evaluate((main) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--aula-accent)";
    main.append(probe);
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }),
  stage: await target.locator(".player").evaluate((player) => getComputedStyle(player).backgroundColor),
});

const LIGHT = { mode: "light", background: "rgb(242, 242, 247)", scheme: "light" };
const DARK = { mode: "dark", background: "rgb(8, 9, 11)", scheme: "dark" };

// The Appearance row (#1214): Auto follows the browser's `prefers-color-scheme`, a pick keeps the
// viewer's mode across pages, and the reset is Auto again. The page in dark has the dark tokens.
test("the page shows in the browser's mode, and the Appearance row picks Light or Dark", async () => {
  await page.emulateMedia({ colorScheme: "dark" });
  await ready(page);
  await expect.poll(() => pageMode(page)).toEqual(DARK);
  // Auto follows a change of the browser's mode, with no reload.
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => pageMode(page)).toEqual(LIGHT);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => pageMode(page)).toEqual(DARK);
  const menu = await openAdvanced(page);
  const row = menu.getByRole("menuitem", { name: /^Appearance/ });
  await expect(row).toHaveAccessibleName("Appearance: Auto · Dark");
  await row.click();
  await expect(page.getByRole("menuitem", { name: "Auto · Dark", exact: true })).toBeVisible();
  await page.getByRole("menuitemradio", { name: "Light" }).click();
  expect(await pageMode(page)).toEqual(LIGHT);
  expect(await page.evaluate(() => localStorage.getItem("aula.mode"))).toBe('{"mode":"light"}');
  // The viewer's mode holds on a new page in a dark browser.
  await page.reload();
  await ready(page);
  expect(await pageMode(page)).toEqual(LIGHT);
  await openAdvanced(page);
  await page.getByRole("menuitem", { name: "Appearance: Light" }).click();
  await page.getByRole("menuitem", { name: "Auto · Dark", exact: true }).click();
  expect(await pageMode(page)).toEqual(DARK);
  expect(await page.evaluate(() => localStorage.getItem("aula.mode"))).toBeNull();
  // The accent of the page is aula's in each mode, for each video (#2814). The player box
  // is dark in each mode, also for a video with a light picture (#2823).
  await expect.poll(() => themeColors(page)).toEqual({ accent: "rgb(138, 180, 248)", stage: "rgb(15, 19, 24)" });
  await page.goto("/light-theme/");
  await ready(page);
  await expect.poll(() => themeColors(page)).toEqual({ accent: "rgb(138, 180, 248)", stage: "rgb(15, 19, 24)" });
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => themeColors(page)).toEqual({ accent: "rgb(11, 87, 208)", stage: "rgb(15, 19, 24)" });
});

// The canvas of the picture fills the player, which is wider than the picture on a phone held
// sideways and in full screen. The bars are transparent there: the dark player box shows (#2823).
test("the bars beside a light picture are dark", async () => {
  await page.setViewportSize({ width: 900, height: 360 });
  await page.goto("/light-theme/");
  await ready(page);
  const pixels = (): Promise<{ bars: number[][]; middle: number[] }> =>
    page.locator("canvas.frame").evaluate((canvas) => {
      const copy = document.createElement("canvas").getContext("2d");
      if (!(canvas instanceof HTMLCanvasElement) || !copy) return { bars: [], middle: [] };
      copy.canvas.width = canvas.width;
      copy.canvas.height = canvas.height;
      copy.drawImage(canvas, 0, 0);
      const at = (x: number): number[] => [...copy.getImageData(x, 20, 1, 1).data];
      return { bars: [at(4), at(canvas.width - 5)], middle: at(canvas.width / 2) };
    });
  await expect.poll(pixels).toEqual({
    bars: [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    middle: [246, 241, 231, 255],
  });
});

// The splash paints in the mode of the page before the app's script runs (#1214): the browser's
// mode, else the viewer's kept mode. The scripts of the app do not load here, so only the inline
// script of the HTML sets the mode.
test("the splash shows in the viewer's mode before the app's script runs", async () => {
  await page.route("**/*.js", (route) => route.abort());
  await page.emulateMedia({ colorScheme: "dark" });
  const splash = (): Promise<{ mode: string | null | undefined; background: string }> =>
    page.evaluate(() => ({
      mode: document.documentElement.getAttribute("data-mode"),
      background: getComputedStyle(document.getElementById("splash") ?? document.body).backgroundColor,
    }));
  await page.goto("/");
  expect(await splash()).toEqual({ mode: "dark", background: "rgb(8, 9, 11)" });
  await page.evaluate(() => localStorage.setItem("aula.mode", '{"mode":"light"}'));
  await page.reload();
  expect(await splash()).toEqual({ mode: "light", background: "rgb(242, 242, 247)" });
});

test("a dialog opens with the focus in it, and gives the focus back to the settings button; in full screen it shows in the player, and Escape closes only the dialog", async () => {
  // The test before this one stops the scripts of the page.
  await page.unrouteAll();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/bank-funding-and-solvency/");
  await ready(page);
  const settings = page.getByRole("button", { name: "Settings" });
  const info = page.getByRole("dialog", { name: "Info" });
  await test.step("the Info dialog, with the keyboard", async () => {
    await settings.focus();
    await page.keyboard.press("Enter");
    // Advanced is the last row of the menu, and Info is the last row of Advanced.
    for (const key of ["ArrowUp", "Enter", "End"]) await page.keyboard.press(key);
    await expect(page.getByRole("menuitem", { name: "Info" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(info).toBeVisible();
    expect(await info.evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(info).toBeHidden();
    await expect(settings).toBeFocused();
  });
  await test.step("a menu that opens while the dialog closes keeps the focus, and Escape closes it", async () => {
    await (await openAdvanced(page)).getByRole("menuitem", { name: "Info" }).click();
    await expect(info).toBeVisible();
    // The dialog gives the focus back at the end of its transition: the menu opens before that.
    const facts = page.locator(".build-facts");
    const endClose = await holdClose(page.locator("[role=dialog]").filter({ has: facts }));
    await page.keyboard.press("Escape");
    const menu = await openMenu(page);
    await expect(facts).toHaveCount(1);
    await endClose();
    await expect(facts).toHaveCount(0);
    await expect(menu.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(settings).toBeFocused();
  });
  await test.step("the Info dialog in full screen", async () => {
    await press(page.getByRole("button", { name: "Full screen" }));
    await expect.poll(() => page.evaluate(() => document.fullscreenElement != null)).toBe(true);
    const menu = await openAdvanced(page);
    await menu.getByRole("menuitem", { name: "Info" }).click();
    await expect(info).toBeVisible();
    expect(await info.evaluate((dialog) => document.fullscreenElement?.contains(dialog))).toBe(true);
    // Escape out of full screen is a key of the browser, and Playwright sends keys to the page: the
    // dialog takes this one.
    await page.keyboard.press("Escape");
    await expect(info).toBeHidden();
    await expect(settings).toBeFocused();
    expect(await page.evaluate(() => document.fullscreenElement != null)).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
  });
});

test("while a menu is open, a click or a tap in the player beside it only closes the menu", async ({ browser }) => {
  for (const touch of [false, true]) {
    await test.step(touch ? "a finger on a phone" : "a mouse", async () => {
      await using context = await browser.newContext({
        hasTouch: touch,
        isMobile: touch,
        viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
      });
      const own = await context.newPage();
      await clickToHear(own);
      await own.goto("/bank-funding-and-solvency/");
      await ready(own);
      const main = own.locator("main");
      const player = own.locator("main .player");
      const menu = own.locator("main [role=menu]").filter({ visible: true });
      const box = async () => (await player.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
      /** Clicks or taps the point of the player at the share `x` of its width and `y` of its height. */
      const hit = async (x: number, y: number): Promise<void> => {
        const { width, height } = await box();
        const position = { x: width * x, y: height * y };
        await (touch ? player.tap({ position }) : player.click({ position }));
      };
      await hit(0.5, 0.5);
      await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
      const settings = own.getByRole("button", { name: "Settings" });
      // The picture, and the button in the middle of it, which a finger has.
      for (const x of [0.1, 0.5]) {
        if (touch && (await player.getAttribute("data-controls")) === "hidden") await hit(0.1, 0.2);
        await (touch ? settings.tap() : press(settings));
        await expect(menu).toBeVisible();
        await hit(x, x === 0.5 ? 0.5 : 0.2);
        await expect(menu).toHaveCount(0);
        await expect(main).toHaveAttribute("data-playback", "playing");
      }
      if (touch) return;
      // The player's own menu, and a control of the bar.
      await player.click({ button: "right", position: { x: 200, y: 100 } });
      await expect(menu).toBeVisible();
      const { x, y } = (await own.locator("main .play").boundingBox()) ?? { x: 0, y: 0 };
      await own.mouse.click(x + 5, y + 5);
      await expect(menu).toHaveCount(0);
      await expect(main).toHaveAttribute("data-playback", "playing");
      // The settings button closes its own menu.
      for (const count of [1, 0]) {
        await press(settings);
        await expect(menu).toHaveCount(count);
      }
      await expect(main).toHaveAttribute("data-playback", "playing");
      await hit(0.1, 0.2);
      await expect(main).toHaveAttribute("data-playback", "paused");
    });
  }
});
