import { readdirSync } from "node:fs";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { press, twiceSpeed } from "../controls.ts";
import { ENGLISH_G2P, isHosted, isSiteWeights, siteUrl } from "../hosts.ts";
import { siteServer } from "../site-server.ts";
import { PRE_NARRATED_SITE } from "../sites.ts";
import { test } from "../test.ts";

// A site of `aula build --pre-narrate` (sites.ts, #2905): the page plays the speech of the site, and the browser
// makes none.

test("the page plays the speech of the site, with no voice model and no Narrator row", async ({ page }) => {
  const speech = readdirSync(join(PRE_NARRATED_SITE, "aula-speech"));
  expect(speech.length).toBeGreaterThan(0);
  const asked: string[] = [];
  await using server = await siteServer(PRE_NARRATED_SITE, (path) => {
    asked.push(path.slice(1));
    return false;
  });
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto(server.url);
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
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
  expect(heard.toSorted()).toEqual(speech.map((name) => `aula-speech/${name}`).toSorted());
  expect(requests.filter(isHosted)).toEqual([]);
  expect(asked.filter((path) => isSiteWeights(new URL(path, server.url).href))).toEqual([]);
  // The G2P is only for a voice that the browser speaks.
  const g2p = ENGLISH_G2P.map(siteUrl);
  expect(asked.filter((path) => g2p.includes(path))).toEqual([]);
});
