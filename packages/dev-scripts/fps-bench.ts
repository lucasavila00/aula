// `pnpm bench:fps [<folder>...]`: what the frame rate of the engine costs, on the built engine
// (default: every project of projects/). The rate is the one in the built engine (`FPS` in
// crates/aula-engine/src/chapter.rs and packages/aula-core/src/run.ts). To measure another rate, change
// both, run `pnpm build:engine`, and run this command again. It measures:
// - in Node, for each project: the size of the Lottie file of each chapter (raw and gzip), its
//   keyframes and its hold keyframes, and the time of `renderChapter` for every chapter (the
//   median of 3 passes). The chapters are narrated first with aula-voice, outside the timing;
// - in headless Chromium, with no GPU, on the Pages build (`aula site` of the folders): for each
//   project, the time from the click on the video to `data-build="done"`, then the playback of its
//   busiest chapter (the largest Lottie file) for 15 seconds: the mean and p95 time between two
//   animation frames, the frames that a 60 Hz display drops, the CPU time of the main thread for
//   each second, and the JS heap of the page after a garbage collection; after the build, the JS
//   heap and the resident memory of all the processes of the browser. The narrator is a fake
//   (silence, at once), as in the web tests, so the build time is the engine and the page only.
// It writes a Markdown table to stdout and the numbers to `.cache/fps-bench/fps-<rate>.json`.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import { chromium } from "@playwright/test";

import { loadTex } from "../aula-core/src/run.ts";
import { type Diagnostic, type Narration, renderDiagnostic } from "../aula-core/src/text.ts";
import { frames as bundleFrames } from "../aula-app/src/build/frames.ts";
import { loadProjects, workspaceHost } from "../aula-project/src/workspace.ts";
import { createLocks } from "../aula-cli-src/src/locks.ts";
import { createAulaVoice } from "../aula-cli-src/src/aula-voice.ts";
import { joinChapter } from "../aula-narration/src/index.ts";

const root = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const out = path.join(root, ".cache/fps-bench");
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };
const effects = {
  clock: { now: () => performance.now(), timeout: (s: number) => AbortSignal.timeout(s * 1000) },
  fs: { ...fs, existsSync, readFileSync, statSync },
  log,
  spawn,
};
const locks = createLocks(effects, path.join(os.homedir(), ".cache/aula/heavy.lock"));
const narrator = createAulaVoice(effects, fetch, path.join(os.homedir(), ".cache/aula/models"));
/** The seconds of playback that the browser measures. */
const WINDOW = 15;
/** The time of one frame of a 60 Hz display, in milliseconds. */
const DISPLAY_MS = 1000 / 60;

const failure = (diagnostics: readonly Diagnostic[]): Error =>
  new Error(diagnostics.map((d) => renderDiagnostic(d)).join("\n"));
const since = (start: number): number => (performance.now() - start) / 1000;
const median = (xs: readonly number[]): number => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** The keyframes in a Lottie value, and those that hold (`h: 1`). */
function keyframes(value: unknown): { all: number; holds: number } {
  const count = { all: 0, holds: 0 };
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (typeof x !== "object" || x === null) return;
    const k: unknown = Reflect.get(x, "k");
    if (Reflect.get(x, "a") === 1 && Array.isArray(k)) {
      count.all += k.length;
      count.holds += k.filter((f: unknown) => typeof f === "object" && f !== null && Reflect.get(f, "h") === 1).length;
    }
    Object.values(x).forEach(walk);
  };
  walk(value);
  return count;
}

interface BenchChapter {
  raw: number;
  gzip: number;
  keyframes: number;
  holds: number;
}

/** The Lottie build of `folder` in Node, as the watch path of `aula web` runs it. */
async function nodeBuild(folder: string): Promise<{ seconds: number[]; fps: number; chapters: BenchChapter[] }> {
  const esbuild = await import("esbuild-wasm");
  const parent = path.dirname(path.resolve(root, folder));
  const at = (file: string): string => path.join(parent, file);
  const files = {
    name: () => Promise.resolve(path.basename(parent)),
    read: async (file: string) => (existsSync(at(file)) ? fs.readFile(at(file), "utf8") : null),
    list: async (sub: string) =>
      sub === ""
        ? [path.basename(folder)]
        : existsSync(at(sub))
          ? (await fs.readdir(at(sub), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
          : [],
    watch: () => undefined,
  };
  const modules = path.join(out, "modules");
  await fs.mkdir(modules, { recursive: true });
  let count = 0;
  const loader = {
    load: async (bundle: { code: string }) => {
      count += 1;
      const file = path.join(modules, `${path.basename(folder)}-${String(count)}.mjs`);
      await fs.writeFile(file, bundle.code);
      const url = pathToFileURL(file).href;
      return { url, exports: (await import(url)) as unknown };
    },
  };
  const source = (file: string): string => pathToFileURL(path.join(root, file)).href;
  const player = {
    "@beff/aula": source("packages/aula/src/index.ts"),
    "@beff/aula-method": source("packages/aula-method/src/index.ts"),
  };
  const loaded = await loadProjects(files, workspaceHost(bundleFrames), loader, esbuild, player);
  await esbuild.stop();
  await loadTex();
  if (loaded._tag === "Left") throw failure(loaded.left);
  const [project] = loaded.right;
  if (project === undefined) throw new Error(`${folder} has no index.ts`);
  const script = project.script();
  if (script._tag === "Left") throw failure(script.left);
  log.out(`== Narration of ${folder} (not timed)`);
  const narrations: Narration[] = [];
  const release = await locks.heavy();
  try {
    for (const chapter of script.right.script) {
      const speeches = [];
      for (const cue of chapter) speeches.push(await narrator.speak(cue.words));
      narrations.push(joinChapter(chapter, speeches).narration);
    }
  } finally {
    await release();
  }
  const seconds: number[] = [];
  let lotties: string[] = [];
  for (let pass = 0; pass < 3; pass++) {
    const start = performance.now();
    lotties = narrations.map((narration, index) => {
      const drawn = project.render(index, narration);
      if (drawn._tag === "Left") throw failure(drawn.left);
      return drawn.right.lottie;
    });
    seconds.push(since(start));
  }
  let fps = 0;
  const chapters = lotties.map((text): BenchChapter => {
    const json: unknown = JSON.parse(text);
    fps = typeof json === "object" && json !== null ? Number(Reflect.get(json, "fr")) : 0;
    const { all, holds } = keyframes(json);
    return { raw: Buffer.byteLength(text), gzip: gzipSync(text).length, keyframes: all, holds };
  });
  return { seconds, fps, chapters };
}

/** Serves the files of `folder` on a free port of 127.0.0.1. */
async function serve(folder: string): Promise<{ url: string; close: () => void }> {
  const types: Record<string, string> = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
  };
  const server = http.createServer((request, response) => {
    const name = decodeURIComponent(new URL(request.url ?? "/", "http://x").pathname);
    const file = path.join(folder, name.endsWith("/") ? `${name}index.html` : name);
    if (!existsSync(file)) {
      response.writeHead(404);
      response.end();
      return;
    }
    void fs.readFile(file).then((body) => {
      response.writeHead(200, { "content-type": types[path.extname(file)] ?? "application/octet-stream" });
      response.end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("the server has no port");
  return { url: `http://127.0.0.1:${String(address.port)}/`, close: () => server.close() };
}

/** The page side: the narrator workers are a fake that gives silence at once (as in
 * packages/web-tests/tests/smooth.spec.ts). */
const FAKE_NARRATOR = `
const speech = (given) => {
  const words = given.map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
  return { words, samples: new Float32Array(Math.round(24000 * 0.3 * Math.max(1, words.length))) };
};
class FakeNarrator extends EventTarget {
  postMessage({ port }) {
    port.addEventListener("message", ({ data: { id, kind, words: given } }) => {
      const { words, samples } = speech(given);
      if (kind === "time") port.postMessage({ kind: "timing", id, samples: samples.length, sampleRate: 24000, words });
      else port.postMessage({ kind: "speech", id, samples, sampleRate: 24000, words }, [samples.buffer]);
    });
    port.start();
  }
  terminate() {}
}
Object.defineProperty(window, "Worker", {
  value: new Proxy(Worker, {
    construct: (real, args) =>
      /\\/assets\\/(?:aula-voice-)?worker-[^/]*\\.js$/.test(String(args[0])) ? new FakeNarrator() : Reflect.construct(real, args),
  }),
});`;

/** The page side: the times of the animation frames for `ms` milliseconds. */
const FRAMES = (ms: number): string => `new Promise((resolve) => {
  const times = [];
  const end = performance.now() + ${String(ms)};
  const tick = (t) => { times.push(t); if (t < end) requestAnimationFrame(tick); else resolve(times); };
  requestAnimationFrame(tick);
})`;

interface Browser {
  build: number;
  /** After the build, after a garbage collection: the JS heap of the page and the resident
   * memory of all the processes of the browser (the tab, its workers, the GPU process), in MB. */
  builtHeap: number;
  builtMemory: number;
  mean: number;
  p95: number;
  dropped: number;
  mainCpu: number;
  heap: number;
}

/** The resident memory of the child processes of this process and of their descendants, in MB
 * (`ps`, Linux and macOS): the browser, while it is the only child. */
function residentMemory(): number {
  const pid = process.pid;
  const ps = spawnSync("ps", ["-eo", "pid=,ppid=,rss="], { encoding: "utf8" });
  const rows = ps.stdout
    .trim()
    .split("\n")
    .map((line): [number, number, number] => {
      const [p = 0, parent = 0, rss = 0] = line.trim().split(/\s+/).map(Number);
      return [p, parent, rss];
    });
  const tree = new Set([pid]);
  let size = 0;
  let grew = true;
  while (grew) {
    const before = tree.size;
    for (const [p, parent] of rows) if (tree.has(parent)) tree.add(p);
    grew = tree.size > before;
  }
  for (const [p, , rss] of rows) if (p !== pid && tree.has(p)) size += rss;
  return size / 1024;
}

/** The build and playback of video `title` of the site at `url`, chapter `busiest` played. */
async function browserRun(url: string, title: string, busiest: number): Promise<Browser> {
  const browser = await chromium.launch({ args: ["--disable-gpu"] });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript({ content: FAKE_NARRATOR });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const metric = async (name: string): Promise<number> =>
      (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === name)?.value ?? 0;
    await page.goto(url);
    const start = performance.now();
    await page.getByRole("list", { name: "Videos" }).getByRole("button", { name: title }).click();
    await page.waitForSelector('main[data-build="done"]', { timeout: 10 * 60_000 });
    const build = since(start);
    await cdp.send("HeapProfiler.collectGarbage");
    const builtHeap = (await metric("JSHeapUsedSize")) / 1e6;
    const builtMemory = residentMemory();
    await page.locator("main .chapters button").nth(busiest).click();
    await page.waitForSelector(`.stage > div[data-index="${String(busiest)}"]`, { timeout: 10 * 60_000 });
    await page.waitForSelector('main[data-build="done"]', { timeout: 10 * 60_000 });
    await page.waitForSelector('main[data-playback="playing"]', { timeout: 60_000 });
    await page.waitForTimeout(1000);
    const cpu = await metric("TaskDuration");
    const times: unknown = await page.evaluate(FRAMES(WINDOW * 1000));
    const mainCpu = ((await metric("TaskDuration")) - cpu) / WINDOW;
    await cdp.send("HeapProfiler.collectGarbage");
    const heap = (await metric("JSHeapUsedSize")) / 1e6;
    if (!Array.isArray(times)) throw new Error("the page gave no frame times");
    const t = times.map(Number);
    const gaps = t.slice(1).map((x, i) => x - (t[i] ?? x));
    return {
      build,
      builtHeap,
      builtMemory,
      mean: gaps.reduce((s, g) => s + g, 0) / gaps.length,
      p95: gaps.toSorted((a, b) => a - b)[Math.floor(gaps.length * 0.95)] ?? 0,
      dropped: gaps.reduce((s, g) => s + Math.max(0, Math.round(g / DISPLAY_MS) - 1), 0),
      mainCpu,
      heap,
    };
  } finally {
    await browser.close();
  }
}

/** The title of the project in `folder`, from its index.ts. */
async function titleOf(folder: string): Promise<string> {
  const source = await fs.readFile(path.join(root, folder, "index.ts"), "utf8");
  const title = /title:\s*"([^"]+)"/.exec(source)?.[1];
  if (title === undefined) throw new Error(`${folder}/index.ts has no title`);
  return title;
}

const given = process.argv.slice(2);
const folders =
  given.length > 0
    ? given
    : (await fs.readdir(path.join(root, "projects"), { withFileTypes: true }))
        .filter((e) => e.isDirectory() && existsSync(path.join(root, "projects", e.name, "index.ts")))
        .map((e) => `projects/${e.name}`);

const results = [];
for (const folder of folders) {
  log.out(`== Lottie build of ${folder}`);
  results.push({ folder, node: await nodeBuild(folder) });
}

// The Pages build of the web app has the engine that `pnpm build:engine` made.
log.out("== Pages build and `aula site`");
const site = path.join(out, "site");
await fs.rm(site, { recursive: true, force: true });
for (const args of [
  ["--filter", "aula-web-pages", "build"],
  ["aula", "site", ...folders.map((f) => path.dirname(f)).filter((f, i, all) => all.indexOf(f) === i), site],
]) {
  const run = spawnSync("pnpm", args, { cwd: root, stdio: ["ignore", "ignore", "inherit"] });
  if (run.status !== 0) throw new Error(`pnpm ${args.join(" ")} failed`);
}
const server = await serve(site);
const rows = [];
try {
  for (const { folder, node } of results) {
    const busiest = node.chapters.reduce((best, c, i, all) => (c.raw > (all[best]?.raw ?? 0) ? i : best), 0);
    log.out(`== Browser: ${folder}, chapter ${String(busiest)} played`);
    const browser = await browserRun(server.url, await titleOf(folder), busiest);
    const sum = (f: (c: BenchChapter) => number): number => node.chapters.reduce((s, c) => s + f(c), 0);
    rows.push({
      folder,
      fps: node.fps,
      raw: sum((c) => c.raw),
      gzip: sum((c) => c.gzip),
      keyframes: sum((c) => c.keyframes),
      holds: sum((c) => c.holds),
      engine: median(node.seconds),
      busiest,
      browser,
      node,
    });
  }
} finally {
  server.close();
}

const fps = rows[0]?.fps ?? 0;
await fs.writeFile(path.join(out, `fps-${String(fps)}.json`), `${JSON.stringify(rows, null, 2)}\n`);
const mb = (bytes: number): string => (bytes / 1e6).toFixed(1);
const table = [
  `## aula bench:fps at ${String(fps)} fps`,
  "",
  `${os.cpus()[0]?.model ?? "?"}, ${String(os.availableParallelism())} CPUs, Node ${process.version}`,
  "",
  "| Project | Lottie MB raw / gzip | Keyframes (holds) | Engine s | Browser build s | Built: heap / all processes MB | Played chapter: frame ms mean / p95, dropped, main CPU s/s | Heap MB |",
  "| --- | --- | --- | --- | --- | --- | --- | --- |",
  ...rows.map(
    (r) =>
      `| ${r.folder} | ${mb(r.raw)} / ${mb(r.gzip)} | ${String(r.keyframes)} (${String(r.holds)}) | ${r.engine.toFixed(2)} | ${r.browser.build.toFixed(1)} | ${r.browser.builtHeap.toFixed(0)} / ${r.browser.builtMemory.toFixed(0)} | ${String(r.busiest)}: ${r.browser.mean.toFixed(1)} / ${r.browser.p95.toFixed(1)}, ${String(r.browser.dropped)}, ${r.browser.mainCpu.toFixed(2)} | ${r.browser.heap.toFixed(0)} |`,
  ),
  "",
].join("\n");
log.out(`\n${table}`);
log.out(`Numbers: ${path.join(out, `fps-${String(fps)}.json`)}`);
