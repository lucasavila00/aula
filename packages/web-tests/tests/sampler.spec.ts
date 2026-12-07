import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

// The web app (the render worker in the browser) and Node run the same sampler module
// (crates/aula-sampler): for the same scene, they must give the same command buffers, byte for
// byte. packages/dev-scripts/scene-hashes.ts draws each chapter of the 3 videos of projects/ in Node and hashes the
// commands of about 40 frames of each; the page loads the same module and hashes the same frames.
const SAMPLER = fileURLToPath(new URL("../../aula-core/src/generated/sampler.wasm", import.meta.url));
const HASHES = fileURLToPath(new URL("../../dev-scripts/scene-hashes.ts", import.meta.url));

// The page side: the SHA-256 of the commands and the geometry of each frame of `frames`.
const PAGE = `
window.hashes = async (frames) => {
  const { instance } = await WebAssembly.instantiateStreaming(fetch("/sampler.wasm"));
  const e = instance.exports;
  const bytes = new Uint8Array(await (await fetch("/scene")).arrayBuffer());
  const at = e.stage(bytes.length);
  new Uint8Array(e.memory.buffer, at, bytes.length).set(bytes);
  const handle = e.load();
  if (handle < 0) throw new Error("the scene did not load");
  const out = {};
  for (const k of frames) {
    const words = e.frame(handle, k);
    const commands = new Uint8Array(e.memory.buffer, e.commands_ptr(handle), 4 * words);
    const geometry = new Uint8Array(e.memory.buffer, e.geometry_ptr(handle), 4 * e.geometry_len(handle));
    const both = new Uint8Array(commands.length + geometry.length);
    both.set(commands);
    both.set(geometry, commands.length);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", both));
    out[k] = [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  e.release(handle);
  return out;
};`;

test("the browser and Node sample the same command buffers from the scenes of the 3 videos", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "the check of #826 is Chromium against Node");
  test.setTimeout(15 * 60_000);
  const out = mkdtempSync(path.join(tmpdir(), "aula-scenes-"));
  try {
    const run = spawnSync("node", [HASHES, out], { stdio: ["ignore", "inherit", "inherit"] });
    expect(run.status).toBe(0);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- scene-hashes.ts wrote this file in this run
    const node = JSON.parse(readFileSync(path.join(out, "hashes.json"), "utf8")) as Record<
      string,
      Record<string, string>
    >;
    const files = Object.keys(node);
    expect(files.length).toBeGreaterThan(10);
    // localhost is a secure origin: the page has crypto.subtle.
    let scene = "";
    await page.route("http://localhost:9/**", async (route) => {
      const name = new URL(route.request().url()).pathname;
      if (name === "/sampler.wasm")
        await route.fulfill({ body: readFileSync(SAMPLER), contentType: "application/wasm" });
      else if (name === "/scene") await route.fulfill({ body: readFileSync(path.join(out, scene)) });
      else await route.fulfill({ body: `<script>${PAGE}</script>`, contentType: "text/html" });
    });
    await page.goto("http://localhost:9/");
    let frames = 0;
    for (const file of files) {
      scene = file;
      const expected = node[file] ?? {};
      const sampled = Object.keys(expected).map(Number);
      expect(sampled.length).toBeGreaterThan(1);
      const browser: unknown = await page.evaluate(`window.hashes(${JSON.stringify(sampled)})`);
      expect(browser, file).toEqual(expected);
      frames += sampled.length;
    }
    console.log(`${String(files.length)} scenes, ${String(frames)} frames: the same command buffers`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
