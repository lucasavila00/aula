import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import { EXAMPLES } from "../examples.ts";

// The GitHub Pages build, served as static files. The page lists the real videos of projects/,
// project zips that the build makes with `aula bundle`, and opens one as any zip: it narrates and
// plays it. A zip opens also with the file button and from a link (`?src=`, after one click).
// Then the viewer opens a workspace folder and the page builds and plays its videos by itself.
// The folder is this repository's videos, examples and kit, copied into the origin private file
// system (the folder picker returns it). CI has no WebGPU: the settings choose a narration
// server, and a fake one answers with silence and even word times.
test.describe.configure({ mode: "serial" });

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const NARRATOR = "http://narrator.test";
const [first] = EXAMPLES;
if (!first) throw new Error("no example project");
let page: Page;

/** The texts the page asked the fake narrator to speak. */
const spoken: string[] = [];

/** A text that the fake narrator holds until the test releases it: a slow narrator. */
let held: { text: string; released: Promise<void>; release: () => void } | null = null;
const hold = (text: string): void => {
  const { promise, resolve } = Promise.withResolvers<void>();
  held = { text, released: promise, release: resolve };
};

/** A real video of projects/: the Pages build ships its zip. */
const VIDEO = { slug: "from-chapter-module-to-video", title: "From Chapter Module to Video" };

/** A zip of a short example, made with `aula bundle` before the tests. */
const ZIP = join(mkdtempSync(join(tmpdir(), "aula-pages-")), "equity-formula.zip");

/** The files of `folder` (followed through links), as paths from the repository root. */
function files(folder: string, keep: (path: string) => boolean, as = folder): { path: string; text: string }[] {
  const real = realpathSync(join(ROOT, folder));
  return readdirSync(real).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const full = join(real, name);
    const path = `${as}/${name}`;
    if (statSync(full).isDirectory()) return files(relative(ROOT, full), keep, path);
    return keep(path) ? [{ path, text: readFileSync(full, "utf8") }] : [];
  });
}

/** The workspace the page opens: the root package.json, workspace file and entry, the real
 * videos, the examples, the kit, and the framework package that the kit imports, in `node_modules`. */
const WORKSPACE = [
  { path: "package.json", text: readFileSync(join(ROOT, "package.json"), "utf8") },
  { path: "pnpm-workspace.yaml", text: readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8") },
  { path: "videos.ts", text: readFileSync(join(ROOT, "videos.ts"), "utf8") },
  ...["projects", "examples", "kit"].flatMap((folder) =>
    files(folder, (p) => !p.endsWith(".test.ts") && /\.(ts|js|json)$/.test(p)),
  ),
  ...files(
    "packages/aula-method",
    (p) => p.endsWith("/package.json") || (/\/src\/[^/]+\.ts$/.test(p) && !p.endsWith(".test.ts")),
    "node_modules/@beff/aula-method",
  ),
];

test.beforeAll(async ({ browser }) => {
  execFileSync("node", [join(ROOT, "packages/aula-cli/src/cli.ts"), "bundle", "equity-formula", ZIP], { cwd: ROOT });
  page = await browser.newPage();
  await page.route(`${NARRATOR}/speak`, async (route) => {
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({
        status: 204,
        headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" },
      });
      return;
    }
    const { text }: { text: string } = route.request().postDataJSON();
    if (held?.text === text) await held.released;
    spoken.push(text);
    const words = [...text.matchAll(/\S+/g)].map((m, i) => ({
      text: m[0],
      char: m.index,
      start: i * 0.3,
      end: i * 0.3 + 0.25,
    }));
    const samples = new Float32Array(Math.round(24_000 * 0.3 * Math.max(1, words.length)));
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ sample_rate: 24_000, samples: Buffer.from(samples.buffer).toString("base64"), words }),
    });
  });
  await page.addInitScript((narrator) => {
    localStorage.setItem("aula.settings", JSON.stringify({ narrator: { kind: "server", url: narrator } }));
    Object.defineProperty(window, "showDirectoryPicker", {
      value: async () => (await navigator.storage.getDirectory()).getDirectoryHandle("workspace"),
    });
  }, NARRATOR);
  await page.goto("/");
  await page.evaluate(async (workspace) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("workspace", { create: true });
    for (const { path, text } of workspace) {
      const parts = path.split("/");
      const name = parts.pop() ?? "";
      let folder = root;
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true });
      const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    }
  }, WORKSPACE);
});

test.afterAll(async () => {
  await page.close();
});

/** The list of videos in the sidebar. */
const videos = () => page.getByRole("list", { name: "Videos" }).getByRole("button");

test("the page lists the real videos; one click opens a video's zip, narrates it and plays it", async () => {
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  const own = page.getByRole("region", { name: "Your own video" });
  await expect(own.getByRole("button", { name: "Open a folder" })).toBeVisible();
  await expect(own.getByRole("button", { name: "Open a .zip file" })).toBeVisible();
  await videos().filter({ hasText: VIDEO.title }).click();
  // The opened zip's video is the same entry of the list, highlighted: it shows one time.
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("nav ul button.on")).toHaveText(VIDEO.title);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).not.toEqual([]);
});

test("a zip made by aula bundle opens with the file button, and plays to its end", async () => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(ZIP);
  await expect(page.locator("nav ul button.on")).toHaveText("Equity Formula");
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage svg path").first()).toBeAttached();
});

test("opening a folder lists its projects in place of the zip, each video one time", async () => {
  await page.getByRole("button", { name: "Open a folder" }).click();
  for (const example of EXAMPLES) {
    await expect(page.locator("nav ul button", { hasText: example.title }).first()).toBeVisible();
  }
  await expect(page.locator("nav ul button", { hasText: "Bank Funding and Solvency" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open another folder \(now workspace\)/ })).toBeVisible();
  // The folder has the real videos too: each shows one time.
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
});

test("one click plays a video in the page while it narrates, waits at the narrated end, and plays to its end", async () => {
  // A slow narrator: the last paragraph of chapter 1 waits until the test releases it.
  const last = "So equity is the gap between them.";
  hold(last);
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  const main = page.locator("main");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  const chapter = page.getByRole("list", { name: "Chapters" }).getByRole("button").nth(1);
  // Playback starts and goes into chapter 1 before chapter 1 is fully narrated.
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator(".stage > div[data-index]")).not.toHaveCount(0);
  await expect.poll(position, { timeout: 30_000 }).toBeGreaterThan(4);
  await expect(chapter).toHaveClass(/pending/);
  expect(spoken).not.toContain(last);
  // It waits at the narrated end, like a video that buffers.
  await expect(main).toHaveAttribute("data-playback", "waiting", { timeout: 30_000 });
  const waited = await position();
  expect(spoken).not.toContain(last);
  held?.release();
  // It continues once the rest is narrated.
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(waited + 1);
  await expect(chapter).not.toHaveClass(/pending/);
  held = null;
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).toContain(last);
});

test("a chapter with m.MathTex builds and plays in the page", async () => {
  await page.locator("nav ul button", { hasText: "Equity Formula" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".chapters button.pending")).toHaveCount(0);
  await expect(page.locator(".stage svg path").first()).toBeAttached();
});

test("settings: the saved narrator, and reset to the build's default (WebGPU)", async () => {
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: "Server" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Server URL" })).toHaveValue(NARRATOR);
  await page.getByRole("button", { name: "Reset to default" }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("aula.settings"))).toBeNull();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("radio", { name: /WebGPU/ })).toBeChecked();
  await page.getByRole("radio", { name: "Server" }).check();
  await page.getByRole("textbox", { name: "Server URL" }).fill(NARRATOR);
  await page.getByRole("button", { name: "Save" }).click();
  await expect
    .poll(async () => JSON.parse((await page.evaluate(() => localStorage.getItem("aula.settings"))) ?? "null"))
    .toEqual({ narrator: { kind: "server", url: NARRATOR } });
});

test("an edit in the folder: the page builds the changed chapter again", async () => {
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const chapters = page.getByRole("list", { name: "Chapters" }).getByRole("button");
  await page.evaluate(async () => {
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("workspace");
    for (const part of ["examples", "two-columns"]) folder = await folder.getDirectoryHandle(part);
    const handle = await folder.getFileHandle("a-bank-in-two-columns.ts");
    const text = await (await handle.getFile()).text();
    const writable = await handle.createWritable();
    await writable.write(text.replace('heading: "A bank in two columns"', 'heading: "A bank in two columns, edited"'));
    await writable.close();
  });
  await expect(chapters.nth(1)).toContainText("edited", { timeout: 30_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a link with ?src= names the host, and opens its zip after one click", async () => {
  await page.goto(`/?src=videos/${VIDEO.slug}.zip`);
  const open = page.getByRole("button", { name: "Open the video from 127.0.0.1:8766" });
  await expect(open).toBeVisible();
  await expect(page.locator("nav ul button.on")).toHaveCount(0);
  await open.click();
  await expect(page.locator("nav ul button.on")).toHaveText(VIDEO.title);
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});
