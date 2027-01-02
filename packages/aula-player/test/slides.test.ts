// The slides of a video: their ids and order, and the text scene of a paragraph (the words,
// with no shadow, centred and sized to the band's inner box; the sampler moves them into the
// band), at the one size and lines of its video (`slideLayout` of the engine).

import { m } from "@beff/aula";
import { videoRun } from "@beff/aula/commands";
import { getEngine, OP, OP_WORDS, type FrameCommands, getSamplerMemoized, stackHost } from "aula-engine";
import { expect, test } from "vitest";

import { SLIDE_MOVE_SECONDS, slideMoveTime } from "../src/slide-list.ts";
import { slideTextScenes } from "aula-project";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

/** What the texts of the slides take from a video with the default theme. */
const plain = { theme: m.theme, language: "en", place: { id: "aula.json", line: 1, col: 1 } } as const;

/** The paragraph `text` of one sentence, as the engine takes it. */
const slide = (text: string) => ({ text, sentences: new Uint32Array(1) });

/** The one size and the lines of each paragraph of a video of `paragraphs`, from the engine. */
function slideLayout(paragraphs: string[]) {
  return getEngine(tested).engine.slideLayout(paragraphs.map(slide), plain.language, {
    role: "body",
    slant: "upright",
  });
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

/** The bounds and colour of each fill of `frame`, in its scene's pixels (854×480). Outlines of
 * the scene itself (id ≠ 0) are at a word of the scene's words; outlines between keys (id 0) are
 * in the frame's geometry. */
function fillBounds(frame: FrameCommands) {
  const { words, floats } = frame;
  const out: { rgb: [number, number, number]; lo: [number, number]; hi: [number, number] }[] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.CLEAR) i += OP_WORDS.CLEAR;
    else if (op === OP.FILL || op === OP.STROKE) {
      if (op === OP.FILL) {
        const id = words[i + 1] ?? 0;
        const at = words[i + 2] ?? 0;
        const points = outlinePoints(words, floats, (id === 0 ? frame.geometry : frame.scene) + at);
        const t = [0, 1, 2, 3, 4, 5].map((k) => floats[i + 3 + k] ?? 0);
        let lo: [number, number] = [Infinity, Infinity];
        let hi: [number, number] = [-Infinity, -Infinity];
        for (const [x, y] of points) {
          const px = (t[0] ?? 0) * x + (t[2] ?? 0) * y + (t[4] ?? 0);
          const py = (t[1] ?? 0) * x + (t[3] ?? 0) * y + (t[5] ?? 0);
          lo = [Math.min(lo[0], px), Math.min(lo[1], py)];
          hi = [Math.max(hi[0], px), Math.max(hi[1], py)];
        }
        out.push({
          rgb: [floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0],
          lo,
          hi,
        });
      }
      i += op === OP.FILL ? OP_WORDS.FILL : OP_WORDS.STROKE;
    } else i += OP_WORDS.PICTURE;
  }
  return out;
}

/** The fills of the text of each slide of a video with the one chapter `paragraphs`, with their bounds. */
async function slideFills(paragraphs: readonly string[]) {
  const [scene] = slideTextScenes(
    tested,
    plain,
    [paragraphs.map((text) => ({ text, sentences: [0] }))],
    1,
    stackHost(tested),
  );
  if (scene == null) throw new Error("the chapter has no scene of texts");
  const module = await getSamplerMemoized(tested);
  using sampler = module.load(scene);
  return paragraphs.map((_, index) => fillBounds(sampler.frame(index + 0.5, index + 0.5, "world")));
}

/** The white (ink) fills of `fills`. */
const inkOf = (fills: ReturnType<typeof fillBounds>) =>
  fills.filter((f) => f.rgb[0] === 1 && f.rgb[1] === 1 && f.rgb[2] === 1);

test("the text scene of a slide has the words and no shadow", async () => {
  await using _run = await videoRun(tested);
  const [fills = []] = await slideFills(["A gold dot appears at the centre."]);
  // The words in the ink of the theme (white by default), and no black shadow copy under them.
  expect(inkOf(fills).length).toBeGreaterThan(0);
  expect(fills.some((f) => f.rgb[0] === 0 && f.rgb[1] === 0 && f.rgb[2] === 0)).toBe(false);
});

/** The longest paragraph of "Bitcoin and Centralized Digital Money" (354 characters): longer
 * than the paragraphs of the videos of this repository today, so it
 * stands for the longest case here; the build measures each video's own paragraphs itself. */
const LONGEST =
  "It could also take tax out of every payment. Rick's example was a bill he already pays under today's system: Zoom, fifteen thousand six hundred and fifty-four pesos. On top came four thousand four hundred and fifteen pesos of tax on spending in dollars, and five thousand one hundred and fifty-one of income-tax withholding. About sixty-one percent more.";

test("the text of a slide is centred, fits the band's inner box, and keeps its margin at the ambient motion's most zoom", async () => {
  await using _run = await videoRun(tested);
  const short = "A gold dot appears at the centre.";
  // One size for the video, from its short and its longest paragraph together.
  for (const fills of await slideFills([short, LONGEST])) {
    const ink = inkOf(fills);
    expect(ink.length).toBeGreaterThan(0);
    // The band's inner box in the scene's pixels (854×480, 60.05 px a unit): 10.8 × 2.2 units,
    // centred on the frame (427, 240). The sampler moves that centre into the band.
    for (const f of ink) {
      expect(f.hi[0] - f.lo[0]).toBeLessThanOrEqual(10.8 * 60.05 + 1);
      expect(f.hi[1] - f.lo[1]).toBeLessThanOrEqual(2.2 * 60.05 + 1);
      expect((f.lo[0] + f.hi[0]) / 2).toBeGreaterThan(427 - 10.8 * 60.05);
      expect(f.lo[1]).toBeGreaterThanOrEqual(240 - 2.2 * 60.05);
      expect(f.hi[1]).toBeLessThanOrEqual(240 + 2.2 * 60.05);
    }
    // The whole block fits the box (the longest paragraph still fits the band), and at the
    // ambient motion's most zoom (the text grows by 6 %, `TEXT_DEPTH` × the ambient motion's 2 %) it
    // keeps at least 1 unit (60.05 px here) at each side of the 854 px frame.
    const width = Math.max(...ink.map((f) => f.hi[0])) - Math.min(...ink.map((f) => f.lo[0]));
    const height = Math.max(...ink.map((f) => f.hi[1])) - Math.min(...ink.map((f) => f.lo[1]));
    expect(width).toBeLessThanOrEqual(10.8 * 60.05 + 1);
    expect(height).toBeLessThanOrEqual(2.2 * 60.05 + 1);
    expect((854 - width * 1.06) / 2).toBeGreaterThanOrEqual(60.05 - 1);
  }
});

test("the move between slides (#1350): 90 % of the way at 0.6 s, a long soft tail, settled at 8 s", async () => {
  await using _run = await videoRun(tested);
  expect(SLIDE_MOVE_SECONDS).toBe(8);
  /** The share of the move that is done after `seconds`. */
  const moved = (seconds: number): number => slideMoveTime(0, 1, seconds);
  expect(moved(-1)).toBe(0);
  expect(moved(0)).toBe(0);
  expect(moved(0.6)).toBeCloseTo(0.9, 3);
  expect(moved(1)).toBeCloseTo(0.941, 3);
  expect(moved(2)).toBeCloseTo(0.974, 3);
  expect(moved(4)).toBeCloseTo(0.991, 3);
  expect(moved(8)).toBe(1);
  expect(moved(9)).toBe(1);
  // It only goes forward, and it has no corner: the speed falls smoothly.
  let last = 0;
  let lastSpeed = Infinity;
  for (let t = 0.01; t <= 8; t += 0.01) {
    const share = moved(t);
    const speed = (share - last) / 0.01;
    expect(share).toBeGreaterThanOrEqual(last);
    expect(speed).toBeLessThanOrEqual(lastSpeed);
    last = share;
    lastSpeed = speed;
  }
  // The time of a move, both ways.
  expect(slideMoveTime(100, 200, 0)).toBe(100);
  expect(slideMoveTime(100, 200, 0.6)).toBeCloseTo(190, 0);
  expect(slideMoveTime(100, 200, 8)).toBe(200);
  expect(slideMoveTime(200, 100, 0.6)).toBeCloseTo(110, 0);
});

test("all the paragraph slides of a video have the same text size", async () => {
  await using _run = await videoRun(tested);
  const short = "A gold dot appears at the centre.";
  // A long paragraph that begins with the short one's words, then filler in letters no taller
  // than its tallest, so the tallest glyph of each scene is the same glyph at the same size.
  const long = `${short} ${"was seen on the mat. ".repeat(16)}`.trim();
  // Alone, the short paragraph is set at the largest size; with the long one in its video,
  // both slides use the one size the long one fits at.
  expect(slideLayout([short]).size).toBe(28);
  expect(slideLayout([short, long]).size).toBeLessThan(28);
  const [one = 0, other = 0] = (await slideFills([short, long])).map((fills) =>
    Math.max(...inkOf(fills).map((f) => f.hi[1] - f.lo[1])),
  );
  expect(one).toBeGreaterThan(0);
  expect(Math.abs(one - other)).toBeLessThanOrEqual(1);
});
