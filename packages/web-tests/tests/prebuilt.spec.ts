import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

import { expect } from "@playwright/test";
import type { VideoTimes } from "aula-engine/contract";

import { SPINNER_DELAY_MS } from "../../aula-player/src/splash/skeleton.ts";
import { press, twiceSpeed } from "../controls.ts";
import { FIRST_LOAD, FULL_PLAYER, playerChunk, PREBUILT_PLAYER, withNoHash } from "../site-names.ts";
import { partOf, plainHeaders, sendFile, siteServer } from "../site-server.ts";
import { PREBUILT_SITE } from "../sites.ts";
import { test } from "../test.ts";

// A site of `aula build --prebuilt` (sites.ts): the page plays the scene and the final sound of each chapter, which the build
// saved. The browser draws nothing, speaks nothing and mixes nothing. The video has music. Its title and its lexicon have readings in words,
// which the build of the site read.

// The server has no special headers, and a page may use a service worker: the page needs none.
test.use({ serviceWorkers: "allow" });

/** Each file that the page downloads until the end of the video, but the saved files. A name has no hash, and the page
 * itself has the empty name. */
const DOWNLOADED: readonly string[] = [
  ...PREBUILT_PLAYER,
  ...FULL_PLAYER,
  "",
  "aula-npm/assets/dialogs.js",
  "site.json",
];

test("the page plays the saved scenes and sounds of the site, with no engine, no sentence, no stem and no setting of the mix", async ({
  page,
}) => {
  const folder = join(PREBUILT_SITE, "aula-mix");
  const files = readdirSync(folder);
  const isTimes = (name: string) => readFileSync(join(folder, name), "utf8").startsWith("{");
  const [name = "", ...others] = files.filter(isTimes);
  expect(others).toEqual([]);
  const times: VideoTimes = JSON.parse(readFileSync(join(folder, name), "utf8"));
  const sounds = times.chapters.map(({ sound }) => sound);
  /** The scenes that the player shows. The site has the thumbnail and the texts of the slides too. */
  const scenes = times.chapters.flatMap(({ scene }) => [scene.scene, ...scene.pictures].map((file) => file.name));
  const asked: string[] = [];
  /** The bytes that the page asked for, of each sound. */
  const heard = new Map(sounds.map((sound) => [sound, new Uint8Array(readFileSync(join(folder, sound)).length)]));
  const failed: string[] = [];
  page.on("response", (response) => {
    const status = sounds.some((sound) => response.url().endsWith(sound)) ? 206 : 200;
    if (response.status() !== status) failed.push(`${String(response.status())} ${response.url()}`);
  });
  let loads = 0;
  page.on("domcontentloaded", () => (loads += 1));
  const audio = Promise.withResolvers<undefined>();
  await using server = await siteServer(
    PREBUILT_SITE,
    (path, response, request) => {
      asked.push(path.slice(1));
      const file = path.replace("/aula-mix/", "");
      if (!sounds.includes(file)) return false;
      const part = partOf(request, join(folder, file));
      if (part == null || part.bytes.length > 480_000) throw new Error(`no range of 10 seconds: ${file}`);
      heard.get(file)?.set(part.bytes, part.first);
      void audio.promise.then(() => {
        sendFile(response, join(folder, file), plainHeaders);
      });
      return true;
    },
    plainHeaders,
  );
  await page.goto(server.url);
  const main = page.locator("main");
  const seek = page.getByRole("slider", { name: "Seek" });
  const length = () => seek.getAttribute("max").then(Number);
  // The seek bar has the exact length of the video before a sound loads.
  const samples = times.chapters.reduce((sum, { samples: own }) => sum + own, 0);
  await expect.poll(length, { timeout: 60_000 }).toBeCloseTo(samples / 24_000, 3);
  const before = await length();
  audio.resolve(undefined);
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  expect(await length()).toBe(before);

  const row = (label: RegExp) => page.getByRole("menuitem", { name: label });
  await press(page.getByRole("button", { name: "Settings" }));
  await expect(row(/^Captions/)).toBeVisible();
  await expect(row(/^Narrator/)).toHaveCount(0);
  await row(/^Advanced/).click();
  await expect(row(/^Caption colours/)).toBeVisible();
  await expect(row(/^Pauses/)).toHaveCount(0);
  await expect(row(/^Music/)).toHaveCount(0);
  await page.keyboard.press("Escape");

  // A change of the speed in the last chapter: the video goes on from the same place.
  const start = (times.chapters[0]?.samples ?? 0) / 24_000;
  await seek.fill(String(start + 1));
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "paused");
  const at = Number(await seek.inputValue());
  expect(at).toBeGreaterThanOrEqual(start + 1);
  const requests = asked.length;
  await twiceSpeed(page);
  expect(Math.abs(Number(await seek.inputValue()) - at)).toBeLessThan(0.1);
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();

  // The page has each byte of the sounds: no sound is lost where a chapter ends. The change of the speed asked for nothing.
  for (const [sound, bytes] of heard) expect(Buffer.from(bytes).equals(readFileSync(join(folder, sound)))).toBe(true);
  expect(asked.length).toBe(requests);
  // The page loads one time, is not isolated and downloads no other file: no code and no model of a voice, no stem.
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  expect(loads).toBe(1);
  expect(failed).toEqual([]);
  const [saved, site] = [true, false].map((mixed) => asked.filter((path) => path.startsWith("aula-mix/") === mixed));
  expect(new Set(saved)).toEqual(new Set([name, ...scenes, ...sounds].map((file) => `aula-mix/${file}`)));
  expect(withNoHash(site ?? [])).toEqual(DOWNLOADED.toSorted());
});

test("the page shows the skeleton of the video before the stylesheet and the scenes, with a late spinner, and nothing moves when the video appears", async ({
  page,
}) => {
  const stylesheet = Promise.withResolvers<undefined>();
  const scenes = Promise.withResolvers<undefined>();
  await using server = await siteServer(
    PREBUILT_SITE,
    (path, response) => {
      const held = path.endsWith(".css") ? stylesheet : path.startsWith("/aula-mix/") ? scenes : null;
      if (held == null) return false;
      void held.promise.then(() => {
        sendFile(response, join(PREBUILT_SITE, path), plainHeaders);
      });
      return true;
    },
    plainHeaders,
  );
  // The layout shifts of the skeleton, the player and the side column, as the browser reports them.
  await page.addInitScript(() => {
    const moved: string[] = [];
    Reflect.set(window, "moved", moved);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        for (const { node } of Object(entry).sources)
          if (node instanceof Element && node.closest("#splash, .player, .side") != null)
            moved.push(`${String(entry.startTime)}: ${node.outerHTML.slice(0, 200)}`);
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(server.url, { waitUntil: "commit" });
  const skeleton = page.locator("#splash");
  const picture = skeleton.locator(".splash-picture");
  await expect(picture).toBeVisible();
  // The page paints with no stylesheet.
  await expect.poll(() => page.evaluate(() => window.performance.getEntriesByName("first-paint").length)).toBe(1);
  const place = await picture.boundingBox();
  // The page has nothing of the loading card. A screen reader gets one word.
  const html = await page.content();
  expect(html).not.toContain("splash-stages");
  expect(html).not.toContain("Loading the engine");
  await expect(skeleton.getByRole("status")).toHaveText("Loading", { useInnerText: true });

  // The spinner is not visible before its delay, and is visible after its fade.
  const opacityAt = (ms: number) =>
    skeleton.locator(".splash-spinner").evaluate((spinner, at) => {
      for (const animation of spinner.getAnimations()) {
        animation.pause();
        animation.currentTime = at;
      }
      return Number(getComputedStyle(spinner).opacity);
    }, ms);
  expect(await opacityAt(0)).toBe(0);
  expect(await opacityAt(SPINNER_DELAY_MS - 1)).toBe(0);
  expect(await opacityAt(SPINNER_DELAY_MS + 200)).toBe(1);

  stylesheet.resolve(undefined);
  const player = page.locator("main .player");
  await expect(player).toBeAttached();
  // The skeleton covers the player and its own loading indicator.
  const onTop = () =>
    page.locator("main .stage").evaluate((stage) => {
      const { x, y, width, height } = stage.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2)?.closest("#splash") != null;
    });
  expect(await onTop()).toBe(true);
  expect(await picture.boundingBox()).toEqual(place);

  scenes.resolve(undefined);
  await expect(skeleton).toBeHidden({ timeout: 60_000 });
  await expect(page.locator("main .stage > canvas")).toBeVisible();
  await expect(page.locator(".side")).toBeVisible();
  const after = await player.boundingBox();
  // The picture of the fixture is 427×240: its ratio is not 16:9 to the last pixel.
  for (const side of ["x", "y", "width", "height"] as const)
    expect(Math.abs((after?.[side] ?? NaN) - (place?.[side] ?? NaN)), side).toBeLessThan(1);
  expect(await page.evaluate(() => Reflect.get(window, "moved"))).toEqual([]);
});

test("a script of a prebuilt page that does not load: the page says it, with a button that loads it again", async ({
  page,
}) => {
  await using server = await siteServer(
    PREBUILT_SITE,
    (path, response) => {
      if (!path.endsWith(".js")) return false;
      response.writeHead(404);
      response.end();
      return true;
    },
    plainHeaders,
  );
  await page.goto(server.url);
  await expect(page.getByRole("alert")).toHaveText("The app did not load.", { useInnerText: true });
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.locator("#splash .splash-picture")).toBeHidden();
});

/** The bytes of all `files`. */
const sum = (files: Readonly<Record<string, number>>): number =>
  Object.values(files).reduce((all, size) => all + size, 0);

test("the first picture waits for no file of React, and the files before it keep their size", async ({ page }) => {
  const asked: string[] = [];
  /** The answers that wait: the code of React and of the error screen. */
  const held: (() => void)[] = [];
  const later = withNoHash([playerChunk("site"), playerChunk("crash")]);
  await using server = await siteServer(
    PREBUILT_SITE,
    (path, response) => {
      const name = path.slice(1);
      if (name.startsWith("aula-mix/")) return false;
      const [plain = ""] = withNoHash([name]);
      if (later.includes(plain)) {
        held.push(() => {
          sendFile(response, join(PREBUILT_SITE, name), plainHeaders);
        });
        return true;
      }
      asked.push(name);
      return false;
    },
    plainHeaders,
  );
  await page.goto(server.url);
  await expect(page.locator("#splash")).toHaveAttribute("data-state", "done", { timeout: 60_000 });
  await expect(page.locator("main .stage > canvas")).toBeVisible();
  await expect.poll(() => held.length).toBe(later.length);
  const sizes = Object.fromEntries(
    [...new Set(asked)].map((name) => {
      const file = join(PREBUILT_SITE, name === "" ? "index.html" : name);
      const [plain = ""] = withNoHash([name]);
      return [plain, gzipSync(readFileSync(file)).length] as const;
    }),
  );
  // A new file is a file of the first load: put it here only if the first picture needs it.
  expect(Object.keys(sizes).toSorted()).toEqual(Object.keys(FIRST_LOAD).toSorted());
  const grew = Object.entries(sizes).flatMap(([name, size]) => {
    const more = size - (FIRST_LOAD[name] ?? 0);
    return more > 0 ? [{ name, more }] : [];
  });
  const worst = grew.toSorted((a, b) => b.more - a.more).map(({ name, more }) => `${name}: +${String(more)} bytes`);
  expect(sum(sizes), `the first load is too large. The files that grew:\n${worst.join("\n")}`).toBeLessThanOrEqual(
    sum(FIRST_LOAD) * 1.05,
  );

  // The controls work before React. The menu that the viewer opens takes the keys at once, and shows when React comes, with
  // the focus where the keys put it: Advanced opens, and its second row has the focus.
  await page.getByRole("button", { name: "Settings" }).focus();
  for (const key of ["Enter", "ArrowDown", "ArrowDown", "Enter", "ArrowDown"]) await page.keyboard.press(key);
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  for (const answer of held) answer();
  await expect(page.getByRole("menuitem", { name: /^Caption colours/ })).toBeFocused();
});
