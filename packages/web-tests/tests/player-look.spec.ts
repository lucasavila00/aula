import type { Page } from "@playwright/test";

import { chaptersTab, expect, test, videosTab } from "../test.ts";
import { fastNarrators } from "../fast-narrator.ts";
import { newHostedPage } from "../hosts.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { press } from "../controls.ts";

// The look of the player (#987), on a real video of the Pages build, in Chromium:
// - the contrast of its colors, from the computed styles, on WCAG 2.2 AA: text 4.5:1 or more;
//   icons, the seek track, the chapter gaps and the focus ring 3:1 or more. The control bar is on
//   its scrim over the picture, whose colours come from the theme (#1157): its colours are checked
//   over a white and over a black picture;
// - the place and the colour of the captions (#1159): by default 8 % of the picture above its
//   bottom edge, and above the bar while the controls show; the settings menu moves them to the
//   top and makes them yellow;
// - its cost while it plays, from the performance metrics of Chromium (the DevTools protocol): 2
//   layouts a second or fewer while it plays, none while it is paused, and none when the settings
//   menu opens or closes.
// The narrator is a fake in place of the narrator workers (fast-narrator.ts), so CI downloads no
// model. The colors are the same in each browser, and only Chromium has the metrics.

/** A real video of projects/, with chapters and captions. */
const VIDEO = "From Request to Video";

test.skip(
  ({ browserName }) => browserName !== "chromium",
  "the colors are the same in each browser; only Chromium has the metrics",
);

test.describe.configure({ mode: "serial" });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await newHostedPage(browser);
  await open(page);
});

test.afterAll(async () => {
  // In the browsers this file skips, the page was never opened.
  await page?.close();
});

/** Opens the video; it plays. */
async function open(target: Page): Promise<void> {
  await fakeNarrator(target, fastNarrators, 50);
  await target.goto("/");
  await videosTab(target);
  await target.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO }).click();
  const main = target.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
}

/** A pair of colors to check: what shows, on what, and the least contrast it needs. */
interface Pair {
  name: string;
  /** The element and the CSS property of the color that shows. */
  fg: [selector: string, property: string, pseudo?: string];
  /** The element whose background is under it. */
  bg: string;
  least: number;
  /** The control bar: under it is the scrim of the bar (`--aula-scrim`) over the picture, whose
   * colours come from the theme of the video. The ratio is the lower one over a white and over a
   * black picture. */
  bar?: true;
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
    const background = (element: Element | null): Rgba => {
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
      name: "video list: video",
      fg: ["nav .row:not([aria-current])", "color"],
      bg: "nav .row:not([aria-current])",
      least: text,
    },
    { name: "video list: video id", fg: ["nav .row:not([aria-current]) .id", "color"], bg: ".playlist", least: text },
    {
      name: "video list: chosen video",
      fg: ["nav .row[aria-current=true]", "color"],
      bg: "nav .row[aria-current=true]",
      least: text,
    },
    {
      name: "chapter list: time",
      fg: [".chapters .row:not([aria-current]) .at", "color"],
      bg: ".chapters",
      least: text,
    },
    { name: "chapter list: title", fg: [".chapters .row:not([aria-current])", "color"], bg: ".chapters", least: text },
    {
      name: "chapter list: length",
      fg: [".chapters .row:not([aria-current]) .trail", "color"],
      bg: ".chapters",
      least: text,
    },
    {
      name: "chapter list: current chapter",
      fg: [".chapters .row[aria-current=true]", "color"],
      bg: ".chapters .row[aria-current=true]",
      least: text,
    },
    { name: "title block: sections and place", fg: [".video-meta", "color"], bg: "main", least: text },
    { name: "view switch: view", fg: [".views a:not([aria-current])", "color"], bg: ".views", least: text },
    {
      name: "view switch: open view",
      fg: ['.views a[aria-current="page"]', "color"],
      bg: '.views a[aria-current="page"]',
      least: text,
    },
    { name: "playlist: series", fg: [".playlist .series-name", "color"], bg: ".playlist", least: text },
    { name: "playlist: place", fg: [".playlist .video-meta", "color"], bg: ".playlist", least: text },
    { name: "build tag", fg: [".build-tag", "color"], bg: ".build-tag", least: text },
    // The splash (#1270): its text is the page tokens (`PAGE_TOKENS` of markup.ts), checked here
    // in the light mode and, below, in the dark mode. It has faded out by now, but its computed
    // colours are the ones it painted with; a row is put back to waiting, as it starts.
    { name: "splash: name", fg: ["#splash .splash-name", "color"], bg: "#splash", least: text },
    { name: "splash: status", fg: ["#splash .splash-status", "color"], bg: "#splash", least: text },
    {
      name: "splash: waiting label",
      fg: ['#splash li[data-mode="waiting"] .splash-label', "color"],
      bg: "#splash",
      least: text,
    },
    {
      name: "splash: waiting detail",
      fg: ['#splash li[data-mode="waiting"] .splash-detail', "color"],
      bg: "#splash",
      least: text,
    },
  ];
  await page.evaluate(() =>
    document.querySelector('#splash li[data-stage="engine"]')?.setAttribute("data-mode", "waiting"),
  );
  const found = await contrasts(page, pairs);

  // The same splash text in the dark mode (#1214, #1270): Auto follows the browser's mode.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-mode", "dark", { timeout: 10_000 });
  found.push(
    ...(await contrasts(page, [
      { name: "splash (dark): name", fg: ["#splash .splash-name", "color"], bg: "#splash", least: text },
      { name: "splash (dark): status", fg: ["#splash .splash-status", "color"], bg: "#splash", least: text },
      {
        name: "splash (dark): waiting label",
        fg: ['#splash li[data-mode="waiting"] .splash-label', "color"],
        bg: "#splash",
        least: text,
      },
      {
        name: "splash (dark): waiting detail",
        fg: ['#splash li[data-mode="waiting"] .splash-detail', "color"],
        bg: "#splash",
        least: text,
      },
    ])),
  );
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-mode", "light", { timeout: 10_000 });

  // The focus ring: on the bar, in the menu and on the page. A key before the focus makes it a
  // keyboard focus, which shows the ring.
  const ring = async (selector: string, bg: string, name: string, bar?: true): Promise<void> => {
    // The first match, as `contrasts` takes it: the sidebar has more than one video that is not chosen.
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
  await ring("nav .row:not([aria-current])", ".playlist", "focus ring: video list");
  await chaptersTab(page);
  await ring(".chapters button", ".chapters", "focus ring: chapter list");

  console.log(found.map(({ name, ratio }) => `${name}: ${String(ratio)}:1`).join("\n"));
  expect(found.filter(({ ratio, least }) => ratio < least)).toEqual([]);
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

/** The caption line while it shows (null while it is hidden): the half of the picture that it is
 * in, whether its place is 8 % of the picture or more above the picture's bottom edge, whether it
 * is above the seek bar, and the colour of its text. */
const captionLook = (
  target: Page,
): Promise<{ half: "upper" | "lower"; raised: boolean; aboveBar: boolean; color: string } | null> =>
  target.evaluate(() => {
    const caption = document.querySelector<HTMLElement>(".stage .caption");
    const stage = document.querySelector(".stage");
    const track = document.querySelector(".controls .track");
    if (!caption || !stage || !track || caption.hidden) return null;
    const box = caption.getBoundingClientRect();
    const picture = stage.getBoundingClientRect();
    return {
      half: box.top + box.height / 2 > picture.top + picture.height / 2 ? "lower" : "upper",
      // Its place with no controls: the transform that lifts it above the bar is not in it.
      raised: Number.parseFloat(getComputedStyle(caption).bottom) >= 0.08 * picture.height - 1,
      aboveBar: box.bottom <= track.getBoundingClientRect().top + 1,
      color: getComputedStyle(caption).color,
    };
  });

test("the captions are 8 % of the picture above its bottom edge and white by default; the settings menu moves them to the top and makes them yellow", async () => {
  test.setTimeout(3 * 60_000);
  const main = page.locator("main");
  // Chapter 1, with its words: a caption shows.
  await chaptersTab(page);
  await main.locator(".chapters button").nth(1).click();
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The open menu keeps the controls on the picture. The caption rows are in its Advanced submenu.
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menu", { name: "Settings" }).getByRole("menuitem", { name: "Advanced" }).click();
  const menu = page.getByRole("menu", { name: "Advanced" });
  await expect(menu).toBeVisible();
  const poll = { timeout: 30_000 };
  await test.step("the default: low on the picture, raised from its edge, above the bar, white", async () => {
    await expect
      .poll(() => captionLook(page), poll)
      .toEqual({ half: "lower", raised: true, aboveBar: true, color: "rgb(255, 255, 255)" });
  });
  await test.step("Caption position: Top moves the caption to the top; Caption colours: Yellow on dark makes it yellow", async () => {
    const position = menu.getByRole("menuitem", { name: /^Caption position/ });
    await expect(position).toHaveAccessibleName("Caption position: Auto · Bottom");
    await position.click();
    await page.getByRole("menuitemradio", { name: "Top", exact: true }).click();
    await expect.poll(async () => (await captionLook(page))?.half, poll).toBe("upper");
    expect(await page.evaluate(() => localStorage.getItem("aula.captions.position"))).toBe('{"position":"top"}');
    await page.getByRole("menuitem", { name: "Back: Caption position" }).click();
    await menu.getByRole("menuitem", { name: /^Caption colours/ }).click();
    await page.getByRole("menuitemradio", { name: "Yellow on dark" }).click();
    await expect.poll(async () => (await captionLook(page))?.color, poll).toBe("rgb(255, 225, 77)");
  });
});
