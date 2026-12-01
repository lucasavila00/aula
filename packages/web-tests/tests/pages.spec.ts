import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import { EXAMPLES } from "../examples.ts";

// The GitHub Pages build, served as static files. Before the viewer opens a folder, the page
// lists the examples that ship with the build, and narrates and plays them as any project. Then
// the viewer opens a workspace folder and the page builds and plays its videos by itself. The
// folder is this repository's examples and kit, copied into the origin private file system (the
// folder picker returns it). CI has no WebGPU: the settings choose a narration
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
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => (release = resolve));
  held = { text, released, release };
};

/** The examples of the build (packages/aula-web-pages/src/examples.ts), by title. */
const BUILT_IN = ["From Chapter Module to Video", "Two Columns", "Equity Formula"];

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

/** The workspace the page opens: the root package.json and workspace file, the example
 * projects, the kit, and the framework package that the kit imports, in `node_modules`. */
const WORKSPACE = [
  { path: "package.json", text: readFileSync(join(ROOT, "package.json"), "utf8") },
  { path: "pnpm-workspace.yaml", text: readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8") },
  ...files("projects", (p) => !p.endsWith(".test.ts") && /\.(ts|js|json)$/.test(p)),
  ...files(
    "packages/aula-method",
    (p) => p.endsWith("/package.json") || (/\/src\/[^/]+\.ts$/.test(p) && !p.endsWith(".test.ts")),
    "node_modules/@beff/aula-method",
  ),
];

test.beforeAll(async ({ browser }) => {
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

test("with no folder, the page lists the examples, narrates one and plays it while it narrates", async () => {
  await expect(page.locator("nav ul button")).toHaveCount(BUILT_IN.length);
  for (const title of BUILT_IN) {
    await expect(page.locator("nav ul button", { hasText: title }).first()).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Open your own folder" })).toBeVisible();
  // A slow narrator: the last paragraph of chapter 1 waits until the test releases it.
  const last = "So equity is the gap between them.";
  hold(last);
  await page.locator("nav ul button", { hasText: "Two Columns" }).first().click();
  const main = page.locator("main");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  const chapter = page.getByRole("list", { name: "Chapters" }).getByRole("button").nth(1);
  // Playback starts and goes into chapter 1 before chapter 1 is fully narrated.
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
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
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).toContain(last);
  held = null;
});

test("opening a folder replaces the examples with its projects", async () => {
  await page.getByRole("button", { name: "Open your own folder" }).click();
  for (const example of EXAMPLES) {
    await expect(page.locator("nav ul button", { hasText: example.title }).first()).toBeVisible();
  }
  await expect(page.locator("nav ul button", { hasText: "Bank Funding and Solvency" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open another folder \(now workspace\)/ })).toBeVisible();
});

test("one click builds and plays a video in the page, to its end", async () => {
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator(".stage > div[data-index]")).not.toHaveCount(0);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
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
    for (const part of ["projects", "two-columns"]) folder = await folder.getDirectoryHandle(part);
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
