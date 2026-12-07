// Finds one-frame glitches ("spikes") in a project as the web player shows them:
//
//   node packages/dev-scripts/spikes.ts <project folder> [<out folder>]
//
// It draws each chapter on the narrator's clock (aula-voice, the narrator of the CLI: `time` of each
// cue, then `timeChapter`), so the frames of the moves are the frames of the real video. It plays its Lottie file with lottie-web's light
// SVG renderer (the renderer of packages/aula-app) in Chromium, and samples it at 60 Hz (one sample
// per frame at 60 fps, or subframe samples for lower-rate Lotties). A sample that differs from both
// of its neighbours while they agree with each other is a spike: no intended motion jumps away for
// one sample and comes back. The whole-frame pictures of `aula preview` cannot see them (#338). Each
// spike is printed, and its before, spike and after pictures go to <out folder>. It exits with 1 when
// it finds one.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { chromium } from "@playwright/test";
import { readChapter, renderChapter, type ProjectDefinition } from "@beff/aula-core";
import { loadEngine } from "@beff/aula-core/run";
import { narrationScript } from "@beff/aula-core/text";

import { createAulaVoice } from "../aula-cli-src/src/aula-voice.ts";
import { timeChapter, type Timing } from "../aula-narration/src/index.ts";

interface Lottie {
  w: number;
  h: number;
  fr: number;
  ip: number;
  op: number;
}

/** Target display rate: at 60 fps this is 1 sample per Lottie frame (more on lower-rate Lotties). */
const DISPLAY_HZ = 60;
/** The size of the grey picture that the samples are compared on. */
const W = 214;
const H = 120;
/** A pixel changed when its grey level moved more than this. */
const PIXEL = 40;
/** A sample jumped when more than this share of its pixels changed. */
const JUMP = 0.004;

const [projectArg, outArg] = process.argv.slice(2);
if (projectArg === undefined) {
  process.stderr.write("usage: node packages/dev-scripts/spikes.ts <project folder> [<out folder>]\n");
  process.exit(2);
}
const folder = path.resolve(projectArg);
const out = path.resolve(outArg ?? path.join("spikes", path.basename(folder)));
const lottieWeb = createRequire(import.meta.url).resolve("lottie-web/build/player/lottie_light.js");

await loadEngine();
const project: ProjectDefinition = (await import(pathToFileURL(path.join(folder, "index.ts")).href)).default;
const texts = project.chapters.map((_, i) => {
  const read = readChapter(project, i + 1);
  if (read.value === undefined) throw new Error(`chapter ${String(i + 1)} did not read`);
  return read.value;
});
const narrations = narrationScript(project, texts);
const log = { out: console.log, write: (text: string) => process.stdout.write(text), err: console.error };
const effects = {
  clock: { now: () => performance.now(), timeout: (s: number) => AbortSignal.timeout(s * 1000) },
  fs: { ...fs, existsSync, readFileSync, statSync },
  log,
  spawn,
};
const narrator = createAulaVoice(effects, fetch, path.join(os.homedir(), ".cache/aula/models"));

/** The share of pixels that changed a lot between two grey pictures. */
function diff(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs((a[i] ?? 0) - (b[i] ?? 0)) > PIXEL) n++;
  return n / a.length;
}

/** The page side: `load(json)` loads a chapter, `grey(t)` gives sample `t` as a W x H grey picture. */
const PAGE = `
let anim;
window.load = (json) => {
  anim = lottie.loadAnimation({ container: document.getElementById("a"), renderer: "svg", loop: false, autoplay: false, animationData: JSON.parse(json) });
};
window.seek = (t) => anim.goToAndStop(t, true);
window.grey = async (t, w, h) => {
  anim.goToAndStop(t, true);
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(new XMLSerializer().serializeToString(document.querySelector("#a svg")));
  await img.decode();
  const g = new OffscreenCanvas(w, h).getContext("2d");
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const out = [];
  for (let i = 0; i < w * h; i++) out.push((px[4 * i] + px[4 * i + 1] + px[4 * i + 2]) / 3);
  return out;
};`;

/** The frame grid of a Lottie file that aula wrote. */
function frameGrid(json: string): Lottie {
  const value: unknown = JSON.parse(json);
  const field = (key: string): number => {
    const v: unknown = typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
    if (typeof v !== "number") throw new Error(`the Lottie file has no number ${key}`);
    return v;
  };
  return { w: field("w"), h: field("h"), fr: field("fr"), ip: field("ip"), op: field("op") };
}

const browser = await chromium.launch();
let total = 0;
for (let index = 1; index <= project.chapters.length; index++) {
  const cues = narrations[index] ?? [];
  const timings: Timing[] = [];
  for (const cue of cues) timings.push(await narrator.time(cue.words));
  const narration = timeChapter(cues, timings);
  const drawn = renderChapter(project, index, { narration });
  if (drawn.value === undefined) throw new Error(`chapter ${String(index)} did not draw`);
  const { lottie } = drawn.value;
  const data = frameGrid(lottie);
  const page = await browser.newPage({ viewport: { width: data.w, height: data.h } });
  await page.setContent(
    `<body style="margin:0"><div id="a" style="width:${String(data.w)}px;height:${String(data.h)}px"></div></body>`,
  );
  await page.addScriptTag({ path: lottieWeb });
  await page.addScriptTag({ content: PAGE });
  await page.evaluate(`load(${JSON.stringify(lottie)})`);
  const seek = (t: number) => page.evaluate(`seek(${String(t)})`);
  const sample = async (t: number): Promise<Uint8Array> => {
    const grey: unknown = await page.evaluate(`grey(${String(t)}, ${String(W)}, ${String(H)})`);
    if (!Array.isArray(grey) || grey.length !== W * H) throw new Error("the page gave no picture");
    return Uint8Array.from(grey, (v) => (typeof v === "number" ? v : 0));
  };

  const name = String(index).padStart(2, "0");
  const perFrame = Math.max(1, Math.round(DISPLAY_HZ / data.fr));
  const samples = (data.op - data.ip) * perFrame;
  const at = (k: number) => data.ip + k / perFrame;
  let [p0, p1] = [await sample(at(0)), await sample(at(1))];
  let found = 0;
  for (let k = 1; k < samples; k++) {
    const p2 = await sample(at(k + 1));
    const before = diff(p0, p1);
    const after = diff(p1, p2);
    if (before > JUMP && after > JUMP && diff(p0, p2) < Math.min(before, after) / 3) {
      found++;
      const t = at(k);
      process.stdout.write(`chapter ${name}: spike at frame ${t.toFixed(2)} (${(t / data.fr).toFixed(2)} s)\n`);
      mkdirSync(out, { recursive: true });
      for (const [tag, kk] of [
        ["a-before", k - 1],
        ["b-spike", k],
        ["c-after", k + 1],
      ] as const) {
        await seek(at(kk));
        await page.screenshot({ path: path.join(out, `${name}-f${t.toFixed(2)}-${tag}.png`) });
      }
    }
    [p0, p1] = [p1, p2];
  }
  process.stdout.write(`chapter ${name}: ${String(samples + 1)} samples, ${String(found)} spikes\n`);
  total += found;
  await page.close();
}
await browser.close();
if (total > 0) process.stdout.write(`pictures: ${out}\n`);
process.exit(total > 0 ? 1 : 0);
