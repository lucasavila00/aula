// The sampler of a scene: `using` frees it at the end of the scope, also after an error.
import { expect, test } from "vitest";

import { m, videoRun } from "../src/index.ts";
import { renderScene } from "../src/chapter-run.ts";
import { OP, OP_WORDS, getSamplerMemoized, type FrameCommands, type SceneSampler, memoryStorage } from "aula-engine";
import { pageEngine } from "aula-engine/test";

/** The root bag of a test. */
const tested = await pageEngine();

interface Fill {
  id: number;
  rgb: [number, number, number];
  /** The transform (a b c d e f) of the fill. */
  transform: number[];
  /** The bounds of the fill in the frame's pixels, when its outline is in this frame (id 0). */
  bounds?: { lo: [number, number]; hi: [number, number] } | undefined | null;
}

/** The points of the outline at word `at` of `words`/`floats`. */
function outlinePoints(words: Uint32Array, floats: Float32Array, at: number): [number, number][] {
  const out: [number, number][] = [];
  let i = at + 1;
  for (let p = 0; p < (words[at] ?? 0); p++) {
    const points = words[i] ?? 0;
    i += 2;
    for (let k = 0; k < points; k++) out.push([floats[i + 2 * k] ?? 0, floats[i + 2 * k + 1] ?? 0]);
    i += 2 * points;
  }
  return out;
}

/** Whether `fill` is the red of the test picture. */
const red = (fill: Fill): boolean => fill.rgb[0] === 1 && fill.rgb[1] === 0 && fill.rgb[2] === 0;

/** The fills of `frame`, in order: their colours, path ids and transforms, with their bounds
 * when the outline is in the frame's geometry (id 0: the band, and the copied text). */
function fills(frame: FrameCommands): Fill[] {
  const { words, floats } = frame;
  const out: Fill[] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.CLEAR) i += OP_WORDS.CLEAR;
    else if (op === OP.FILL || op === OP.STROKE) {
      const id = words[i + 1] ?? 0;
      const transform = [0, 1, 2, 3, 4, 5].map((k) => floats[i + 3 + k] ?? 0);
      let bounds: Fill["bounds"];
      if (id === 0) {
        let lo: [number, number] = [Infinity, Infinity];
        let hi: [number, number] = [-Infinity, -Infinity];
        for (const [x, y] of outlinePoints(words, floats, frame.geometry + (words[i + 2] ?? 0))) {
          const px = (transform[0] ?? 0) * x + (transform[2] ?? 0) * y + (transform[4] ?? 0);
          const py = (transform[1] ?? 0) * x + (transform[3] ?? 0) * y + (transform[5] ?? 0);
          lo = [Math.min(lo[0], px), Math.min(lo[1], py)];
          hi = [Math.max(hi[0], px), Math.max(hi[1], py)];
        }
        bounds = { lo, hi };
      }
      out.push({ id, rgb: [floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0], transform, bounds });
      i += op === OP.FILL ? OP_WORDS.FILL : OP_WORDS.STROKE;
    } else if (op === OP.PICTURE) i += OP_WORDS.PICTURE;
    else throw new Error(`unknown op ${String(op)}`);
  }
  return out;
}

test("an error in the scope of a sampler frees the sampler", async () => {
  await using _opened = await videoRun(await pageEngine());
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  }, {});
  // A module of its own: the use after the free below stops the module.
  await using runStorage = memoryStorage();
  const module = await getSamplerMemoized({ ...tested, runStorage });
  let kept: SceneSampler | undefined | null;
  const sample = (): void => {
    using sampler = module.load(run.scene);
    kept = sampler;
    expect(sampler.frame(0, 0).length).toBeGreaterThan(0);
    throw new Error("the paint stopped");
  };
  expect(sample).toThrow("the paint stopped");
  // The module has no sampler for the handle now: a use of it stops the module (a Rust panic).
  expect(() => kept?.frame(0, 0)).toThrow("unreachable");
});

test("a slide frame splits in two: its picture scaled into the top, its text in a solid band (#1262, #1311)", async () => {
  await using _run = await videoRun(await pageEngine());
  const picture = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: "#FF0000" })), { runTime: 1 });
  }, {});
  // The text scene centres its text (as `slideTextScene` does); the sampler moves it into the band.
  const text = renderScene((s) => {
    s.add(m.Text("Hello", { color: m.WHITE }));
    s.wait(0.1);
  }, {});
  const module = await getSamplerMemoized(await pageEngine());
  using pic = module.load(picture.scene);
  using words = module.load(text.scene);
  const { info } = pic;
  const last = Math.max(info.frames - 1, 0);
  const settled = fills(pic.frameWithoutChrome(last, last));
  const slide = fills(pic.slide(last, last, false, words, 0));
  const white = slide.filter((fill) => fill.rgb[0] === 1 && fill.rgb[1] === 1 && fill.rgb[2] === 1);
  // The picture alone, then the picture in the top part, a solid band, and the white text in it.
  expect(settled.some(red)).toBe(true);
  expect(slide.some(red)).toBe(true);
  expect(white.length).toBeGreaterThan(0);
  expect(settled.some((fill) => fill.rgb[0] === 1 && fill.rgb[1] === 1 && fill.rgb[2] === 1)).toBe(false);
  // The picture is scaled to fit the top two thirds (with the sampler's margin), at rest here:
  // its transform's scale is the fit, where the plain frame's is 1.
  const margin = info.height * 0.025;
  const top = info.height * (2 / 3);
  const fit = Math.min((info.width - 2 * margin) / info.width, (top - 2 * margin) / info.height);
  const plainRed = settled.find(red);
  const slideRed = slide.find(red);
  expect(slideRed?.transform[0]).toBeCloseTo(fit, 5);
  expect(plainRed?.transform[0]).toBeCloseTo(1, 5);
  // The band: one solid fill in the background colour, across the bottom third, drawn after
  // the picture and before the text.
  const bandAt = slide.findIndex(
    (fill) =>
      fill.rgb[0] === info.background[0] && fill.rgb[1] === info.background[1] && fill.rgb[2] === info.background[2],
  );
  expect(bandAt).toBeGreaterThanOrEqual(0);
  expect(bandAt).toBeLessThan(slide.findIndex((fill) => white.includes(fill)));
  expect(bandAt).toBeGreaterThan(slide.findIndex(red));
  const band = slide[bandAt];
  expect(band?.bounds?.lo[0]).toBeCloseTo(0, 3);
  expect(band?.bounds?.lo[1]).toBeCloseTo(top, 3);
  expect(band?.bounds?.hi[0]).toBeCloseTo(info.width, 3);
  expect(band?.bounds?.hi[1]).toBeCloseTo(info.height, 3);
  // The text's outlines are in this frame's geometry (path id 0), not in its own scene, and each
  // lands only in the band: no word over the picture, and no part outside the frame.
  expect(white.every((fill) => fill.id === 0)).toBe(true);
  for (const fill of white) {
    expect(fill.bounds?.lo[1]).toBeGreaterThanOrEqual(top - 1e-3);
    expect(fill.bounds?.hi[1]).toBeLessThanOrEqual(info.height + 1e-3);
    expect(fill.bounds?.lo[0]).toBeGreaterThanOrEqual(-1e-3);
    expect(fill.bounds?.hi[0]).toBeLessThanOrEqual(info.width + 1e-3);
  }
  // No shadow copy: no black fill paints the text a second time (the band itself is the
  // background colour, black only when the scene's background is).
  const black = slide.filter((fill) => fill.rgb[0] === 0 && fill.rgb[1] === 0 && fill.rgb[2] === 0);
  expect(black.length).toBeLessThanOrEqual(info.background.every((v) => v === 0) ? 1 : 0);
  // Without a text scene, a slide is the frame itself.
  expect(pic.slide(last, last, false, null, 0).length).toBe(pic.frameWithoutChrome(last, last).length);
});
