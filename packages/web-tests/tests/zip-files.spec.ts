import { execFileSync } from "node:child_process";
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { unzipSync, zipSync } from "fflate";

import { expect, test } from "../test.ts";
import { clickBrowser } from "../click-browser.ts";
import { fakeNarrator } from "../narrator-swap.ts";

// The files of a project bundle (`aula bundle`), opened with the file button: the clips of its
// `embed` rows, its pictures, and a second zip in place of the first. The web app reads these
// files in the same code in both builds, so this file runs only in the build of the public
// website. zip.spec.ts opens a zip in both builds.
//
// The browser starts the sound only in a click (click-browser.ts), as Safari does. The narrator
// is a fake that answers at once. Each test opens a new page.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
/** The folder of the zips: the tests of this file share it, and it goes after the last one. */
const FOLDER = mkdtempDisposableSync(join(tmpdir(), "aula-zip-files-"));
const TEMP = FOLDER.path;
/** The bundle of the example with clips (`embed`): its files `clips/` and `samples/` are in the zip. */
const CLIPS_ZIP = join(TEMP, "embed-clip.zip");
/** The bundle of the example with pictures (`m.Image`): its files `pictures/` are in the zip. */
const PICTURES_ZIP = join(TEMP, "image-scene.zip");
/** A zip of two videos: the bundles of two examples, each in its own folder, with one
 * `node_modules/`. The second has five chapters. */
const TWO_ZIP = join(TEMP, "two-videos.zip");
const TWO = [
  { folder: "examples/first-video", title: "First Video" },
  { folder: "examples/bank-funding-and-solvency", title: "Bank Funding and Solvency" },
];

/** Makes the bundle of the project in `folder` (`aula bundle`) at `zip`. */
const bundle = (folder: string, zip: string): void => {
  execFileSync("node", [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", folder, zip], { cwd: ROOT });
};

test.afterAll(() => {
  FOLDER.remove();
});

test.beforeAll(() => {
  bundle("examples/embed-clip", CLIPS_ZIP);
  bundle("examples/image-scene", PICTURES_ZIP);
  const two: Record<string, Uint8Array> = {};
  TWO.forEach(({ folder }, index) => {
    const name = folder.split("/").pop() ?? "";
    const zip = join(TEMP, `${name}.zip`);
    bundle(folder, zip);
    for (const [path, bytes] of Object.entries(unzipSync(readFileSync(zip)))) {
      two[path.startsWith("node_modules/") ? path : `0${String(index + 1)}-${name}/${path}`] = bytes;
    }
  });
  writeFileSync(TWO_ZIP, zipSync(two));
});

test.beforeEach(async ({ page }) => {
  await fakeNarrator(page, clickBrowser);
  await page.goto("/");
  // The page is ready: its first video is chosen, or it has no video yet.
  await expect(page.locator("main")).toHaveAttribute("data-playback", /^(paused|idle)$/);
});

/** The position of the player, in seconds. */
const position = (page: Page): Promise<number> => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);

test("a bundle zip with clips plays: the clip of an embed row covers the scene while it plays", async ({ page }) => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(CLIPS_ZIP);
  await expect(page.locator("nav ol button.on")).toContainText("Embed Clip", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The first clip is a video: its file comes from the zip (a blob), and it plays on the audio clock.
  const clip = page.locator("div.embed video");
  await expect(clip).toBeVisible({ timeout: 60_000 });
  await expect(clip).toHaveAttribute("src", /^blob:/);
  await expect(page.getByRole("alert")).toBeHidden();
  // The clip ends: the scene shows again.
  await expect(page.locator("div.embed")).toBeHidden({ timeout: 60_000 });
});

test("a bundle zip with pictures plays: each picture of m.Image is in the scene", async ({ page }) => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(PICTURES_ZIP);
  await expect(page.locator("nav ol button.on")).toContainText("Image Scene", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The files come from the zip: the render worker makes a texture of each picture of the scene.
  await expect(page.locator(".stage > canvas.frame")).toHaveAttribute("data-textures", /\d:[1-9]/, {
    timeout: 60_000,
  });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a zip of two videos opened again builds the chosen video from the new files: a seek to a chapter that is not drawn plays (#806)", async ({
  page,
}) => {
  const openZip = async (): Promise<void> => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Open a .zip file" }).click();
    await (await chooser).setFiles(TWO_ZIP);
  };
  const second = page.locator("nav ol button", { hasText: TWO[1]?.title ?? "" });
  await openZip();
  await second.click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The same zip again: the second video stays chosen, and its build starts on the new files.
  await openZip();
  // The page reads the zip after the file chooser closes. Until then it shows the old list and
  // the old chapters. When the zip opens, the second video is chosen again, paused at 0:00. The
  // video played before, so "paused" comes only from the new zip.
  await expect(page.locator("main")).toHaveAttribute("data-playback", "paused", { timeout: 60_000 });
  await expect(page.locator("nav ol button.on")).toContainText(TWO[1]?.title ?? "", { timeout: 60_000 });
  const chapters = page.getByRole("list", { name: "Chapters" }).getByRole("button");
  // The title and five chapters.
  await expect(chapters).toHaveCount(6, { timeout: 60_000 });
  // The last chapter is not drawn yet: the build draws it, and it plays.
  await chapters.last().click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator(".stage > canvas:not([hidden])")).toHaveAttribute("data-index", "5");
  const from = await position(page);
  await expect.poll(() => position(page), { timeout: 60_000 }).toBeGreaterThan(from + 1);
  await expect(page.getByRole("alert")).toBeHidden();
});
