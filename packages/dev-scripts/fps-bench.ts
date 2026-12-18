// `pnpm bench:fps [<folder>...]`: what the frame rate of the engine costs, on the built engine
// (default: the fixture videos `fixtures/bank-funding-and-solvency`, `fixtures/image-scene` and
// `fixtures/two-columns`). The rate is the one in the built engine (`FPS` in
// crates/aula-stage/src/chapter.rs and packages/aula-engine/src/run.ts). To measure another rate, change
// both, run `pnpm build:engine`, and run this command again. It measures:
// - in Node, for each project: the size of the scene of each chapter (raw and gzip), its keys and
//   its holds, and the time of `renderChapter` for every chapter (the median of 3 passes). The
//   chapters are narrated first with aula-voice, outside the timing;
// - in headless Chromium, with the GPU and with `--disable-gpu`, on the Pages build (`aula site`
//   of the folders), with the stage at 1280×720 pixels: for each project, the time from the load
//   of the page of the video to `data-build="done"`, then the playback of each chapter for `WINDOW` seconds:
//   the p95 time of a paint in the render worker, the mean and p95 time between two animation
//   frames of the page, the frames that a 60 Hz display drops, the CPU time of the main thread for
//   each second, and at the end the JS heap of the page after a garbage collection; after the
//   build, the JS heap and the resident memory of all the processes of the browser. The narrator
//   is a fake (silence, at once), as in the web tests, so the build time is the engine and the page
//   only.
// It writes a Markdown table to stdout and the numbers to `.cache/fps-bench/fps-<rate>.json`.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import { Capabilities } from "@beff/diy";
import { chromium } from "@playwright/test";

import {
  getEngine,
  Lazy,
  readScene,
  type Diagnostic,
  type MediaSource,
  type Narration,
  memoryStorage,
  type PinnedFile,
  type RunStorageCapability,
} from "aula-engine";
import { plainFrames } from "../aula-video/src/frames.ts";
import { loadProject, loadVideos, workspaceHost } from "aula-project";
import { packagedFiles, requireTex } from "aula-engine/node";
import { voiceNarrator, narratedChapter } from "aula-voice";
import { assetCache, type FsCapability, hostedBytes, requirePhonon } from "aula-voice/node";
import { writtenBundle } from "aula-project/node";
import { videoRun } from "@beff/aula";

const root = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
const out = path.join(root, ".cache/fps-bench");
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };
await using lazies = Lazy.scope();
await using runStorage = memoryStorage();
const models = assetCache(process.env, os.homedir());
const nodeFs = { ...fs, existsSync, statSync, readFileSync };
const effects = {
  runStorage,
  log,
  fs: nodeFs,
  assets: {
    ...packagedFiles((url) => fs.readFile(url)),
    hosted: (file: PinnedFile) => hostedBytes(effects, models, file),
  },
  http: (url: string, init?: { readonly headers?: Record<string, string> | null | undefined } | null | undefined) =>
    fetch(url, init?.headers == null ? {} : { headers: init.headers }),
  phonon: requirePhonon,
  tex: { sync: requireTex },
  clock: {
    now: () => performance.now(),
    wall: () => Date.now(),
    timeout: (seconds: number) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
    pause: () => new Promise<void>((done) => setImmediate(done)),
    after: (seconds: number, then: () => void) => {
      const timeout = setTimeout(then, seconds * 1000);
      return { [Symbol.dispose]: () => clearTimeout(timeout) };
    },
  },
  spawn,
};
await using aulaRun = await videoRun(effects);
const narrator = voiceNarrator(effects, "aula/aula", "en");
/** The seconds of playback of each chapter that the browser measures. */
const WINDOW = 6;
/** The time of one frame of a 60 Hz display, in milliseconds. */
const DISPLAY_MS = 1000 / 60;

const failure = (diagnostics: readonly Diagnostic[]): Error =>
  new Error(diagnostics.map((d) => getEngine(effects).engine.renderDiagnostic(d)).join("\n"));
const since = (start: number): number => (performance.now() - start) / 1000;
const median = (xs: readonly number[]): number => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

/** The keys of a scene, and those that hold. */
function keysOf(capabilities: Capabilities<RunStorageCapability>, scene: Uint8Array): { all: number; holds: number } {
  const count = { all: 0, holds: 0 };
  for (const segment of readScene(capabilities, scene).layers.flatMap((l) => l.segments)) {
    for (const track of segment.tracks) {
      count.all += track.length;
      count.holds += track.filter((k) => k.hold).length;
    }
  }
  return count;
}

interface BenchChapter {
  raw: number;
  gzip: number;
  keys: number;
  holds: number;
}

/** The scene build of `folder` in Node, as the watch path of `aula web` runs it. */
async function nodeBuild(folder: string): Promise<{ seconds: number[]; chapters: BenchChapter[] }> {
  const esbuild = await import("esbuild-wasm");
  const parent = path.dirname(path.resolve(root, folder));
  const at = (file: string): string => path.join(parent, file);
  const files = {
    name: () => Promise.resolve(path.basename(parent)),
    // The `aula.json` of the parent folder, with this one video as its entry.
    read: async (file: string) =>
      file === "aula.json"
        ? JSON.stringify({
            ...JSON.parse(await fs.readFile(at(file), "utf8")),
            entry: `./${path.basename(folder)}/index.ts`,
          })
        : existsSync(at(file))
          ? fs.readFile(at(file), "utf8")
          : null,
    list: async (sub: string) =>
      sub === ""
        ? [path.basename(folder)]
        : existsSync(at(sub))
          ? (await fs.readdir(at(sub), { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name)
          : [],
    watch: () => undefined,
  };
  const modules = path.join(out, "modules", path.basename(folder));
  const source = (file: string): string => pathToFileURL(path.join(root, file)).href;
  const player = {
    "@beff/aula": source("packages/aula/src/index.ts"),
    "@beff/aula-method": source("packages/aula-method/src/index.ts"),
  };
  // The pictures of `m.Image`, from the files of the parent folder, as the CLI's host reads them.
  const media = (file: string): MediaSource | null | undefined =>
    existsSync(at(file)) && statSync(at(file)).isFile()
      ? { size: statSync(at(file)).size, read: () => new Uint8Array(readFileSync(at(file))) }
      : null;
  const host = workspaceHost(await plainFrames(effects), media);
  const loaded = await loadVideos(
    effects,
    files,
    host,
    (bundle) =>
      writtenBundle(
        Capabilities.create<FsCapability>({ fs: effects.fs }),
        modules,
        bundle.files,
        player,
        (url) => import(url),
      ),
    esbuild,
  );
  await esbuild.stop();
  if (loaded._tag === "Left") throw failure(loaded.left);
  const [video] = loaded.right.videos;
  if (video == null) throw new Error(`${folder} has no video`);
  const opened = await loadProject(effects, video, host);
  if (opened._tag === "Left") throw failure(opened.left);
  const project = opened.right;
  // The script and the renders run the code of the video: in an aula run, as the page runs them.
  const script = project.script();
  if (script._tag === "Left") throw failure(script.left);
  log.out(`== Narration of ${folder} (not timed)`);
  const narrations: Narration[] = [];
  for (const chapter of script.right.script) {
    const speeches = [];
    for (const cue of chapter) speeches.push(await narrator.speak(cue.words, cue));
    narrations.push(narratedChapter(effects, chapter, speeches).narration);
  }
  const seconds: number[] = [];
  let scenes: Uint8Array[] = [];
  for (let pass = 0; pass < 3; pass++) {
    const start = performance.now();
    scenes = narrations.map((narration, index) => {
      const drawn = project.render(index, narration, project.narrator);
      if (drawn._tag === "Left") throw failure(drawn.left);
      return drawn.right.scene;
    });
    seconds.push(since(start));
  }
  const chapters = scenes.map((scene): BenchChapter => {
    const { all, holds } = keysOf(effects, scene);
    return { raw: scene.byteLength, gzip: gzipSync(scene).length, keys: all, holds };
  });
  return { seconds, chapters };
}

/** Serves the files of `folder` on a free port of 127.0.0.1, cross-origin isolated (`await using`
 * stops the server). */
async function serve(folder: string): Promise<{ url: string } & AsyncDisposable> {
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
      // The isolation headers of `aula web`: the page is cross-origin isolated at once and does not
      // load again through the service worker.
      response.writeHead(200, {
        "content-type": types[path.extname(file)] ?? "application/octet-stream",
        "cross-origin-opener-policy": "same-origin",
        "cross-origin-embedder-policy": "require-corp",
      });
      response.end(body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("the server has no port");
  return {
    url: `http://127.0.0.1:${String(address.port)}/`,
    [Symbol.asyncDispose]: () => server[Symbol.asyncDispose](),
  };
}

/** The page side: the narrator workers are a fake that gives silence at once (as in
 * packages/web-tests/tests/smooth.spec.ts). */
const FAKE_NARRATOR = `
const speech = (given) => {
  const words = Uint32Array.from({ length: given.length }, (_, i) => Math.round(24000 * 0.3 * i));
  return { words, samples: new Float32Array(Math.round(24000 * 0.3 * Math.max(1, words.length))) };
};
class FakeNarrator extends EventTarget {
  postMessage({ port }) {
    // The page's second message is the weight file: the fake needs no model.
    if (!port) return;
    port.addEventListener("message", ({ data: { id, words: given } }) => {
      const { words, samples } = speech(given);
      port.postMessage({ kind: "speech", id, samples, sampleRate: 24000, words, sentences: undefined }, [samples.buffer]);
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

/** The playback of one chapter. */
interface Played {
  chapter: number;
  /** The p95 time of a paint in the render worker, in milliseconds. */
  paint: number;
  mean: number;
  p95: number;
  dropped: number;
  frames: number;
  mainCpu: number;
}

interface Browser {
  gpu: boolean;
  build: number;
  /** After the build, after a garbage collection: the JS heap of the page and the resident
   * memory of all the processes of the browser (the tab, its workers, the GPU process), in MB. */
  builtHeap: number;
  builtMemory: number;
  played: Played[];
  heap: number;
}

/** The stage at 1280×720 pixels (at a device pixel ratio of 1). */
const STAGE =
  ".player { max-width: none !important; width: 1280px !important; } .stage { width: 1280px; height: 720px; aspect-ratio: auto !important; }";

const p95 = (xs: readonly number[]): number => xs.toSorted((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? 0;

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

/** The build of the video `id` (the name of its folder) of the site at `url`, and the playback of
 * each of its `chapters`. */
async function browserRun(url: string, id: string, chapters: number, gpu: boolean): Promise<Browser> {
  await using browser = await chromium.launch({
    args: gpu ? ["--enable-gpu", "--use-angle=default"] : ["--disable-gpu"],
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  await page.addInitScript({ content: FAKE_NARRATOR });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const metric = async (name: string): Promise<number> =>
    (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === name)?.value ?? 0;
  // The page of the video builds it at its load.
  const start = performance.now();
  await page.goto(`${url}${id}/`);
  await page.addStyleTag({ content: STAGE });
  await page.waitForSelector('main[data-build="done"]', { timeout: 10 * 60_000 });
  const build = since(start);
  await cdp.send("HeapProfiler.collectGarbage");
  const builtHeap = (await metric("JSHeapUsedSize")) / 1e6;
  const builtMemory = residentMemory();
  // The worker of the pool that runs the render task: it has the paint times.
  const painting = await Promise.all(
    page.workers().map(async (w) => (await w.evaluate("Array.isArray(self.aulaPaintTimes)")) === true),
  );
  const renderer = page.workers().find((_, i) => painting[i]);
  if (!renderer)
    throw new Error(
      `no render worker in ${page
        .workers()
        .map((w) => w.url())
        .join(", ")}`,
    );
  // The rows of the Chapters tab start each chapter.
  await page.locator("[role=tab][data-tab=chapters]").click();
  const played: Played[] = [];
  for (let chapter = 0; chapter < chapters; chapter++) {
    await page.locator("main .chapters button").nth(chapter).click();
    await page.waitForSelector('main[data-playback="playing"]', { timeout: 60_000 });
    await page.waitForTimeout(500);
    await renderer.evaluate("self.aulaPaintTimes.splice(0)");
    const cpu = await metric("TaskDuration");
    const times: unknown = await page.evaluate(FRAMES(WINDOW * 1000));
    const mainCpu = ((await metric("TaskDuration")) - cpu) / WINDOW;
    const paints: unknown = await renderer.evaluate("self.aulaPaintTimes.splice(0)");
    if (!Array.isArray(times) || !Array.isArray(paints)) throw new Error("the page gave no frame times");
    const t = times.map(Number);
    const gaps = t.slice(1).map((x, i) => x - (t[i] ?? x));
    played.push({
      chapter,
      paint: p95(paints.map(Number)),
      mean: gaps.reduce((s, g) => s + g, 0) / gaps.length,
      p95: p95(gaps),
      dropped: gaps.reduce((s, g) => s + Math.max(0, Math.round(g / DISPLAY_MS) - 1), 0),
      frames: Math.round((t.at(-1) ?? 0) - (t[0] ?? 0)) / DISPLAY_MS,
      mainCpu,
    });
    log.out(`  chapter ${String(chapter)}: ${JSON.stringify(played.at(-1))}`);
  }
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = (await metric("JSHeapUsedSize")) / 1e6;
  return { gpu, build, builtHeap, builtMemory, played, heap };
}

const given = process.argv.slice(2);
const folders =
  given.length > 0 ? given : ["fixtures/bank-funding-and-solvency", "fixtures/image-scene", "fixtures/two-columns"];

const results = [];
for (const folder of folders) {
  log.out(`== Scene build of ${folder}`);
  results.push({ folder, node: await nodeBuild(folder) });
}

// The Pages build of the web app has the engine that `pnpm build:engine` made.
log.out("== Pages build and `aula site`");
const site = path.join(out, "site");
await fs.rm(site, { recursive: true, force: true });
// `aula site` runs in the root of the videos: the parent folder of the first one.
for (const [args, cwd] of [
  [["--filter", "aula-player", "build"], root],
  [["aula", "site", site], path.join(root, path.dirname(folders[0] ?? "fixtures/x"))],
] as const) {
  const run = spawnSync("pnpm", args, { cwd, stdio: ["ignore", "ignore", "inherit"] });
  if (run.status !== 0) throw new Error(`pnpm ${args.join(" ")} failed`);
}
await using server = await serve(site);
const rows = [];
for (const { folder, node } of results) {
  const browsers: Browser[] = [];
  for (const gpu of [true, false]) {
    log.out(`== Browser (${gpu ? "GPU" : "--disable-gpu"}): ${folder}`);
    browsers.push(await browserRun(server.url, path.basename(folder), node.chapters.length, gpu));
  }
  const sum = (f: (c: BenchChapter) => number): number => node.chapters.reduce((s, c) => s + f(c), 0);
  rows.push({
    folder,
    raw: sum((c) => c.raw),
    gzip: sum((c) => c.gzip),
    keys: sum((c) => c.keys),
    holds: sum((c) => c.holds),
    engine: median(node.seconds),
    browsers,
    node,
  });
}

await fs.writeFile(path.join(out, "fps-60.json"), `${JSON.stringify(rows, null, 2)}\n`);
const mb = (bytes: number): string => (bytes / 1e6).toFixed(1);
const most = (xs: readonly number[]): number => Math.max(0, ...xs);
const table = [
  "## aula bench:fps",
  "",
  `${os.cpus()[0]?.model ?? "?"}, ${String(os.availableParallelism())} CPUs, Node ${process.version}`,
  "",
  "| Project | GPU | Scene MB raw / gzip | Keys (holds) | Engine s | Browser build s | Built: heap / all processes MB | Paint p95 ms (worst chapter) | Frame ms p95 (worst) | Dropped frames | Main CPU s/s (worst) | Heap MB |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ...rows.flatMap((r) =>
    r.browsers.map((b) => {
      const dropped = b.played.reduce((s, p) => s + p.dropped, 0);
      const frames = b.played.reduce((s, p) => s + p.frames, 0);
      return `| ${r.folder} | ${b.gpu ? "yes" : "no"} | ${mb(r.raw)} / ${mb(r.gzip)} | ${String(r.keys)} (${String(r.holds)}) | ${r.engine.toFixed(2)} | ${b.build.toFixed(1)} | ${b.builtHeap.toFixed(0)} / ${b.builtMemory.toFixed(0)} | ${most(b.played.map((p) => p.paint)).toFixed(2)} | ${most(b.played.map((p) => p.p95)).toFixed(1)} | ${String(dropped)} of ${frames.toFixed(0)} (${((100 * dropped) / Math.max(1, frames)).toFixed(2)}%) | ${most(b.played.map((p) => p.mainCpu)).toFixed(3)} | ${b.heap.toFixed(0)} |`;
    }),
  ),
  "",
].join("\n");
log.out(`\n${table}`);
log.out(`Numbers: ${path.join(out, "fps-60.json")}`);
