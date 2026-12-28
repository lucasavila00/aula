import type { Page } from "@playwright/test";

import { chaptersTab, openPlaylist, playlistItems } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fakeVoice, quietVoice } from "../fake-voice.ts";
import { press } from "../controls.ts";

// The look of the player (#987), on a fixture video of the pages site, in Chromium:
// - the contrast of its colors, from the computed styles, on WCAG 2.2 AA: text 4.5:1 or more;
//   icons, the seek track, the chapter gaps and the focus ring 3:1 or more. The control bar is on
//   its scrim over the picture, whose colours come from the theme (#1157): its colours are checked
//   over a white and over a black picture;
// - the place and the colour of the captions (#1159), drawn on the picture by the render worker:
//   by default 8 % of the picture above its bottom edge, and above the bar while the controls
//   show; the settings menu makes them yellow;
// - its cost while it plays, from the performance metrics of Chromium (the DevTools protocol): 2
//   layouts a second or fewer while it plays, none while it is paused, and none when the settings
//   menu opens or closes.
// The voice is a fake (fake-voice.ts), so CI downloads no
// model. The colors are the same in each browser, and only Chromium has the metrics.

/** The long fixture video of `fixtures/pages/`, with chapters and captions. */
const VIDEO = "A Long Music Video";

test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await open(page);
});

test.afterAll(async () => {
  // A failed beforeAll opened no page.
  await page?.close();
});

/** Opens the video; it plays. */
async function open(target: Page): Promise<void> {
  await fakeVoice(target, quietVoice, 50);
  await target.goto("/a-long-music-video/");
  await openPlaylist(target);
  await playlistItems(target).filter({ hasText: VIDEO }).click();
  const main = target.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-working", "false", { timeout: 60_000 });
}

/** A pair of colors to check: what shows, on what, and the least contrast it needs. */
interface Pair {
  name: string;
  /** The element and the CSS property of the color that shows. */
  fg: [selector: string, property: string, pseudo?: string | null | undefined];
  /** The element whose background is under it. */
  bg: string;
  least: number;
  /** The control bar: under it is the scrim of the bar (`--aula-scrim`) over the picture, whose
   * colours come from the theme of the video. The ratio is the lower one over a white and over a
   * black picture. */
  bar?: true | null | undefined;
}

/** The contrast of each pair, from the computed colors of the page. */
async function contrasts(target: Page, pairs: Pair[]): Promise<{ name: string; ratio: number; least: number }[]> {
  return target.evaluate((given) => {
    type Rgba = [number, number, number, number];
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const parse = (color: string): Rgba => {
      const hex = /^#(\w\w)(\w\w)(\w\w)(\w\w)?$/.exec(color.trim());
      if (hex) {
        const [r = 0, g = 0, b = 0, a = 255] = hex.slice(1).map((part) => (part ? Number.parseInt(part, 16) : 255));
        return [r, g, b, a / 255];
      }
      const [r = 0, g = 0, b = 0, a = 1] = (color.match(/[\d.]+/g) ?? []).map(Number);
      // A `color-mix` computes to `color(srgb r g b)`, with channels from 0 to 1.
      if (color.startsWith("color(srgb")) return [r * 255, g * 255, b * 255, color.includes("/") ? a : 1];
      return [r, g, b, color.startsWith("rgba") ? a : 1];
    };
    const over = ([r, g, b, a]: Rgba, [R, G, B]: Rgba): Rgba => [
      r * a + R * (1 - a),
      g * a + G * (1 - a),
      b * a + B * (1 - a),
      1,
    ];
    /** The background that shows under `element`: its own, over the ones of its ancestors. */
    const background = (element: Element | null | undefined): Rgba => {
      const layers: Rgba[] = [];
      for (let at = element; at; at = at.parentElement) {
        const color = parse(getComputedStyle(at).backgroundColor);
        if (color[3] > 0) layers.push(color);
        if (color[3] === 1) break;
      }
      return layers.reduceRight<Rgba>((under, layer) => over(layer, under), [255, 255, 255, 1]);
    };
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
    const linear = (v: number): number => {
      const s = v / 255;
      return s <= 0.040_45 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = ([r, g, b]: Rgba): number => {
      return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
    };
    /** The contrast of the color `shown` on the background `under`. */
    const contrast = (shown: Rgba, under: Rgba): number => {
      const [one, two] = [luminance(over(shown, under)), luminance(under)];
      return (Math.max(one, two) + 0.05) / (Math.min(one, two) + 0.05);
    };
    return given.map(({ name, fg: [selector, property, pseudo], bg, least, bar }) => {
      const element = document.querySelector(selector);
      const backdrop = document.querySelector(bg);
      if (!element || !backdrop) throw new Error(`no ${selector} or ${bg}`);
      const shown = parse(getComputedStyle(element, pseudo).getPropertyValue(property));
      const scrim = parse(getComputedStyle(backdrop).getPropertyValue("--aula-scrim"));
      const unders: Rgba[] = bar
        ? [over(scrim, [255, 255, 255, 1]), over(scrim, [0, 0, 0, 1])]
        : [background(backdrop)];
      const ratio = Math.min(...unders.map((under) => contrast(shown, under)));
      return { name, ratio: Math.round(ratio * 100) / 100, least };
    });
  }, pairs);
}

test("the colors of the player and of the page have the contrast of WCAG 2.2 AA", async () => {
  test.setTimeout(3 * 60_000);
  const text = 4.5;
  const shape = 3;
  const pairs: Pair[] = [
    { name: "bar: icon", fg: [".controls .play", "color"], bg: ".controls", least: shape, bar: true },
    { name: "bar: time", fg: [".controls .time", "color"], bg: ".controls", least: text, bar: true },
    { name: "bar: aula link", fg: [".controls .aula-link", "color"], bg: ".controls", least: text, bar: true },
    {
      name: "bar: captions-on line",
      fg: [".controls .captions", "background-color", "::after"],
      bg: ".controls",
      least: shape,
      bar: true,
    },
    {
      name: "menu: row",
      fg: ["#settings-menu [data-open=captions] .name", "color"],
      bg: "#settings-menu",
      least: text,
    },
    {
      name: "menu: value",
      fg: ["#settings-menu [data-open=captions] .value", "color"],
      bg: "#settings-menu",
      least: text,
    },
    { name: "menu: group label", fg: ["#settings-menu .settings-group", "color"], bg: "#settings-menu", least: text },
    {
      name: "menu: check mark",
      fg: ["#settings-menu [aria-checked=true]", "color", "::before"],
      bg: "#settings-menu",
      least: shape,
    },
    { name: "seek track", fg: [".controls .bar", "background-color"], bg: ".controls", least: shape, bar: true },
    { name: "chapter gap", fg: [".controls .ticks span", "background-color"], bg: ".controls .bar", least: shape },
    { name: "tab", fg: ['[role=tab][aria-selected="false"]', "color"], bg: "[role=tablist]", least: text },
    { name: "selected tab", fg: ['[role=tab][aria-selected="true"]', "color"], bg: "[role=tablist]", least: text },
    {
      name: "chapter list: time",
      fg: [".chapters .row:not([aria-current]) .at", "color"],
      bg: ".chapters",
      least: text,
    },
    { name: "chapter list: title", fg: [".chapters .row:not([aria-current])", "color"], bg: ".chapters", least: text },
    {
      name: "chapter list: current chapter",
      fg: [".chapters .row[aria-current=true]", "color"],
      bg: ".chapters .row[aria-current=true]",
      least: text,
    },
    { name: "view switch: view", fg: [".views a:not([aria-current])", "color"], bg: ".views", least: text },
    {
      name: "view switch: open view",
      fg: ['.views a[aria-current="page"]', "color"],
      bg: '.views a[aria-current="page"]',
      least: text,
    },
    { name: "link up", fg: [".up-link", "color"], bg: ".side", least: text },
    { name: "Info: voice", fg: [".dialogs .playing-voice", "color"], bg: ".dialogs .playing-voice", least: text },
  ];
  // The Info dialog, for the text in it.
  await press(page.getByRole("button", { name: "Settings" }));
  await page.locator("#settings-menu [data-item=advanced]").click();
  await page.locator("#settings-menu [data-item=info]").click();
  await expect(page.locator(".dialogs .playing-voice")).toBeVisible();
  const found = await contrasts(page, pairs);
  await page.keyboard.press("Escape");
  await expect(page.locator(".dialogs .playing-voice")).toBeHidden();

  // The focus ring: on the bar, in the menu and on the page. A key before the focus makes it a
  // keyboard focus, which shows the ring.
  const ring = async (selector: string, bg: string, name: string, bar?: true | null | undefined): Promise<void> => {
    // The first match, as `contrasts` takes it: the list has more than one chapter that is not current.
    const element = page.locator(selector).first();
    await page.keyboard.press("Shift");
    await element.focus();
    expect(await element.evaluate((e) => e.matches(":focus-visible"))).toBe(true);
    const style = await element.evaluate((e) => ({
      width: getComputedStyle(e).outlineWidth,
      offset: getComputedStyle(e).outlineOffset,
    }));
    expect(style.width).toBe("2px");
    const pair: Pair = { name, fg: [selector, "outline-color"], bg, least: shape, ...(bar ? { bar } : {}) };
    found.push(...(await contrasts(page, [pair])));
  };
  await ring(".controls .aula-link", ".controls", "focus ring: aula link", true);
  await ring(".views a", ".views", "focus ring: view switch");
  await ring(".controls .settings-button", ".controls", "focus ring: bar", true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu", { name: "Settings" })).toBeVisible();
  await ring("#settings-menu [data-open=captions]", "#settings-menu", "focus ring: menu");
  await page.keyboard.press("Escape");
  await chaptersTab(page);
  await ring(".chapters button", ".chapters", "focus ring: chapter list");

  console.log(found.map(({ name, ratio }) => `${name}: ${String(ratio)}:1`).join("\n"));
  expect(found.filter(({ ratio, least }) => ratio < least)).toEqual([]);
});

test("the text of the loading screen when a script does not load has the contrast of WCAG 2.2 AA in the two modes", async ({
  browser,
}) => {
  // A loaded page has no loading screen: this page stays on it.
  await using failed = await browser.newPage();
  await failed.route("**/assets/**/*.js", (route) => route.abort());
  for (const mode of ["light", "dark"] as const) {
    await failed.emulateMedia({ colorScheme: mode });
    await failed.goto("/");
    await expect(failed.locator("html")).toHaveAttribute("data-mode", mode);
    await expect(failed.locator("#splash .splash-error")).toBeVisible();
    const [error] = await contrasts(failed, [
      { name: "splash: error", fg: ["#splash .splash-error", "color"], bg: "#splash .splash-box", least: 4.5 },
    ]);
    console.log(`splash (${mode}): error: ${String(error?.ratio)}:1`);
    expect(error?.ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test("the player does 2 layouts a second or fewer while it plays, none while it is paused, and none for the menu", async () => {
  test.setTimeout(3 * 60_000);
  const main = page.locator("main");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const layouts = async (): Promise<{ count: number; at: number }> => {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const get = (name: string): number => metrics.find((metric) => metric.name === name)?.value ?? 0;
    return { count: get("LayoutCount"), at: get("Timestamp") };
  };

  // 5 s of playback.
  const start = await layouts();
  await page.waitForTimeout(5_000);
  const played = await layouts();
  await expect(main).toHaveAttribute("data-playback", "playing");
  const perSecond = (played.count - start.count) / (played.at - start.at);

  // Paused: no layout.
  await page.keyboard.press("Shift");
  await page.getByRole("button", { name: "Pause" }).focus();
  await page.keyboard.press("Enter");
  await expect(main).toHaveAttribute("data-playback", "paused");
  // The frame of the pause, and the move of the focus, are done.
  await page.waitForTimeout(500);
  const paused = await layouts();
  await page.waitForTimeout(2_000);
  const still = await layouts();

  // The menu opens and closes with no layout.
  const settings = page.getByRole("button", { name: "Settings" });
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(settings).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("menu", { name: "Settings" })).toBeVisible();
  const opened = await layouts();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu", { name: "Settings" })).toBeHidden();
  await expect(settings).toBeFocused();
  const closed = await layouts();

  const line = `${perSecond.toFixed(2)} layouts a second while it plays, ${String(still.count - paused.count)} in 2 s paused, ${String(opened.count - still.count)} for the open of the menu, ${String(closed.count - opened.count)} for its close.`;
  console.log(line);
  test.info().annotations.push({ type: "layouts", description: line });
  expect(perSecond).toBeLessThanOrEqual(2);
  expect(still.count - paused.count).toBe(0);
  expect(opened.count - still.count).toBe(0);
  expect(closed.count - opened.count).toBe(0);
});

/** The stage of `target` as the browser presents it: captures until two in a row are the same
 * bytes (the render worker draws the picture and the caption on the canvas). */
async function settled(target: Page): Promise<Buffer> {
  const stage = target.locator("main .stage");
  let previous = await stage.screenshot();
  for (;;) {
    const shot = await stage.screenshot();
    if (shot.equals(previous)) return shot;
    previous = shot;
  }
}

/** Like `settled`, with the controls hidden so the caption is not under their scrim and buttons. */
async function settledWithoutControls(target: Page): Promise<Buffer> {
  const controls = target.locator("main .controls");
  await controls.evaluate((element) => {
    element.style.visibility = "hidden";
  });
  try {
    return await settled(target);
  } finally {
    await controls.evaluate((element) => {
      element.style.visibility = "";
    });
  }
}

/** The caption that the render worker draws on the picture: the box of the pixels where `on`
 * differs from `off` (the stage with the captions on and off), in CSS pixels of the stage, as the
 * half of the picture that it is in, whether its bottom edge is 8 % of the picture or more above
 * the picture's bottom edge, whether it is above the seek bar, and the most common colour of its
 * pixels with a channel at 250 or more (its text, where a glyph covers the whole pixel; not a
 * focus ring). The captions button is not compared: its pressed state shows there. Null when no
 * pixel differs. */
async function captionLook(
  target: Page,
  on: Buffer,
  off: Buffer,
): Promise<
  | {
      half: "upper" | "lower";
      raised: boolean;
      aboveBar: boolean;
      color: string;
      width: number;
      height: number;
    }
  | null
  | undefined
> {
  const stage = await target.locator("main .stage").boundingBox();
  const track = await target.locator(".controls .track").boundingBox();
  if (!stage || !track) return null;
  const drawn = await target.evaluate(
    async ([a, b]) => {
      // oxlint-disable-next-line unicorn/consistent-function-scoping -- the page runs this function, with only its own scope
      const pixels = async (base64: string): Promise<ImageData> => {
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
        if (!context) throw new Error("no Canvas 2D");
        context.drawImage(img, 0, 0);
        return context.getImageData(0, 0, copy.width, copy.height);
      };
      const stageBox = document.querySelector("main .stage")?.getBoundingClientRect();
      const buttonBox = document.querySelector("main .controls .captions")?.getBoundingClientRect();
      const [x, y] = await Promise.all([pixels(a), pixels(b)]);
      const scaleX = stageBox ? x.width / stageBox.width : 1;
      const scaleY = stageBox ? x.height / stageBox.height : 1;
      const hidden =
        stageBox && buttonBox
          ? {
              left: (buttonBox.left - stageBox.left) * scaleX,
              right: (buttonBox.right - stageBox.left) * scaleX,
              top: (buttonBox.top - stageBox.top) * scaleY,
              bottom: (buttonBox.bottom - stageBox.top) * scaleY,
            }
          : null;
      let top = Infinity;
      let bottom = -Infinity;
      let left = Infinity;
      let right = -Infinity;
      const counts = new Map<string, number>();
      for (let k = 0; k < x.data.length; k += 4) {
        const rgb = [x.data[k] ?? 0, x.data[k + 1] ?? 0, x.data[k + 2] ?? 0];
        if (rgb.every((c, i) => Math.abs(c - (y.data[k + i] ?? 0)) <= 8)) continue;
        const pixel = k / 4;
        const row = Math.floor(pixel / x.width);
        const column = pixel % x.width;
        if (hidden && column >= hidden.left && column < hidden.right && row >= hidden.top && row < hidden.bottom)
          continue;
        top = Math.min(top, row);
        bottom = Math.max(bottom, row + 1);
        left = Math.min(left, column);
        right = Math.max(right, column + 1);
        if (Math.max(...rgb) >= 250) {
          const key = `rgb(${rgb.join(", ")})`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }
      const color = [...counts].toSorted((p, q) => q[1] - p[1])[0]?.[0] ?? "";
      return top < bottom ? { top, bottom, left, right, height: x.height, width: x.width, color } : null;
    },
    [on.toString("base64"), off.toString("base64")] as const,
  );
  if (!drawn) return null;
  const scaleX = stage.width / drawn.width;
  const scaleY = stage.height / drawn.height;
  const top = stage.y + drawn.top * scaleY;
  const bottom = stage.y + drawn.bottom * scaleY;
  const left = stage.x + drawn.left * scaleX;
  const right = stage.x + drawn.right * scaleX;
  return {
    half: (top + bottom) / 2 > stage.y + stage.height / 2 ? "lower" : "upper",
    raised: bottom <= stage.y + 0.92 * stage.height + 1,
    aboveBar: bottom <= track.y + 1,
    color: drawn.color,
    width: right - left,
    height: bottom - top,
  };
}

/** The number of shapes that the paint worker fills for each of 5 pictures, one after the other, from second `from`. */
async function shapesOfPictures(target: Page, from: number): Promise<number[]> {
  const worker = target.workers().find((one) => one.url().includes("paint-worker"));
  if (worker == null) throw new Error("the page has no paint worker");
  await worker.evaluate(() => {
    if (Reflect.has(self, "filled")) return;
    Reflect.set(self, "filled", 0);
    const context = OffscreenCanvasRenderingContext2D.prototype;
    const fill = Reflect.get(context, "fill");
    context.fill = function count(this: OffscreenCanvasRenderingContext2D, ...args: unknown[]) {
      Reflect.set(self, "filled", Number(Reflect.get(self, "filled")) + 1);
      Reflect.apply(fill, this, args);
    };
  });
  const filled = async (): Promise<number> => worker.evaluate(() => Number(Reflect.get(self, "filled")));
  const counts: number[] = [];
  for (let i = 1; i <= 5; i++) {
    await settled(target);
    const before = await filled();
    await target.locator(".seek").evaluate(
      (seek: HTMLInputElement, to) => {
        seek.value = String(to);
        seek.dispatchEvent(new Event("change", { bubbles: true }));
      },
      from + i / 60,
    );
    await expect.poll(filled).toBeGreaterThan(before);
    await settled(target);
    counts.push((await filled()) - before);
  }
  return counts;
}

test("the captions are drawn on the picture 8 % of it above its bottom edge, above the bar while the controls show, and white by default; the settings menu makes them yellow", async () => {
  test.setTimeout(3 * 60_000);
  // A desktop player: the caption has the fixed CSS size of a 1080-pixel-high player.
  await page.setViewportSize({ width: 1920, height: 1080 });
  const main = page.locator("main");
  // Chapter 1, with its words: a caption shows; the pause keeps it, and shows the controls.
  await chaptersTab(page);
  await main.locator(".chapters button").nth(1).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const text = page.locator("main .caption-text");
  await expect(text).toHaveText(/\S/u, { timeout: 60_000 });
  await press(page.getByRole("button", { name: "Pause" }));
  await expect(main).toHaveAttribute("data-playback", "paused");
  await expect(text).toHaveText(/\S/u);
  await expect(main.locator(".player")).toHaveAttribute("data-controls", "shown");
  const captions = page.locator(".controls .captions");
  await captions.click();
  await expect(captions).toHaveAttribute("aria-pressed", "false");
  await expect(text).toHaveText("");
  const off = await settled(page);
  await captions.click();
  await expect(captions).toHaveAttribute("aria-pressed", "true");
  const poll = { timeout: 30_000 };
  await test.step("the default: low on the picture, raised from its edge, above the bar, white", async () => {
    await expect
      .poll(async () => captionLook(page, await settled(page), off), poll)
      .toMatchObject({ half: "lower", raised: true, aboveBar: true, color: "rgb(255, 255, 255)" });
  });
  await test.step("a new picture in the same word draws no letter of the caption again (#3344)", async () => {
    const from = Number(await page.locator(".seek").inputValue());
    const withCaption = await shapesOfPictures(page, from);
    await captions.click();
    await expect(text).toHaveText("");
    const without = await shapesOfPictures(page, from);
    await captions.click();
    await expect(text).toHaveText(/\S/u);
    // The caption is drawn again only where one of the pictures comes to a new word.
    const letters = withCaption.map((count, i) => count - (without[i] ?? 0));
    expect(letters.filter((count) => count === 0).length).toBeGreaterThanOrEqual(3);
  });
  await test.step("Caption colours: Yellow on dark makes it yellow; there is no Caption position row (#1356)", async () => {
    // The caption rows are in the Advanced submenu of the settings menu.
    await press(page.getByRole("button", { name: "Settings" }));
    await page.getByRole("menu", { name: "Settings" }).getByRole("menuitem", { name: "Advanced" }).click();
    const menu = page.getByRole("menu", { name: "Advanced" });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /^Caption position/ })).toHaveCount(0);
    await menu.getByRole("menuitem", { name: /^Caption colours/ }).click();
    await page.getByRole("menuitemradio", { name: "Yellow on dark" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect
      .poll(async () => (await captionLook(page, await settled(page), off))?.color, poll)
      .toBe("rgb(255, 225, 77)");
  });
  await test.step("a narrow player at the large size keeps the caption's CSS size and breaks the words into more lines", async () => {
    // A long caption of the chapter, while the player is paused: its words wrap on a narrow
    // picture and not on a wide one.
    await page
      .locator(".transcript .cue")
      .filter({ hasText: "The sprout drinks the steady air" })
      .locator("button.at")
      .dispatchEvent("click");
    await expect(text).toHaveText(/The sprout drinks the steady air/u);
    // A click on a block of the transcript plays from it: pause it again at the long caption.
    await expect(main).toHaveAttribute("data-playback", "playing");
    await press(page.getByRole("button", { name: "Pause" }));
    await expect(main).toHaveAttribute("data-playback", "paused");
    await press(page.getByRole("button", { name: "Settings" }));
    await page.locator("[data-open=captions]").click();
    await page.locator('[data-item="size:large"]').click();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    // The wide picture.
    await captions.click();
    await expect(text).toHaveText("");
    const wideOff = await settledWithoutControls(page);
    await captions.click();
    await expect(text).toHaveText(/The sprout drinks the steady air/u);
    const wide = await captionLook(page, await settledWithoutControls(page), wideOff);
    // The narrow picture.
    await page.setViewportSize({ width: 420, height: 800 });
    await expect(text).toHaveText(/The sprout drinks the steady air/u);
    await captions.click();
    await expect(text).toHaveText("");
    const narrowOff = await settledWithoutControls(page);
    await captions.click();
    await expect(text).toHaveText(/The sprout drinks the steady air/u);
    const narrow = await captionLook(page, await settledWithoutControls(page), narrowOff);
    const stage = await page.locator("main .stage").boundingBox();
    if (!wide || !narrow || !stage) throw new Error("the caption is not drawn");
    // The caption has the same CSS size at each size of the player: a line is 1.35 × 24 × 1080 /
    // 860 CSS pixels and the box has its padding of 8 × 1080 / 860, whatever the number of lines.
    const line = (1.35 * 24 * 1080) / 860;
    const padding = (8 * 1080) / 860;
    const lines = (look: { height: number }): number => (look.height - padding) / line;
    const wideLines = Math.round(lines(wide));
    const narrowLines = Math.round(lines(narrow));
    expect(Math.abs(lines(wide) - wideLines) * line).toBeLessThan(1.5);
    expect(Math.abs(lines(narrow) - narrowLines) * line).toBeLessThan(1.5);
    expect(wideLines).toBeGreaterThan(0);
    expect(narrowLines).toBeGreaterThan(wideLines);
    // The box fits 90 % of the width of the frame.
    expect(narrow.width).toBeLessThanOrEqual(0.9 * stage.width + 2);
  });
});

test("the text of the primary button has a contrast of 4.5:1 or more in the two modes", async () => {
  await openPlaylist(page);
  const button = ".playlist-page .play-first";
  for (const mode of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: mode });
    await expect(page.locator("html")).toHaveAttribute("data-mode", mode, { timeout: 10_000 });
    // The colours of the button change with a transition: the check waits for its end.
    await expect
      .poll(
        async () => (await contrasts(page, [{ name: mode, fg: [button, "color"], bg: button, least: 4.5 }]))[0]?.ratio,
      )
      .toBeGreaterThanOrEqual(4.5);
  }
});
