import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The page on a phone, a tablet and a desktop (#1039), on `aula web examples` with a fake narrator
// that answers at once (narrator-swap.ts), so CI downloads no model. One test for each viewport,
// on one page load, with a step for each check (#1035):
// - 360 × 740, the narrow layout, with touch: one column, edge to edge; then turned to 740 × 360;
// - 768 × 1024, the medium layout (a tablet), with touch: one column, centered;
// - 1280 × 800, the wide layout, with a mouse: the player, and a side column with the lists.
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
const seek = (page: Page): Locator => page.locator(".seek");
const chapterRows = (page: Page): Locator => page.getByRole("list", { name: "Chapters" }).getByRole("button");
const videoRows = (page: Page): Locator => page.getByRole("list", { name: "Videos" }).getByRole("button");

/** The position of the player, from the seek bar. */
const position = async (page: Page): Promise<number> => Number(await seek(page).inputValue());

/** Opens the page, with the first video chosen and its first picture drawn. */
async function open(page: Page): Promise<void> {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
  await expect(page.locator(".stage > canvas.frame")).toBeVisible({ timeout: 60_000 });
  await expect(chapterRows(page).nth(1)).toBeVisible({ timeout: 60_000 });
}

/** Checks that the page has no horizontal scroll. */
async function noScroll(page: Page, what: string): Promise<void> {
  const { scroll, width } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    width: window.innerWidth,
  }));
  expect(scroll, `no horizontal scroll ${what}`).toBeLessThanOrEqual(width);
}

/** The aspect ratio of the scene, as the player has it. */
const sceneRatio = (page: Page): Promise<number> =>
  page.locator("main").evaluate((main) => {
    const [width = 16, height = 9] = getComputedStyle(main).getPropertyValue("--aula-ratio").split("/").map(Number);
    return width / height;
  });

/** Checks that the picture's box has the aspect ratio of the scene, inside the player. */
async function picture(page: Page): Promise<void> {
  const canvas = await box(page.locator(".stage > canvas.frame"));
  expect(inside(canvas, await box(player(page)))).toBe(true);
  expect(Math.abs(canvas.width / canvas.height - (await sceneRatio(page)))).toBeLessThan(0.02);
}

/** Checks that `control` shows inside the player, that the element at its center is the control,
 * and, with touch, that it is 44 px or more. */
async function reachable(page: Page, control: Locator, touch: boolean): Promise<void> {
  await expect(control).toBeVisible();
  const found = await box(control);
  expect(inside(found, await box(player(page))), `${control.toString()} is inside the player`).toBe(true);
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

/** A touch of the seek bar at `share` of its width: a synthetic pointer event of `kind`. */
const touchSeek = (page: Page, kind: "pointerdown" | "pointermove" | "pointerup", share: number): Promise<void> =>
  seek(page).evaluate(
    (element, [type, at]) => {
      const rect = element.getBoundingClientRect();
      element.dispatchEvent(
        new PointerEvent(type, {
          pointerType: "touch",
          pointerId: 7,
          isPrimary: true,
          bubbles: true,
          clientX: rect.left + rect.width * at,
          clientY: rect.top + rect.height / 2,
        }),
      );
    },
    [kind, share] as const,
  );

/** Checks the label of the seek bar: it shows the time, the chapter and the state, inside the
 * player; its text. */
async function seekLabel(page: Page): Promise<string> {
  const label = page.locator(".track .tip");
  await expect(label).toBeVisible();
  await expect(label).toHaveText(/^\d+:\d\d · .+ · (Ready|Not made yet|.+….*)$/);
  expect(inside(await box(label), await box(player(page)))).toBe(true);
  return (await label.textContent()) ?? "";
}

/** The height of a row, and whether it has a lead and a title. */
const parts = (row: Locator) =>
  row.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    lead: element.querySelector(".lead") !== null,
    title: element.querySelector(".title") !== null,
  }));

/** Checks that the rows of the videos and of the chapters have the same height and the same
 * parts, and that a chapter row shows its start and its length. */
async function rows(page: Page): Promise<void> {
  const video = await parts(videoRows(page).first());
  const chapter = await parts(chapterRows(page).first());
  expect(video).toEqual(chapter);
  expect(video).toMatchObject({ lead: true, title: true });
  await expect(chapterRows(page).nth(1).locator(".lead")).toHaveText(/^\d+:\d\d$/);
  await expect(chapterRows(page).nth(1).locator(".trail")).toHaveText(/^\d+:\d\d$/);
}

/** The title block names the chosen video: the name of the current row of the videos. */
async function titleNamesChosen(page: Page): Promise<void> {
  const chosen = page.locator('nav ol button[aria-current="true"]');
  const name = await chosen.getAttribute("aria-label");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(name ?? "");
}

/** Sets the size of the captions to `size` in the settings menu, with `press` (a tap or a click). */
async function captionSize(page: Page, size: string, press: (target: Locator) => Promise<void>): Promise<void> {
  const settings = page.getByRole("button", { name: "Settings" });
  await press(settings);
  await press(page.getByRole("menuitem", { name: /^Captions/ }));
  await press(page.getByRole("menuitemradio", { name: size, exact: true }));
  await expect(page.getByRole("menuitemradio", { name: size, exact: true })).toHaveAttribute("aria-checked", "true");
  await press(settings);
  await expect(settings).toHaveAttribute("aria-expanded", "false");
}

/** Checks the caption at each size: inside the picture, above the bar while the controls show,
 * and of the font size of the layout. */
async function captions(page: Page, sizes: number[], press: (target: Locator) => Promise<void>): Promise<void> {
  const caption = page.locator(".stage .caption");
  for (const [index, size] of ["Small", "Medium", "Large"].entries()) {
    await captionSize(page, size, press);
    await expect(caption).toBeVisible();
    await expect(player(page)).toHaveAttribute("data-controls", "shown");
    const found = await box(caption);
    expect(
      inside(found, await box(page.locator(".stage > canvas.frame"))),
      `the ${size} caption is in the picture`,
    ).toBe(true);
    const bar = Math.min((await box(page.locator(".buttons"))).y, (await box(page.locator(".track"))).y);
    expect(found.y + found.height, `the ${size} caption is above the bar`).toBeLessThanOrEqual(bar + 0.5);
    const font = await caption.evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));
    expect(font).toBe(sizes[index]);
    expect(font).toBeGreaterThanOrEqual(13);
  }
  await captionSize(page, "Medium", press);
}

/** A tap on `target`. */
const tap = (target: Locator): Promise<void> => target.tap();

/** The checks of a touch viewport: the narrow and the medium layouts. */
async function touchPage(page: Page, layout: "narrow" | "medium"): Promise<void> {
  const main = page.locator("main");
  const viewport = page.viewportSize() ?? { width: 0, height: 0 };
  await open(page);

  await test.step("the layout: one column, in the order of the page; no horizontal scroll", async () => {
    await noScroll(page, "at the start");
    const header = await box(page.locator(".site-header"));
    const shown = await box(player(page));
    const title = await box(page.locator(".title-block"));
    const chapters = await box(page.locator(".side section.panel"));
    const videos = await box(page.locator(".side nav.panel"));
    expect(header.y).toBe(0);
    expect(header.y + header.height).toBeLessThanOrEqual(shown.y);
    expect(shown.y + shown.height).toBeLessThanOrEqual(title.y);
    expect(title.y + title.height).toBeLessThanOrEqual(chapters.y);
    expect(chapters.y + chapters.height).toBeLessThanOrEqual(videos.y);
    if (layout === "narrow") {
      expect(shown).toMatchObject({ x: 0, width: viewport.width });
    } else {
      // Centered, and as wide as the column.
      expect(Math.abs(shown.x - (viewport.width - shown.x - shown.width))).toBeLessThanOrEqual(1);
      expect(Math.abs(title.width - shown.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(chapters.width - shown.width)).toBeLessThanOrEqual(1);
    }
    await titleNamesChosen(page);
  });

  await test.step("the picture has the aspect ratio of the scene, inside the player", async () => {
    await picture(page);
  });

  await test.step("every control is inside the player, 44 px or more, and takes a tap", async () => {
    await expect(player(page)).toHaveAttribute("data-input", "touch");
    for (const name of ["Back 10 seconds", "Play", "Forward 10 seconds", "Captions", "Settings"])
      await reachable(page, page.getByRole("button", { name, exact: true }), true);
    if (await page.evaluate(() => document.fullscreenEnabled))
      await reachable(page, page.getByRole("button", { name: "Full screen" }), true);
    await reachable(page, seek(page), false);
    if (layout === "narrow") {
      await expect(page.getByRole("button", { name: "Mute" })).toBeHidden();
      await expect(page.getByRole("slider", { name: "Volume" })).toBeHidden();
    }
    // Back and forward move the position by 10 s.
    const start = await position(page);
    await tap(page.getByRole("button", { name: "Forward 10 seconds" }));
    await expect.poll(() => position(page)).toBeCloseTo(start + 10, 1);
    await tap(page.getByRole("button", { name: "Back 10 seconds" }));
    await expect.poll(() => position(page)).toBeCloseTo(start, 1);
    const captionButton = page.getByRole("button", { name: "Captions" });
    await tap(captionButton);
    await expect(captionButton).toHaveAttribute("aria-pressed", "false");
    await tap(captionButton);
    await expect(captionButton).toHaveAttribute("aria-pressed", "true");
    const settings = page.getByRole("button", { name: "Settings" });
    await tap(settings);
    await expect(settings).toHaveAttribute("aria-expanded", "true");
    await tap(settings);
    await expect(settings).toHaveAttribute("aria-expanded", "false");
    // The build is done before play: a wait for the build is not play, and shows the controls.
    await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
    await tap(page.getByRole("button", { name: "Play", exact: true }));
    await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  });

  await test.step("during play the controls hide after 3 s; a tap on the picture shows them, a second tap hides them", async () => {
    await expect(player(page)).toHaveAttribute("data-controls", "hidden");
    const shown = await box(player(page));
    const picturePoint = { x: shown.width * 0.2, y: shown.height * 0.2 };
    await player(page).tap({ position: picturePoint });
    await expect(player(page)).toHaveAttribute("data-controls", "shown");
    await player(page).tap({ position: picturePoint });
    await expect(player(page)).toHaveAttribute("data-controls", "hidden");
    await expect(main).toHaveAttribute("data-playback", "playing");
  });

  await test.step("a touch that holds the seek bar shows the label; the release seeks", async () => {
    await touchSeek(page, "pointerdown", 0.5);
    const first = await seekLabel(page);
    await touchSeek(page, "pointermove", 0.75);
    await expect(page.locator(".track .tip")).not.toHaveText(first);
    await seekLabel(page);
    const max = Number(await seek(page).getAttribute("max"));
    await touchSeek(page, "pointerup", 0.75);
    await expect(page.locator(".track .tip")).toBeHidden();
    // It plays on from there.
    await expect.poll(async () => Math.abs((await position(page)) - max * 0.75)).toBeLessThan(2);
  });

  await test.step("both lists: one row look, the current rows, the fold of the panels", async () => {
    const chapters = page.getByRole("button", { name: /^Chapters/ });
    const videos = page.getByRole("button", { name: /^Videos/ });
    await expect(chapters).toHaveAttribute("aria-expanded", "true");
    await expect(videos).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("list", { name: "Videos" })).toBeHidden();
    await tap(videos);
    await expect(videos).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("list", { name: "Videos" })).toBeVisible();
    await noScroll(page, "with both panels open");
    await rows(page);
    await expect(page.locator('nav ol button[aria-current="true"]')).toHaveCount(1);
    // A tap on a chapter seeks there, and the mark follows the position.
    const second = chapterRows(page).nth(1);
    await second.scrollIntoViewIfNeeded();
    await tap(second);
    await expect(second).toHaveAttribute("aria-current", "true");
    await expect(chapterRows(page).first()).not.toHaveAttribute("aria-current", "true");
    await expect(chapters).toHaveText(/^Chapters · 2 \/ \d+/);
    await tap(chapters);
    await expect(chapters).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("list", { name: "Chapters" })).toBeHidden();
    await tap(chapters);
    await expect(page.getByRole("list", { name: "Chapters" })).toBeVisible();
  });

  await test.step("the menus fit: the settings menu, and the voice dialog", async () => {
    await player(page).scrollIntoViewIfNeeded();
    // Paused, the controls always show.
    if ((await player(page).getAttribute("data-controls")) !== "shown")
      await player(page).tap({ position: { x: 10, y: 10 } });
    await tap(page.getByRole("button", { name: "Pause", exact: true }));
    await expect(main).toHaveAttribute("data-playback", "paused");
    await tap(page.getByRole("button", { name: "Settings" }));
    const menu = page.getByRole("menu", { name: "Settings" });
    await expect(menu).toBeVisible();
    const sheet = await box(menu);
    if (layout === "narrow") {
      expect(sheet).toMatchObject({ x: 0, width: viewport.width });
      expect(Math.abs(sheet.y + sheet.height - viewport.height)).toBeLessThanOrEqual(1);
    } else expect(inside(sheet, await box(player(page)))).toBe(true);
    for (const row of await menu.getByRole("menuitem").all()) expect(inside(await box(row), sheet)).toBe(true);
    await noScroll(page, "with the menu open");
    await tap(menu.getByRole("menuitem", { name: /^Narrator/ }));
    const dialog = page.getByRole("dialog", { name: "Narrator" });
    await expect(dialog).toBeVisible();
    const covered = await box(dialog);
    if (layout === "narrow") expect(covered).toEqual({ x: 0, y: 0, ...viewport });
    else expect(inside(covered, { x: 0, y: 0, ...viewport })).toBe(true);
    await noScroll(page, "with the voice dialog open");
    await tap(dialog.getByRole("button", { name: "Close" }));
    await expect(dialog).toBeHidden();
  });

  await test.step("captions are readable at each size", async () => {
    // Pause where a caption shows, not at the place where the menus step paused.
    await tap(page.getByRole("button", { name: "Play", exact: true }));
    await expect(main).toHaveAttribute("data-playback", "playing");
    await expect(page.locator(".stage .caption")).toBeVisible({ timeout: 60_000 });
    if ((await player(page).getAttribute("data-controls")) !== "shown")
      await player(page).tap({ position: { x: 10, y: 10 } });
    await tap(page.getByRole("button", { name: "Pause", exact: true }));
    await expect(main).toHaveAttribute("data-playback", "paused");
    await captions(page, layout === "narrow" ? [13, 15, 18] : [15, 18, 24], tap);
  });

  await test.step("a tap on another video chooses it", async () => {
    const other = videoRows(page).nth(1);
    await other.scrollIntoViewIfNeeded();
    await tap(other);
    await expect(other).toHaveAttribute("aria-current", "true");
    await titleNamesChosen(page);
    await expect(page.getByRole("button", { name: /^Videos/ })).toHaveAttribute("aria-expanded", "true");
  });
}

test.describe("on a phone, 360 × 740, with touch", () => {
  test.use({
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    isMobile: async ({ browserName }, use) => {
      await use(browserName !== "firefox");
    },
  });

  test("the narrow layout: one column, the controls for touch, the lists, the menus and the rotation", async ({
    page,
  }) => {
    test.setTimeout(2 * 60_000);
    await touchPage(page, "narrow");

    await test.step("the player sticks to the top in portrait", async () => {
      await page.evaluate(() => window.scrollTo(0, 400));
      await expect.poll(async () => (await box(player(page))).y).toBe(0);
      await page.evaluate(() => window.scrollTo(0, 0));
    });

    await test.step("turned to 740 × 360, the player fills the viewport; turned back, the portrait layout returns", async () => {
      // The picture of the video that the last step chose.
      await expect(page.locator(".stage > canvas.frame")).toBeVisible({ timeout: 60_000 });
      await page.setViewportSize({ width: 740, height: 360 });
      await expect.poll(() => box(player(page))).toEqual({ x: 0, y: 0, width: 740, height: 360 });
      await expect(page.locator(".site-header")).toBeHidden();
      expect(await box(page.locator(".stage > canvas.frame"))).toEqual({ x: 0, y: 0, width: 740, height: 360 });
      await noScroll(page, "turned");
      await page.setViewportSize({ width: 360, height: 740 });
      await expect(page.locator(".site-header")).toBeVisible();
      await expect.poll(async () => (await box(player(page))).width).toBe(360);
      await picture(page);
    });
  });
});

test.describe("on a tablet, 768 × 1024, with touch", () => {
  test.use({
    viewport: { width: 768, height: 1024 },
    hasTouch: true,
    isMobile: async ({ browserName }, use) => {
      await use(browserName !== "firefox");
    },
  });

  test("the medium layout: one centered column, the controls for touch, the lists and the menus", async ({ page }) => {
    test.setTimeout(2 * 60_000);
    await touchPage(page, "medium");
  });
});

test.describe("on a desktop, 1280 × 800, with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("the wide layout: the side column, the controls for a mouse, the lists, the menu and the keys", async ({
    page,
  }) => {
    test.setTimeout(2 * 60_000);
    const main = page.locator("main");
    await open(page);

    await test.step("the layout: the header across the top, the lists in the side column; no horizontal scroll", async () => {
      await noScroll(page, "at the start");
      const header = await box(page.locator(".site-header"));
      const side = await box(page.locator(".side"));
      const shown = await box(player(page));
      const title = await box(page.locator(".title-block"));
      const chapters = await box(page.locator(".side section.panel"));
      const videos = await box(page.locator(".side nav.panel"));
      expect(header).toMatchObject({ x: 0, y: 0, width: 1280 });
      expect(side).toMatchObject({ x: 920, width: 360 });
      expect(side.y).toBeGreaterThanOrEqual(header.y + header.height);
      // The panels are in the side column, which scrolls on its own.
      for (const panel of [chapters, videos])
        expect(panel.x >= side.x && panel.x + panel.width <= side.x + side.width + 0.5).toBe(true);
      expect(chapters.y).toBeGreaterThanOrEqual(side.y);
      expect(chapters.y + chapters.height).toBeLessThanOrEqual(videos.y);
      expect(shown.x + shown.width).toBeLessThanOrEqual(side.x);
      expect(shown.y + shown.height).toBeLessThanOrEqual(title.y);
      await titleNamesChosen(page);
      // Both lists show, and the heads are not buttons.
      await expect(page.getByRole("list", { name: "Chapters" })).toBeVisible();
      await expect(page.getByRole("list", { name: "Videos" })).toBeVisible();
      await expect(page.getByRole("button", { name: /^(Chapters|Videos)/ })).toHaveCount(0);
    });

    await test.step("the picture has the aspect ratio of the scene, inside the player", async () => {
      await picture(page);
    });

    await test.step("every control is inside the player and takes a click; no center buttons", async () => {
      await expect(player(page)).toHaveAttribute("data-input", "mouse");
      await expect(page.locator(".center")).toBeHidden();
      for (const name of ["Mute", "Captions", "Settings", "Play"])
        await reachable(page, page.getByRole("button", { name, exact: true }), false);
      if (await page.evaluate(() => document.fullscreenEnabled))
        await reachable(page, page.getByRole("button", { name: "Full screen" }), false);
      await reachable(page, page.getByRole("slider", { name: "Volume" }), false);
      await reachable(page, seek(page), false);
      const mute = page.getByRole("button", { name: "Mute" });
      await mute.click();
      await expect(mute).toHaveAttribute("aria-pressed", "true");
      await mute.click();
      await expect(mute).toHaveAttribute("aria-pressed", "false");
      const settings = page.getByRole("button", { name: "Settings" });
      await settings.click();
      await expect(settings).toHaveAttribute("aria-expanded", "true");
      // The menu is inside the player.
      expect(inside(await box(page.getByRole("menu", { name: "Settings" })), await box(player(page)))).toBe(true);
      await settings.click();
      await expect(settings).toHaveAttribute("aria-expanded", "false");
      // The build is done before play: a wait for the build is not play, and shows the controls.
      await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
      await page.getByRole("button", { name: "Play", exact: true }).click();
      await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
    });

    await test.step("during play the controls hide after 3 s; a move shows them, and a click on the picture pauses", async () => {
      const shown = await box(player(page));
      await page.mouse.move(shown.x + shown.width * 0.3, shown.y + shown.height * 0.3);
      await expect(player(page)).toHaveAttribute("data-controls", "shown");
      await expect(player(page)).toHaveAttribute("data-controls", "hidden");
      await page.mouse.move(shown.x + shown.width * 0.35, shown.y + shown.height * 0.3);
      await expect(player(page)).toHaveAttribute("data-controls", "shown");
      // The mouse leaves the player: they hide at once.
      await page.mouse.move(shown.x + shown.width * 0.3, shown.y + shown.height + 40);
      await expect(player(page)).toHaveAttribute("data-controls", "hidden");
      await page.mouse.click(shown.x + shown.width * 0.3, shown.y + shown.height * 0.3);
      await expect(main).toHaveAttribute("data-playback", "paused");
      // Paused, they show even with the mouse out of the player.
      await page.mouse.move(shown.x + shown.width * 0.3, shown.y + shown.height + 40);
      await expect(player(page)).toHaveAttribute("data-controls", "shown");
    });

    await test.step("a hover on the seek bar shows the label; a click seeks", async () => {
      const bar = await box(seek(page));
      await page.mouse.move(bar.x + bar.width * 0.6, bar.y + bar.height / 2);
      await seekLabel(page);
      const max = Number(await seek(page).getAttribute("max"));
      await page.mouse.click(bar.x + bar.width * 0.6, bar.y + bar.height / 2);
      await expect.poll(async () => Math.abs((await position(page)) - max * 0.6)).toBeLessThan(1);
      await page.mouse.move(bar.x + bar.width * 0.6, bar.y - 200);
      await expect(page.locator(".track .tip")).toBeHidden();
    });

    await test.step("both lists: one row look, the current rows in view, a click on a chapter", async () => {
      await rows(page);
      const side = await box(page.locator(".side"));
      const current = page.locator('.chapters button[aria-current="true"]');
      await expect(current).toHaveCount(1);
      expect(inside(await box(current), side)).toBe(true);
      expect(inside(await box(page.locator('nav ol button[aria-current="true"]')), side)).toBe(true);
      const first = chapterRows(page).first();
      await first.click();
      await expect(first).toHaveAttribute("aria-current", "true");
      await expect(page.locator(".side .panel-name").first()).toHaveText(/^Chapters · 1 \/ \d+/);
    });

    await test.step("captions are readable at each size", async () => {
      // Pause where a caption shows.
      await expect(page.locator(".stage .caption")).toBeVisible({ timeout: 60_000 });
      await page.keyboard.press("Shift");
      await page.getByRole("button", { name: "Pause", exact: true }).focus();
      await page.keyboard.press("Enter");
      await expect(main).toHaveAttribute("data-playback", "paused");
      await captions(page, [15, 18, 24], (target) => target.click());
    });

    await test.step("the keys: Space, Left, Right, M and C", async () => {
      await page.locator(".title-block").click();
      const start = await position(page);
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => position(page)).toBeCloseTo(start + 10, 1);
      await page.keyboard.press("ArrowLeft");
      await expect.poll(() => position(page)).toBeCloseTo(start, 1);
      await page.keyboard.press("m");
      await expect(page.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("m");
      await expect(page.getByRole("button", { name: "Mute" })).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("c");
      await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "false");
      await page.keyboard.press("c");
      await expect(page.getByRole("button", { name: "Captions" })).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press(" ");
      await expect(main).toHaveAttribute("data-playback", /^(starting|playing)$/);
      await page.keyboard.press(" ");
      await expect(main).toHaveAttribute("data-playback", "paused");
    });

    await test.step("a click on another video chooses it", async () => {
      const other = videoRows(page).nth(1);
      await other.click();
      await expect(other).toHaveAttribute("aria-current", "true");
      await titleNamesChosen(page);
    });
  });
});
