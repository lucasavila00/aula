import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// A project bundle (`aula bundle`) of a real video, opened in each build of the web app as a
// person opens it: the zip with the file button and the zip dropped on the page. In each case
// esbuild-wasm is lazy-loaded only when the zip opens, and the video plays: its sound starts and
// its clock moves.
//
// The browser starts the sound only in a click (click-browser.ts), as Safari does, and as Chrome
// does before the first click on the page. A drop is not a click, and a zip opens after the
// file picker closes, out of the click. The narrator is a fake that answers at once.
//
// Each test opens a new page: no click before it started the sound.
//
// The files of a zip (clips, pictures, a second zip in place of the first) are in
// zip-files.spec.ts: that code is the same in both builds, so it runs only in the build of the
// public website.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const VIDEO = { folder: "projects/03-inside-the-rust-engine", title: "Inside the Rust Engine" };
/** The folder of the zips: the tests of this file share it, and it goes after the last one. */
const FOLDER = mkdtempDisposableSync(join(tmpdir(), "aula-zip-"));
const TEMP = FOLDER.path;
/** The bundle of the video, made with `aula bundle` before the tests. */
const ZIP = join(TEMP, "inside-the-rust-engine.zip");

test.afterAll(() => {
  FOLDER.remove();
});

test.beforeAll(() => {
  execFileSync("node", [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", VIDEO.folder, ZIP], { cwd: ROOT });
});

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  // The page is ready: its first video is chosen, or it has no video yet.
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
});

/** The position of the player, in seconds. */
const position = (page: Page): Promise<number> => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);

/** The video plays: its sound starts, and its clock moves. */
async function plays(page: Page): Promise<void> {
  await expect(page.locator("nav ol button.on")).toContainText(VIDEO.title, { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => window.videoSounds), { timeout: 60_000 }).toBeGreaterThan(0);
  const from = await position(page);
  await expect.poll(() => position(page), { timeout: 60_000 }).toBeGreaterThan(from + 1);
  await expect(page.getByRole("alert")).toBeHidden();
}

test("a bundle zip opened with the file button lazy-loads esbuild and plays: its sound starts and its clock moves", async ({
  page,
}) => {
  const esbuildRequests: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (/esbuild/i.test(pathname)) esbuildRequests.push(pathname);
  });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(ZIP);
  // No other click: the click on the button started the sound.
  await plays(page);
  expect(esbuildRequests.some((p) => /esbuild.*\.wasm$/i.test(p))).toBe(true);
});

test("a bundle zip dropped on the page plays after one click on play: its sound starts and its clock moves", async ({
  page,
}) => {
  const bytes = readFileSync(ZIP).toString("base64");
  const drop = await page.evaluateHandle((data) => {
    const transfer = new DataTransfer();
    const zip = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    transfer.items.add(new File([zip], "inside-the-rust-engine.zip", { type: "application/zip" }));
    return transfer;
  }, bytes);
  await page.dispatchEvent("body", "drop", { dataTransfer: drop });
  // A drop is not a click: the browser holds the sound, and the video waits for a click.
  await expect(page.locator("nav ol button.on")).toContainText(VIDEO.title, { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "starting");
  await page.locator("main button.play").click();
  await plays(page);
});
