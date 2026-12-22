// The engine stores each animation of a chapter one time, and the sampler computes each frame from
// that description (#901). This test draws each chapter of each example of fixtures/ twice: with the scene of the
// engine, and with the oracle (`oracle: true`), a recording that takes no description of an
// animation and keeps every look and every key. The sampler draws the same frames from both:
//
// - the same commands, with the same paths and points;
// - each number within the error of the scene: 0.012 px for a point (the error of a pruned key,
//   and the outline pool rounds a point to 0.001 px), 0.0011 for a colour or an opacity, and
//   0.011 px for the width of a stroke;
// - between two tape frames (a move that is compressed or stretched to its share of the say), the
//   oracle draws a line between two looks, and the scene computes the frame at its own time: there
//   the frame can differ by the move of one tape frame (`agrees`).

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { renderChapter, videoRun } from "@beff/aula";
import {
  estimateNarration,
  narrationScript,
  OP,
  OP_WORDS,
  readScene,
  type SceneSampler,
  type AssetsCapability,
  type RunStorageCapability,
  type TexCapability,
  getSamplerMemoized,
} from "aula-engine";
import { expect, test } from "vitest";

import type { FsCapability } from "aula-voice/node";
import { texts } from "../../aula-video/src/chapters.ts";
import { fixtureVideos } from "./fixture-video.ts";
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

/** The errors of a number of a command, by what it is. */
const ERROR = { point: 0.012, paint: 0.0011, width: 0.011 };

/** One drawn command: its op, the numbers of its paint, the width of its stroke in pixels, and the
 * points of each path of its outline after its transform, in pixels. */
interface Command {
  op: number;
  paint: number[];
  width: number;
  paths: number[][];
}

/** The commands of frame `k` of `sampler`. */
function commands(sampler: SceneSampler, k: number): Command[] {
  const f = sampler.frame(k, k);
  const [w, fl] = [f.words, f.floats];
  const out: Command[] = [];
  let i = f.commands;
  while (i < f.commands + f.length) {
    const op = w[i] ?? OP.CLEAR;
    if (op === OP.CLEAR) {
      i += OP_WORDS.CLEAR;
      continue;
    }
    if (op === OP.PICTURE) {
      out.push({ op, paint: [fl[i + 8] ?? 0], width: 0, paths: [Array.from(fl.subarray(i + 2, i + 8))] });
      i += OP_WORDS.PICTURE;
      continue;
    }
    const [id, word] = [w[i + 1] ?? 0, w[i + 2] ?? 0];
    const [a, b, c, d, e, g] = Array.from(fl.subarray(i + 3, i + 9));
    const [words, floats, at] = [w, fl, (id === 0 ? f.geometry : f.scene) + word];
    const paths: number[][] = [];
    let j = at + 1;
    for (let p = 0; p < (words[at] ?? 0); p++) {
      const n = words[j] ?? 0;
      j += 2;
      const points: number[] = [];
      for (let q = 0; q < n; q++) {
        const [x, y] = [floats[j + 2 * q] ?? 0, floats[j + 2 * q + 1] ?? 0];
        points.push((a ?? 0) * x + (c ?? 0) * y + (e ?? 0), (b ?? 0) * x + (d ?? 0) * y + (g ?? 0));
      }
      paths.push(points);
      j += 2 * n;
    }
    const scale = Math.sqrt(Math.abs((a ?? 0) * (d ?? 0) - (b ?? 0) * (c ?? 0)));
    const stroke = op === OP.STROKE;
    out.push({
      op,
      paint: Array.from(fl.subarray(i + 9, i + 13)),
      width: stroke ? (fl[i + 13] ?? 0) * scale : 0,
      paths,
    });
    i += stroke ? OP_WORDS.STROKE : OP_WORDS.FILL;
  }
  return out;
}

/** The parts of a number of a frame, in `Flat.parts`. */
const POINT = 0;
const PAINT = 1;
const OPACITY = 2;
const WIDTH = 3;
const FLAT_ERROR = [ERROR.point, ERROR.paint, ERROR.paint, ERROR.width];

/** One frame as plain arrays, with the numbers of `commands` in the order of `numbers`: `form` is
 * the op, the number of paths and the length of each path of each command; `values` are the
 * numbers and `parts` what each one is. The arrays grow and are used again from frame to frame. */
class Flat {
  form = new Int32Array(1024);
  formLength = 0;
  values = new Float64Array(4096);
  parts = new Uint8Array(4096);
  length = 0;
}

/** Frame `k` of `sampler`, in `out`: the same numbers as `commands`, with
 * no object for each command. */
function flatten(sampler: SceneSampler, k: number, out: Flat): Flat {
  const f = sampler.frame(k, k);
  const [w, fl] = [f.words, f.floats];
  let form = out.form;
  let values = out.values;
  let parts = out.parts;
  let formLength = 0;
  let length = 0;
  const growForm = (): void => {
    const grown = new Int32Array(form.length * 2);
    grown.set(form);
    form = grown;
  };
  const growValues = (): void => {
    const grownValues = new Float64Array(values.length * 2);
    grownValues.set(values);
    values = grownValues;
    const grownParts = new Uint8Array(parts.length * 2);
    grownParts.set(parts);
    parts = grownParts;
  };
  const addForm = (n: number): void => {
    if (formLength === form.length) growForm();
    form[formLength++] = n;
  };
  let i = f.commands;
  const end = f.commands + f.length;
  while (i < end) {
    const op = w[i] ?? OP.CLEAR;
    if (op === OP.CLEAR) {
      i += OP_WORDS.CLEAR;
      continue;
    }
    if (op === OP.PICTURE) {
      addForm(op);
      addForm(1);
      addForm(6);
      while (length + 2 > values.length) growValues();
      values[length] = fl[i + 8] ?? 0;
      parts[length++] = PAINT;
      values[length] = 0;
      parts[length++] = WIDTH;
      while (length + 6 > values.length) growValues();
      for (let q = i + 2; q < i + 8; q++) {
        values[length] = fl[q] ?? 0;
        parts[length++] = POINT;
      }
      i += OP_WORDS.PICTURE;
      continue;
    }
    const [id, word] = [w[i + 1] ?? 0, w[i + 2] ?? 0];
    const [a, b, c, d, e, g] = [
      fl[i + 3] ?? 0,
      fl[i + 4] ?? 0,
      fl[i + 5] ?? 0,
      fl[i + 6] ?? 0,
      fl[i + 7] ?? 0,
      fl[i + 8] ?? 0,
    ];
    const [words, floats, at] = [w, fl, (id === 0 ? f.geometry : f.scene) + word];
    const stroke = op === OP.STROKE;
    const count = words[at] ?? 0;
    addForm(op);
    addForm(count);
    while (length + 5 > values.length) growValues();
    for (let q = 0; q < 4; q++) {
      values[length] = fl[i + 9 + q] ?? 0;
      parts[length++] = q === 3 ? OPACITY : PAINT;
    }
    values[length] = stroke ? (fl[i + 13] ?? 0) * Math.sqrt(Math.abs(a * d - b * c)) : 0;
    parts[length++] = WIDTH;
    let j = at + 1;
    for (let p = 0; p < count; p++) {
      const n = words[j] ?? 0;
      addForm(2 * n);
      j += 2;
      while (length + 2 * n > values.length) growValues();
      for (let q = 0; q < n; q++) {
        const [x, y] = [floats[j + 2 * q] ?? 0, floats[j + 2 * q + 1] ?? 0];
        values[length] = a * x + c * y + e;
        parts[length++] = POINT;
        values[length] = b * x + d * y + g;
        parts[length++] = POINT;
      }
      j += 2 * n;
    }
    i += stroke ? OP_WORDS.STROKE : OP_WORDS.FILL;
  }
  out.form = form;
  out.formLength = formLength;
  out.values = values;
  out.parts = parts;
  out.length = length;
  return out;
}

/** Whether two flat frames are `equal`: the same commands, paths and points, each number within
 * its error. */
function sameFlat(x: Flat, y: Flat): boolean {
  if (x.formLength !== y.formLength || x.length !== y.length) return false;
  const [xf, yf] = [x.form, y.form];
  for (let i = 0; i < x.formLength; i++) {
    if (xf[i] !== yf[i]) return false;
  }
  const [xv, yv, xp, errors] = [x.values, y.values, x.parts, FLAT_ERROR];
  for (let i = 0; i < x.length; i++) {
    const error = errors[xp[i] ?? 0] ?? 0;
    const d = (xv[i] ?? 0) - (yv[i] ?? 0);
    if (!(d <= error && d >= -error)) return false;
  }
  return true;
}

/** Whether two frames have the same commands, paths and points. */
function sameForm(x: Command[], y: Command[]): boolean {
  return (
    x.length === y.length &&
    x.every(
      (c, i) =>
        c.op === y[i]?.op &&
        c.paths.length === y[i]?.paths.length &&
        c.paths.every((p, j) => p.length === y[i]?.paths[j]?.length),
    )
  );
}

/** What a number of a command is. */
type Part = "point" | "paint" | "opacity" | "width";

/** Calls `f` with each number of `c`, what it is, and the same number of each command of `others`
 * (all of the form of `c`). */
function numbers(c: Command, others: Command[], f: (v: number, part: Part, of: number[]) => void): void {
  c.paint.forEach((v, j) =>
    f(
      v,
      j === 3 ? "opacity" : "paint",
      others.map((o) => o.paint[j] ?? Number.NaN),
    ),
  );
  f(
    c.width,
    "width",
    others.map((o) => o.width),
  );
  c.paths.forEach((p, j) =>
    p.forEach((v, k) =>
      f(
        v,
        "point",
        others.map((o) => o.paths[j]?.[k] ?? Number.NaN),
      ),
    ),
  );
}

/** The error of a number of a command. */
function errorOf(part: Part): number {
  return part === "point" ? ERROR.point : part === "width" ? ERROR.width : ERROR.paint;
}

/** Whether `x` and `y` have the same commands, paths and points, each number within its error. */
function equal(x: Command[], y: Command[]): boolean {
  if (!sameForm(x, y)) return false;
  return x.every((c, i) => {
    let same = true;
    numbers(c, [y[i] ?? c], (v, part, [o]) => {
      if (!(Math.abs(v - (o ?? Number.NaN)) <= errorOf(part))) same = false;
    });
    return same;
  });
}

/** How far the ends of the paths of `drawn` (one command in several frames, of any form) move:
 * the most that a coordinate of the last point of a path changes. A part that grows or shrinks
 * changes its form, and its end moves this far in a tape frame. */
function endMove(drawn: Command[]): number {
  let most = 0;
  for (const a of drawn) {
    for (const b of drawn) {
      a.paths.forEach((p, j) => {
        const q = b.paths[j];
        if (q == null || p.length < 2 || q.length < 2) return;
        for (const d of [2, 1]) most = Math.max(most, Math.abs((p[p.length - d] ?? 0) - (q[q.length - d] ?? 0)));
      });
    }
  }
  return most;
}

/** What it costs to leave a command with no pair (`pairs`), in pixels. */
const SKIP = 1000;

/** Whether two commands can be one leaf in two frames: the same op. */
function kin(c: Command, d: Command): boolean {
  return c.op === d.op;
}

/** The command of `y` that is the leaf of each command of `x` in another frame, or none: the
 * pairs in drawing order whose cost is least. A pair of two kin commands costs the distance of
 * their first points; a command with no pair costs `SKIP`. A layer that shows in one frame and
 * not in the other has no pair. */
function pairs(x: Command[], y: Command[]): (Command | undefined | null)[] {
  if (x.length === y.length && x.every((c, i) => y[i] != null && kin(c, y[i]))) return [...y];
  const cost = (c: Command, d: Command) =>
    kin(c, d)
      ? Math.hypot((c.paths[0]?.[0] ?? 0) - (d.paths[0]?.[0] ?? 0), (c.paths[0]?.[1] ?? 0) - (d.paths[0]?.[1] ?? 0))
      : Number.POSITIVE_INFINITY;
  const [n, m] = [x.length, y.length];
  const best = new Float64Array((n + 1) * (m + 1));
  const at = (i: number, j: number) => best[i * (m + 1) + j] ?? 0;
  const pair = (i: number, j: number) => {
    const [c, d] = [x[i], y[j]];
    return c == null || d == null ? Number.POSITIVE_INFINITY : cost(c, d) + at(i + 1, j + 1);
  };
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      best[i * (m + 1) + j] =
        i === n || j === m ? SKIP * (n - i + m - j) : Math.min(pair(i, j), SKIP + at(i + 1, j), SKIP + at(i, j + 1));
    }
  }
  const out: (Command | undefined | null)[] = [];
  let [i, j] = [0, 0];
  while (i < n) {
    if (j < m && at(i, j) === pair(i, j)) {
      out.push(y[j]);
      [i, j] = [i + 1, j + 1];
    } else if (at(i, j) === SKIP + at(i + 1, j)) {
      out.push(undefined);
      i += 1;
    } else {
      j += 1;
    }
  }
  return out;
}

/** Whether `c` is a part of a path that grows or shrinks between the commands `drawn` (the same
 * leaf in the frames around it, of other forms): its paths are no more than those of the
 * largest one, each starts as the same path of the largest one, and its last curve lies within
 * that path, widened by how far the ends move. */
function partBetween(c: Command, drawn: Command[]): boolean {
  const size = (d: Command) => d.paths.reduce((n, p) => n + p.length, 0);
  const big = drawn.reduce((a, d) => (size(d) > size(a) ? d : a));
  if (c.paths.length > big.paths.length || size(c) > size(big)) return false;
  const slack = endMove(drawn) + ERROR.point;
  return c.paths.every((p, j) => {
    const q = big.paths[j] ?? [];
    if (p.length > q.length) return false;
    const head = Math.max(0, p.length - 8);
    for (let k = 0; k < head; k++) if (!(Math.abs((p[k] ?? 0) - (q[k] ?? 0)) <= ERROR.point)) return false;
    for (let k = head; k < p.length; k++) {
      const axis = q.filter((_, i) => i % 2 === k % 2);
      if ((p[k] ?? 0) < Math.min(...axis) - slack || (p[k] ?? 0) > Math.max(...axis) + slack) return false;
    }
    return true;
  });
}

/** Whether frame `k` of the scene draws as the oracle: the same commands, paths and points, each
 * number within its error. Between two tape frames (`between`), the scene computes the frame at
 * its own time, and the oracle shows the look of a tape frame: the frame can differ by the move of
 * one tape frame. There, each command of the scene is the leaf of a command of the oracle at
 * `k - 1`, `k` or `k + 1`, and:
 *
 * - with the form of one of them, each number is within the numbers of those of its form, widened
 *   by their spread, by how far the ends of the leaf move (a part that grows), and by the error;
 *   a leaf that one of them does not draw counts there with opacity 0 (it shows one tape frame
 *   early or late), and its move is that of the frames `k - 2` and `k + 2` too;
 * - else it is a part of a path between them (`partBetween`).
 *
 * And each command of the oracle at `k` that the scene does not draw is not drawn at `k - 1` or
 * `k + 1` either. */
function agrees(
  scene: Command[],
  oracle: (k: number) => Command[] | undefined | null,
  k: number,
  between: boolean,
): boolean {
  const at = oracle(k) ?? [];
  if (equal(scene, at)) return true;
  if (!between) return false;
  const near = [oracle(k - 1), at, oracle(k + 1)].filter((n): n is Command[] => n != null);
  const paired = near.map((n) => pairs(scene, n));
  const outer = [oracle(k - 2), oracle(k + 2)].flatMap((n) => (n == null ? [] : [pairs(scene, n)]));
  const mine = scene.every((c, i) => {
    const drawn = paired.flatMap((p) => (p[i] == null ? [] : [p[i]]));
    if (drawn.length === 0) return false;
    const absent = drawn.length < near.length;
    const same = drawn.filter((d) => sameForm([c], [d]));
    if (same.length === 0) return partBetween(c, drawn);
    const wide = absent
      ? [...same, ...outer.flatMap((p) => (p[i] != null && sameForm([c], [p[i]]) ? [p[i]] : []))]
      : same;
    const ends = endMove(absent ? [...drawn, ...wide] : drawn);
    let within = true;
    numbers(c, wide, (v, part, of) => {
      const lo = absent && part === "opacity" ? 0 : Math.min(...of);
      const hi = Math.max(...of);
      const move = Math.max(hi - lo, part === "point" ? ends : 0) + errorOf(part);
      if (v < lo - move || v > hi + move) within = false;
    });
    return within;
  });
  if (!mine) return false;
  const missing = pairs(at, scene).flatMap((d, i) => (d == null ? [i] : []));
  const sides = [oracle(k - 1), oracle(k + 1)].flatMap((n) => (n == null ? [] : [pairs(at, n)]));
  return missing.every((i) => sides.some((p) => p[i] == null));
}

/** The output frames that lie between two tape frames of the oracle: next to a key whose time is
 * not a whole frame (a move that is compressed or stretched). */
function betweenTapeFrames(oracle: Uint8Array): Set<number> {
  const frames = new Set<number>();
  for (const layer of readScene(tested, oracle).layers) {
    for (const time of layer.segments.flatMap((s) => s.tracks.flat().map((key) => key.time))) {
      if (time === Math.round(time)) continue;
      frames.add(Math.floor(time));
      frames.add(Math.ceil(time));
    }
  }
  return frames;
}

test("each chapter of the fixtures draws the frames of the oracle", { timeout: 900_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  // The videos of fixtures/index.ts, drafts too.
  const loaded = await fixtureVideos(capabilities, ROOT, path.join(ROOT, "fixtures"), true);
  const projects = loaded.videos;
  expect(projects.length).toBeGreaterThan(0);
  const sampler = await getSamplerMemoized(await nodeEngine());
  const problems: string[] = [];
  const mine = new Flat();
  const theirs = new Flat();
  for (const project of projects) {
    const h = loaded.host;
    const script = narrationScript(tested, project, texts(project, h));
    for (const [index, cues] of script.entries()) {
      const narration = estimateNarration(tested, cues, "en");
      const drawn = renderChapter(project, index, { voice: "aula/george", host: h, narration })?.value?.scene;
      const kept = renderChapter(project, index, { voice: "aula/george", host: h, narration, oracle: true })?.value
        ?.scene;
      if (drawn == null || kept == null) throw new Error(`${project.id} chapter ${String(index)} did not draw`);
      using one = sampler.load(drawn);
      using other = sampler.load(kept);
      const [info, oracleInfo] = [one.info, other.info];
      expect(info.frames).toBe(oracleInfo.frames);
      // Most frames are equal: the test compares them as flat arrays, and makes the commands
      // (`agrees`) only for a frame that is not equal and for the oracle frames around it.
      const oracleCommands = new Map<number, Command[]>();
      const oracle = (k: number): Command[] | undefined | null => {
        if (k < 0 || k >= oracleInfo.frames) return undefined;
        let found = oracleCommands.get(k);
        if (found == null) {
          found = commands(other, k);
          oracleCommands.set(k, found);
        }
        return found;
      };
      const between = betweenTapeFrames(kept);
      for (let k = 0; k < info.frames; k++) {
        if (sameFlat(flatten(one, k, mine), flatten(other, k, theirs))) continue;
        if (!agrees(commands(one, k), oracle, k, between.has(k))) {
          problems.push(`${project.id} chapter ${String(index)} frame ${String(k)}`);
        }
      }
    }
  }
  expect(problems).toEqual([]);
});
