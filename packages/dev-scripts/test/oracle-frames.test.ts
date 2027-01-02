// The engine stores each animation of a chapter one time, and the sampler computes each frame from
// that description (#901). This test draws the chapters of the examples of fixtures/ twice: with the scene of the
// engine, and with the oracle (`oracle: true`), a recording that takes no description of an
// animation and keeps the look of each step of a play (240 each second). The sampler draws the same frames from both:
//
// - the same commands, with the same paths and points;
// - each number within the error of the scene: 0.0011 for a colour or an opacity, 0.011 px for the
//   width of a stroke, and 0.2 px for a point. A key shape is at most 0.1 px from the shape that the
//   code drew. The end of a line that draws itself moves in steps in the oracle, because the number
//   of its curves changes: there the two differ by the move of a part of one step.

import { Capabilities } from "@beff/diy";
import { renderChapter, videoRun } from "@beff/aula/commands";
import {
  FPS,
  chapterNames,
  OP,
  OP_WORDS,
  type SceneSampler,
  type AssetsCapability,
  type HighlightCapability,
  type RunStorageCapability,
  type TexCapability,
  getSamplerMemoized,
} from "aula-engine";
import { expect, test } from "vitest";

import { texts } from "aula-project/test/texts";
import { FIXTURES, loadFixtures } from "aula-project/test/loaded-fixture";
import { estimateNarration, pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

const capabilities = Capabilities.create<AssetsCapability | HighlightCapability | RunStorageCapability | TexCapability>(
  {
    ...tested,
  },
);

/** The errors of a number of a command, by what it is. */
const ERROR = { point: 0.2, paint: 0.0011, width: 0.011 };

/** The parts of a number of a frame, in `Flat.parts`. */
const POINT = 0;
const PAINT = 1;
const OPACITY = 2;
const WIDTH = 3;
const FLAT_ERROR = [ERROR.point, ERROR.paint, ERROR.paint, ERROR.width];

/** One frame as plain arrays, with the numbers of its commands: `form` is
 * the op, the number of paths and the length of each path of each command; `values` are the
 * numbers and `parts` what each one is. The arrays grow and are used again from frame to frame. */
class Flat {
  form = new Int32Array(1024);
  formLength = 0;
  values = new Float64Array(4096);
  parts = new Uint8Array(4096);
  length = 0;
}

/** Frame `k` of `sampler`, in `out`. */
function flatten(sampler: SceneSampler, k: number, out: Flat): Flat {
  const f = sampler.frame(k / FPS, k / FPS, "world");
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
    if (op === OP.UNCLIP) {
      addForm(op);
      i += OP_WORDS.UNCLIP;
      continue;
    }
    if (op === OP.LIGHT) {
      addForm(op);
      while (length + 4 > values.length) growValues();
      for (let q = 1; q <= 4; q++) {
        values[length] = fl[i + q] ?? 0;
        parts[length++] = PAINT;
      }
      i += OP_WORDS.LIGHT;
      continue;
    }
    if (op === OP.FOCUS) {
      addForm(op);
      while (length + 1 > values.length) growValues();
      values[length] = fl[i + 1] ?? 0;
      parts[length++] = WIDTH;
      i += OP_WORDS.FOCUS;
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
    const clip = op === OP.CLIP;
    const area = op === OP.AREA;
    const count = words[at] ?? 0;
    addForm(op);
    addForm(count);
    if (area) {
      while (length + 2 > values.length) growValues();
      values[length] = fl[i + 9] ?? 0;
      parts[length++] = WIDTH;
      values[length] = fl[i + 10] ?? 0;
      parts[length++] = PAINT;
    } else if (!clip) {
      // A clip has a path and a transform only: no colour and no width.
      while (length + 5 > values.length) growValues();
      for (let q = 0; q < 4; q++) {
        values[length] = fl[i + 9 + q] ?? 0;
        parts[length++] = q === 3 ? OPACITY : PAINT;
      }
      values[length] = stroke ? (fl[i + 13] ?? 0) * Math.sqrt(Math.abs(a * d - b * c)) : 0;
      parts[length++] = WIDTH;
    }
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
    i += clip ? OP_WORDS.CLIP : area ? OP_WORDS.AREA : stroke ? OP_WORDS.STROKE : OP_WORDS.FILL;
  }
  out.form = form;
  out.formLength = formLength;
  out.values = values;
  out.parts = parts;
  out.length = length;
  return out;
}

/** Whether two flat frames are equal: the same commands, paths and points, each number within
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

/** The chapters of two fixtures that take long. In `bank-funding-and-solvency`, chapters 3 and 4 have the kinds of animation that no
 * other fixture has: redraws and a lagged start, and a fade transform. The animations of `video-fonts` are also in the other fixtures. */
const ONLY: Readonly<Record<string, readonly number[]>> = { "bank-funding-and-solvency": [3, 4], "video-fonts": [] };

test("the chapters of the fixtures draw the frames of the oracle", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  // The videos of fixtures/aula.json.
  const loaded = await loadFixtures(capabilities, FIXTURES);
  const videos = loaded.videos;
  expect(videos.length).toBeGreaterThan(0);
  const sampler = await getSamplerMemoized(await pageEngine());
  const problems: string[] = [];
  const mine = new Flat();
  const theirs = new Flat();
  for (const video of videos) {
    const h = loaded.host;
    const read = texts(video, h);
    for (const index of chapterNames(video).keys()) {
      if (ONLY[video.localId]?.includes(index) === false) continue;
      const narration = estimateNarration(tested, video, read, index);
      const drawn = renderChapter(video, index, { host: h, narration })?.value?.scene;
      const kept = renderChapter(video, index, { host: h, narration, oracle: true })?.value?.scene;
      if (drawn == null || kept == null) throw new Error(`${video.localId} chapter ${String(index)} did not draw`);
      using one = sampler.load(drawn);
      using other = sampler.load(kept);
      expect(one.info.seconds).toBe(other.info.seconds);
      // Each fourth frame: an animation has some of them.
      for (let k = 0; k < Math.round(one.info.seconds * FPS); k += 4) {
        if (!sameFlat(flatten(one, k, mine), flatten(other, k, theirs))) {
          problems.push(`${video.localId} chapter ${String(index)} frame ${String(k)}`);
        }
      }
    }
  }
  expect(problems).toEqual([]);
});
