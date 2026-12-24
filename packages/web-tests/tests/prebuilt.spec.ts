import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";
import type { VideoTimes } from "aula-engine/contract";

import { press, twiceSpeed } from "../controls.ts";
import { partOf, sendFile, siteServer } from "../site-server.ts";
import { PREBUILT_SITE } from "../sites.ts";
import { test } from "../test.ts";

// A site of `aula build --prebuilt` (sites.ts): the page plays the final sound of each chapter, which the build mixed. The
// browser speaks nothing and mixes nothing. The video has music. Its title and its lexicon have readings in words,
// which the build of the site read.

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
  const audio = Promise.withResolvers<undefined>();
  await using server = await siteServer(PREBUILT_SITE, (path, response, request) => {
    asked.push(path.slice(1));
    const file = path.replace("/aula-mix/", "");
    if (!sounds.includes(file)) return false;
    const part = partOf(request, join(folder, file));
    if (part == null || part.bytes.length > 480_000) throw new Error(`no range of 10 seconds: ${file}`);
    heard.get(file)?.set(part.bytes, part.first);
    void audio.promise.then(() => {
      sendFile(response, join(folder, file));
    });
    return true;
  });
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
  // The voices, the G2P and the stems are hosted files. This site has copies of the voice files (`--copy-cdn`), so a page
  // that spoke would ask this server for them.
  expect(asked.filter((path) => path.startsWith("aula-cdn/") || path.startsWith("aula-speech/"))).toEqual([]);
});
