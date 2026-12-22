// The engine leaves out the linear keys of the scene that the sampler interpolates to within a
// small error (`prune` of crates/aula-scene/src/keys.rs). This test draws each chapter of each fixture
// video it lists (`fixtures/bank-funding-and-solvency` and `fixtures/image-scene`, whose scenes
// prune) twice, with the pruned scene and with every key (`prune: false`), and checks
// that the sampler draws the same picture from both: every track of the pruned scene is within the
// error of the same track of the full scene, at every key time of the full scene. A track is linear
// between its keys, so these times hold the largest difference. It also prints the size and the
// keys of each video, before and after.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

import { Capabilities } from "@beff/diy";
import { renderChapter, videoRun } from "@beff/aula";
import {
  estimateNarration,
  narrationScript,
  readScene,
  type SceneKey,
  type SceneData,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import { expect, test } from "vitest";

import { KIND, LAYER, SLOT } from "./scene.ts";
import type { FsCapability } from "aula-voice/node";
import { texts } from "../../aula-video/src/chapters.ts";
import { fixtureVideo } from "./fixture-video.ts";
import { nodeEngine } from "@beff/aula/node";
import type { RepositoryModulesCapability } from "../../aula-cli/src/capabilities.ts";
import { nodeModules } from "../../aula-cli/src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, readFileSync, statSync },
  repositoryModules: nodeModules,
});

/** The tracks of a shape layer: their names, their error and their count of numbers (0: the
 * outlines, which `MORPH` draws). The errors are those of the crate (`POINT_ERROR` and the others):
 * pixels, a scale factor, a colour channel (0 to 1) and an opacity (0 to 1). */
const SHAPE = [
  { name: "outlines", error: 0, count: 0 },
  { name: "position", error: 0.01, count: 2 },
  { name: "scale", error: 0.00001, count: 2 },
  { name: "fill colour", error: 0.001, count: 3 },
  { name: "fill opacity", error: 0.001, count: 1 },
  { name: "stroke colour", error: 0.001, count: 3 },
  { name: "stroke opacity", error: 0.001, count: 1 },
  { name: "stroke width", error: 0.01, count: 1 },
  { name: "morph", error: 0.01, count: -1 },
];
/** The tracks of a picture layer. */
const PICTURE = [
  { name: "unused", error: 0, count: 0 },
  { name: "position", error: 0.01, count: 2 },
  { name: "scale", error: 0.00001, count: 2 },
  { name: "rotation", error: 0.01, count: 1 },
  { name: "opacity", error: 0.001, count: 1 },
];

/** The `count` numbers at word `at`. */
const numbers = (floats: Float32Array, at: number, count: number): number[] =>
  Array.from(floats.subarray(at, at + count));

/** The points, in pixels, of the outline of the key `placed` of an `OUTLINE` track: an outline of
 * the scene, relative to its first point, and the place of that point. */
function outlinePoints({ words, floats, outlines }: SceneData, placed: SceneKey | undefined | null): number[] {
  const out: number[] = [];
  const v = placed?.value ?? 0;
  const at = outlines[words[v] ?? 0] ?? 0;
  const place = [floats[v + 1] ?? 0, floats[v + 2] ?? 0];
  let i = at + 1;
  for (let p = 0; p < (words[at] ?? 0); p++) {
    const points = words[i] ?? 0;
    const xy = floats.subarray(i + 2, i + 2 + 2 * points);
    out.push(...Array.from(xy, (x, k) => x + (place[k % 2] ?? 0)));
    i += 2 + 2 * points;
  }
  return out;
}

/** What the sampler reads from `keys` at time `t`: a hold holds, any other key interpolates
 * linearly to the next. */
function valueAt(keys: SceneKey[], t: number, value: (key: SceneKey) => number[]): number[] {
  let at = 0;
  while (at + 1 < keys.length && (keys[at + 1]?.time ?? Infinity) <= t) at++;
  const key = keys[at];
  const next = keys[at + 1];
  if (key == null) throw new Error("a track with no key");
  const from = value(key);
  if (next == null || key.hold || t <= key.time) return from;
  const to = value(next);
  if (to.length !== from.length) return from;
  const w = (t - key.time) / (next.time - key.time);
  return from.map((x, i) => x + w * ((to[i] ?? x) - x));
}

/** The points of the outline that the `morph` track `keys` of a layer with `outlines` draws at time
 * `t`, as the sampler makes it: `k + w` is the outline at share `w` between outline `k` and `k + 1`,
 * and outlines that do not have the same points do not interpolate. */
function drawnAt(info: SceneData, outlines: SceneKey[], keys: SceneKey[], t: number): number[] {
  const { words, floats } = info;
  const [v = 0] = valueAt(keys, t, (k) => [(words[k.value] ?? 0) + (floats[k.value + 1] ?? 0)]);
  const k = Math.min(Math.max(0, Math.floor(v)), outlines.length - 1);
  const points = (i: number) => outlinePoints(info, outlines[i]);
  const a = points(k);
  const w = v - k;
  if (w <= 0 || k === outlines.length - 1) return a;
  const b = points(k + 1);
  if (b.length !== a.length) return a;
  return a.map((x, i) => x + w * ((b[i] ?? x) - x));
}

/** The holds of `keys`. */
const holds = (keys: SceneKey[]): number => keys.filter((k) => k.hold).length;

interface Stats {
  keys: number;
  worst: number;
  problems: string[];
}

/** Compares the segments of the scene `pruned` with those of `full`: the same segments, and each
 * track of a `RAW` one within the error of the same track of `full` at each key time of `full`.
 * Adds each difference to `stats.problems`. */
function compare(full: Uint8Array, pruned: Uint8Array, place: string, stats: Stats): void {
  const [a, b] = [readScene(tested, full), readScene(tested, pruned)];
  const [layersA, layersB] = [a.layers, b.layers];
  if (layersA.length !== layersB.length) {
    stats.problems.push(`${place}: another number of layers`);
    return;
  }
  for (const [i, layer] of layersA.entries()) {
    const other = layersB[i];
    if (other == null) continue;
    if (
      other.start !== layer.start ||
      other.stop !== layer.stop ||
      other.flags !== layer.flags ||
      other.segments.length !== layer.segments.length
    ) {
      stats.problems.push(`${place}/layer ${String(i)}: another span, kind or segments`);
      continue;
    }
    for (const [j, segment] of layer.segments.entries()) {
      const twin = other.segments[j];
      const at = `${place}/layer ${String(i)}/segment ${String(j)}`;
      if (twin == null || twin.kind !== segment.kind || twin.from !== segment.from) {
        stats.problems.push(`${at}: another segment`);
        continue;
      }
      if (segment.kind !== KIND.RAW) {
        if (twin.paint.join() !== segment.paint.join()) stats.problems.push(`${at}: another paint`);
        continue;
      }
      const tracks = (layer.flags & LAYER.PICTURE) === 0 ? SHAPE : PICTURE;
      for (const [slot, track] of tracks.entries()) {
        const [keysA, keysB] = [segment.tracks[slot] ?? [], twin.tracks[slot] ?? []];
        stats.keys += keysB.length;
        if (keysA.length === 0 || track.count === 0) continue;
        const where = `${at}/${track.name}`;
        if (keysB[0]?.time !== keysA[0]?.time || keysB.at(-1)?.time !== keysA.at(-1)?.time) {
          stats.problems.push(`${where}: the first or the last key is gone`);
        }
        if (holds(keysB) !== holds(keysA)) stats.problems.push(`${where}: a hold is gone`);
        for (const { time } of keysA) {
          const [x, y] =
            track.count < 0
              ? [
                  drawnAt(a, segment.tracks[SLOT.OUTLINE] ?? [], keysA, time),
                  drawnAt(b, twin.tracks[SLOT.OUTLINE] ?? [], keysB, time),
                ]
              : [
                  valueAt(keysA, time, (k) => numbers(a.floats, k.value, track.count)),
                  valueAt(keysB, time, (k) => numbers(b.floats, k.value, track.count)),
                ];
          if (x.length !== y.length) {
            stats.problems.push(`${where} at frame ${String(time)}: another number of values`);
            continue;
          }
          const miss = x.reduce((m, v, k) => Math.max(m, Math.abs(v - (y[k] ?? v))), 0);
          stats.worst = Math.max(stats.worst, miss / track.error);
          // An f32 number of the scene is within 1e-7 of its own size.
          const limit = track.error + 1e-6 * Math.max(1, ...x.map(Math.abs));
          if (miss > limit)
            stats.problems.push(
              `${where} at frame ${String(time)}: ${String(miss)} is more than ${String(track.error)}`,
            );
        }
      }
    }
  }
}

/** The number of keys of the scene. */
const countKeys = (scene: Uint8Array): number =>
  readScene(tested, scene)
    .layers.flatMap((l) => l.segments)
    .reduce((n, s) => n + s.tracks.reduce((m, t) => m + t.length, 0), 0);

const folders = ["bank-funding-and-solvency", "image-scene"].map((name) => path.join(ROOT, "fixtures", name));

const mb = (bytes: number): string => (bytes / 1e6).toFixed(2);

test("the fixture videos play the same from the pruned scene as from the full one", { timeout: 900_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  expect(folders.length).toBe(2);
  const rows: string[] = [];
  for (const folder of folders) {
    const loaded = await fixtureVideo(capabilities, ROOT, path.dirname(folder), path.basename(folder));
    const project = loaded.video;
    const h = loaded.host;
    const script = narrationScript(tested, project, texts(project, h));
    const total = { full: 0, pruned: 0, fullGzip: 0, prunedGzip: 0, fullKeys: 0, prunedKeys: 0, worst: 0 };
    for (const [index, cues] of script.entries()) {
      const narration = estimateNarration(tested, cues, "en");
      const full = renderChapter(project, index, { voice: "aula/george", host: h, narration, prune: false });
      const pruned = renderChapter(project, index, { voice: "aula/george", host: h, narration });
      expect(full.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
      const [a, b] = [full.value?.scene, pruned.value?.scene];
      if (a == null || b == null) throw new Error(`${folder} chapter ${String(index)} did not draw`);
      expect(pruned.value?.timeline.frames).toBe(full.value?.timeline.frames);
      const stats: Stats = { keys: 0, worst: 0, problems: [] };
      const place = `${path.basename(folder)} chapter ${String(index)}`;
      compare(a, b, place, stats);
      expect(stats.problems.slice(0, 5)).toEqual([]);
      total.full += a.length;
      total.pruned += b.length;
      total.fullGzip += gzipSync(a).length;
      total.prunedGzip += gzipSync(b).length;
      total.fullKeys += countKeys(a);
      total.prunedKeys += stats.keys;
      total.worst = Math.max(total.worst, stats.worst);
    }
    expect(total.prunedKeys).toBeLessThan(total.fullKeys);
    rows.push(
      `| ${path.basename(folder)} | ${mb(total.full)} / ${mb(total.pruned)} | ${mb(total.fullGzip)} / ${mb(total.prunedGzip)} | ` +
        `${String(total.fullKeys)} / ${String(total.prunedKeys)} | ${total.worst.toFixed(2)} |`,
    );
  }
  console.log(
    [
      "| Project | Raw MB (full / pruned) | Gzip MB | Keys | Worst error / limit |",
      "| --- | --- | --- | --- | --- |",
      ...rows,
    ].join("\n"),
  );
});
