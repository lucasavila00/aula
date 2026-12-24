import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { VideoTimes } from "aula-engine/contract";

import { press, twiceSpeed } from "../controls.ts";
import { partOf, plainHeaders, sendFile, siteServer } from "../site-server.ts";
import { PREBUILT_SITE } from "../sites.ts";
import { test } from "../test.ts";

// A site of `aula build --prebuilt` (sites.ts): the page plays the final sound of each chapter, which the build mixed. The
// browser speaks nothing and mixes nothing. The video has music. Its title and its lexicon have readings in words,
// which the build of the site read.

// The server has no special headers, and a page may use a service worker: the page needs none.
test.use({ serviceWorkers: "allow" });

/** Each file that the page downloads until the end of the video, but the final sounds. A name has no hash, and the page
 * itself has the empty name. */
const DOWNLOADED: readonly string[] = [
  "",
  "aula-npm/assets/CSPContext-iv67i0qqhihg8mur.js",
  "aula-npm/assets/app.css",
  "aula-npm/assets/aula-method.js",
  "aula-npm/assets/aula.core.wasm",
  "aula-npm/assets/aula.js",
  "aula-npm/assets/build-task.js",
  "aula-npm/assets/capabilities.js",
  "aula-npm/assets/dialogs.js",
  "aula-npm/assets/index.js",
  "aula-npm/assets/page-mode.js",
  "aula-npm/assets/player-worklet.js",
  "aula-npm/assets/pool-worker-main.js",
  "aula-npm/assets/pool-worker.js",
  "aula-npm/assets/preload-helper.js",
  "aula-npm/assets/protocol.js",
  "aula-npm/assets/provided.json",
  "aula-npm/assets/render-task.js",
  "aula-npm/assets/rolldown-runtime.js",
  "aula-npm/assets/sampler.wasm",
  "aula-npm/assets/slide-text.js",
  "aula-npm/assets/splash.js",
  "aula-npm/assets/src.js",
  "aula-npm/assets/state.js",
  "aula-npm/assets/transfer.js",
  "aula-npm/assets/ui-catalog.js",
  "aula-npm/assets/usingCtx.js",
  "aula-npm/assets/voice-files.js",
  "aula-npm/assets/voice.js",
  "offline-site/aula-bundle.json",
  "offline-site/code/aula-entry.js",
  "offline-site/code/aula-provide-beff-aula.js",
  "offline-site/code/chunk.js",
  "offline-site/script.json",
  "site.json",
];

test("the page plays the final sounds of the site, with no sentence, no stem and no setting of the mix", async ({
  page,
}) => {
  const folder = join(PREBUILT_SITE, "aula-mix");
  const files = readdirSync(folder);
  const isTimes = (name: string) => readFileSync(join(folder, name), "utf8").startsWith("{");
  const [name = "", ...others] = files.filter(isTimes);
  expect(others).toEqual([]);
  const times: VideoTimes = JSON.parse(readFileSync(join(folder, name), "utf8"));
  const sounds = times.chapters.map(({ sound }) => sound);
  expect(files.toSorted()).toEqual([name, ...sounds].toSorted());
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
  const samples = times.chapters.reduce((sum, { timeline }) => sum + timeline.samples, 0);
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
  const start = (times.chapters[0]?.timeline.samples ?? 0) / 24_000;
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
  const site = asked.filter((path) => !path.startsWith("aula-mix/"));
  expect([...new Set(site.map((path) => path.replace(/-[0-9a-f]{8}(\.\w+)$/, "$1")))].toSorted()).toEqual(DOWNLOADED);
});
