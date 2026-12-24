import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { press, twiceSpeed } from "../controls.ts";
import { CATALOG, isG2pFile, siteUrl } from "../hosts.ts";
import { sendFile, siteServer } from "../site-server.ts";
import { PRE_NARRATED_SITE } from "../sites.ts";
import { test } from "../test.ts";

// A site of `aula build --pre-narrate` (sites.ts, #2905): the page plays the speech of the site, and the browser
// makes none. Its title and its lexicon have readings in words, which the build of the site read.

test("the page plays the speech of the site, with no voice model, no G2P and no Narrator row", async ({ page }) => {
  const folder = join(PRE_NARRATED_SITE, "aula-speech");
  const files = readdirSync(folder);
  // The times of the video, and the speech of each sentence.
  const isTimes = (name: string) => readFileSync(join(folder, name), "utf8").startsWith("{");
  const times = files.filter(isTimes);
  expect(times).toHaveLength(1);
  expect(files.length).toBeGreaterThan(times.length);
  const asked: string[] = [];
  const audio = Promise.withResolvers<undefined>();
  await using server = await siteServer(PRE_NARRATED_SITE, (path, response) => {
    asked.push(path.slice(1));
    const name = path.replace("/aula-speech/", "");
    if (!files.includes(name) || times.includes(name)) return false;
    void audio.promise.then(() => {
      sendFile(response, join(folder, name));
    });
    return true;
  });
  await page.goto(server.url);
  const main = page.locator("main");
  const length = () => page.getByRole("slider", { name: "Seek" }).getAttribute("max").then(Number);
  // The seek bar has the length of the video before its audio loads.
  await expect.poll(length, { timeout: 60_000 }).toBeGreaterThan(1);
  const before = await length();
  audio.resolve(undefined);
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  expect(await length()).toBe(before);
  await press(page.getByRole("button", { name: "Settings" }));
  await expect(page.getByRole("menuitem", { name: /^Captions/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Narrator/ })).toHaveCount(0);
  await press(page.getByRole("button", { name: "Settings" }));
  await press(page.locator("main .play"));
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await twiceSpeed(page);
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  const heard = asked.filter((path) => path.startsWith("aula-speech/"));
  expect(heard.toSorted()).toEqual(files.map((name) => `aula-speech/${name}`).toSorted());
  // The site has copies of the voice files (`--copy-cdn`), so a page that spoke would ask this server for them
  // and for the G2P.
  const voiceFiles = CATALOG.voices.flatMap((voice) => voice.files).map(siteUrl);
  expect(asked.filter((path) => voiceFiles.includes(path) || isG2pFile(`/${path}`))).toEqual([]);
});
