import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { expect, type Page } from "@playwright/test";

import { AULA } from "../../aula-cli/test/program.ts";
import { test } from "../test.ts";

// The page of the files of `aula speak` and of `aula music`, from the disk. The voice and the music are those of the site
// `offline`, so their files are in the asset cache.

/** Runs `aula <args>`. */
function aula(...args: readonly string[]): void {
  const { status, stderr } = spawnSync(AULA, args, { encoding: "utf8", timeout: 50_000 });
  expect([status, stderr]).toEqual([0, ""]);
}

/** Plays the sound of each row of the page, one after the other. */
async function playEach(page: Page, files: readonly string[]): Promise<void> {
  const rows = page.getByRole("listitem");
  await expect(rows.getByRole("link")).toHaveText([...files]);
  const audio = page.locator("audio");
  await expect(audio).toHaveCount(0);
  for (const file of files) {
    await page.getByRole("button", { name: `Play ${file}`, exact: true }).click();
    // The sound before stops: the page has one player.
    await expect(audio).toHaveCount(1);
    await expect(audio).toHaveJSProperty("src", new URL(file, page.url()).href);
    await expect.poll(() => audio.evaluate((one: HTMLAudioElement) => one.currentTime)).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: /^Stop/ })).toHaveCount(1);
  }
  await page.getByRole("button", { name: /^Stop/ }).click();
  await expect(audio).toHaveCount(0);
}

test("the page of aula speak plays each sentence, and the end of a sound stops it", async ({ page }, testInfo) => {
  const out = testInfo.outputPath("speech");
  aula("speak", out, "--text", "A bank </script> owes deposits. It lends.");
  await page.goto(pathToFileURL(join(out, "index.html")).href);
  await expect(page.getByRole("heading", { name: "Speech" })).toBeVisible();
  await expect(page.getByRole("listitem").first()).toContainText("A bank </script> owes deposits.");
  await playEach(page, ["text.wav", "text-2.wav"]);
  await page.getByRole("button", { name: "Play text-2.wav" }).click();
  await expect(page.getByRole("button", { name: "Play text-2.wav" })).toBeVisible();
});

test("the page of aula music plays each mix, with its track, its words and its seed", async ({ page }, testInfo) => {
  const out = testInfo.outputPath("music");
  aula("music", out, "--track", "major-125", "--seed", "offline");
  await page.goto(pathToFileURL(join(out, "index.html")).href);
  const row = page.getByRole("listitem");
  await expect(row).toContainText("major-125");
  await expect(row).toContainText("Bright and lively. Good for a product, a success or a short, quick video.");
  await expect(row).toContainText('seed "offline"');
  await playEach(page, [(await row.getByRole("link").textContent()) ?? ""]);
});
