import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import { clickBrowser } from "../click-browser.ts";

// A project bundle (`aula bundle`) of a real video, opened in each build of the web app as a
// person opens it: the zip with the file button, the zip dropped on the page, and on the Pages
// build the unzipped bundle with "Open a folder". In each case the video plays: its sound starts
// and its clock moves.
//
// The browser starts the sound only in a click (click-browser.ts), as Safari does, and as Chrome
// does before the first click on the page. A drop is not a click, and a zip opens after the
// file picker closes, out of the click. The narrator is a fake that answers at once.
//
// Each test opens a new page: no click before it started the sound.

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const VIDEO = { folder: "projects/03-inside-the-rust-engine", title: "Inside the Rust Engine" };
const TEMP = mkdtempSync(join(tmpdir(), "aula-zip-"));
/** The bundle of the video, made with `aula bundle` before the tests. */
const ZIP = join(TEMP, "inside-the-rust-engine.zip");
/** The unzipped bundle: a project folder with its kit in `node_modules`. */
const FOLDER = join(TEMP, "inside-the-rust-engine");
/** The bundle of the example with clips (`embed`): its files `clips/` and `samples/` are in the zip. */
const CLIPS_ZIP = join(TEMP, "embed-clip.zip");
/** The bundle of the example with pictures (`m.Image`): its files `pictures/` are in the zip. */
const PICTURES_ZIP = join(TEMP, "image-scene.zip");

test.beforeAll(() => {
  execFileSync("node", [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", VIDEO.folder, ZIP], { cwd: ROOT });
  mkdirSync(FOLDER, { recursive: true });
  execFileSync("unzip", ["-q", ZIP, "-d", FOLDER]);
  execFileSync("node", [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", "examples/embed-clip", CLIPS_ZIP], {
    cwd: ROOT,
  });
  execFileSync(
    "node",
    [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", "examples/image-scene", PICTURES_ZIP],
    {
      cwd: ROOT,
    },
  );
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(clickBrowser);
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

test("a bundle zip opened with the file button plays: its sound starts and its clock moves", async ({ page }) => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(ZIP);
  // No other click: the click on the button started the sound.
  await plays(page);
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
  // The files come from the zip, and lottie-web draws each one as an image element of the scene.
  const pictures = page.locator("main svg image");
  await expect(pictures.first()).toBeAttached({ timeout: 60_000 });
  await expect(pictures.first()).toHaveAttribute("href", /^data:image\//);
  await expect(page.getByRole("alert")).toBeHidden();
});

/** The files of `folder`, as paths from it. */
function files(folder: string): { path: string; text: string }[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((path) => join(folder, path))
    .filter((full) => statSync(full).isFile())
    .map((full) => ({ path: relative(folder, full), text: readFileSync(full, "utf8") }));
}

test("an unzipped bundle opened with Open a folder plays after a click on its video", async ({ page }, info) => {
  test.skip(info.project.name !== "pages", "only the Pages build opens a folder");
  // The folder picker gives the unzipped bundle, copied into the origin private file system.
  await page.evaluate(async (folderFiles) => {
    const root = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("inside-the-rust-engine", { create: true });
    for (const { path, text } of folderFiles) {
      const parts = path.split("/");
      const name = parts.pop() ?? "";
      let folder = root;
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true });
      const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    }
    Object.defineProperty(window, "showDirectoryPicker", { value: () => Promise.resolve(root) });
  }, files(FOLDER));
  await page.getByRole("button", { name: "Open a folder" }).click();
  await expect(page.getByRole("button", { name: /Open another folder \(now inside-the-rust-engine\)/ })).toBeVisible();
  // The folder's video is the same entry as the real video of the list.
  await page.locator("nav ol button", { hasText: VIDEO.title }).click();
  await plays(page);
});
