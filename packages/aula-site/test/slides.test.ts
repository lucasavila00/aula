// The slides of a video (#1262): their ids and order, the wrapping of a paragraph's text,
// and its text scene (the words, with no shadow, centred and sized to the band's inner box;
// the sampler moves them into the band, #1311), at the one size of its video (#1349).

import { readFile } from "node:fs/promises";
import { m, videoRun } from "@beff/aula";
import { OP, sceneInfo, type FrameCommands } from "aula-engine";
import { compileSampler } from "aula-engine/capability";
import { expect, test } from "vitest";

import {
  SLIDE_MOVE_SECONDS,
  SLIDE_TEXT_MAX_FONT_SIZE,
  slideMoveFrame,
  slideMoveShare,
  slideOf,
  slideRefs,
  slideTextFontSize,
  slideTextScene,
  slideWrapChars,
  wrapSlideText,
} from "../src/slides.ts";
import { nodeEngine } from "@beff/aula/node";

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
 * the scene itself (id ≠ 0) come from `info`; outlines between keys (id 0) from the frame. */
function fillBounds(frame: FrameCommands, info: ReturnType<typeof sceneInfo>) {
  const { words, floats } = frame;
  const out: { rgb: [number, number, number]; lo: [number, number]; hi: [number, number] }[] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.CLEAR) i += 4;
    else if (op === OP.FILL || op === OP.STROKE) {
      if (op === OP.FILL) {
        const id = words[i + 1] ?? 0;
        const at = words[i + 2] ?? 0;
        const points =
          id === 0
            ? outlinePoints(words, floats, frame.geometry + at)
            : outlinePoints(info.words, info.floats, info.outlines[id - 1] ?? 0);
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
      i += op === OP.FILL ? 13 : 15;
    } else i += 9;
  }
  return out;
}

/** The white (ink) fills of the text scene of `text` at `layout`, with their bounds. */
async function inkBounds(text: string, layout: { fontSize: number; chars: number }) {
  const scene = slideTextScene(text, m.theme, layout.fontSize, layout.chars);
  const info = sceneInfo(scene);
  const module = await compileSampler((url) => readFile(url));
  using sampler = module.load(scene);
  return fillBounds(sampler.frame(0, 0), info).filter((f) => f.rgb[0] === 1 && f.rgb[1] === 1 && f.rgb[2] === 1);
}

test("the slides of a video: the title, each chapter card, then each paragraph", async () => {
  await using run = await videoRun(await nodeEngine());
  const slides = slideRefs([0, 2, 1]);
  expect(slides.map((slide) => slide.id)).toEqual(["c0", "c1", "c1p1", "c1p2", "c2", "c2p1"]);
  expect(slides[3]).toEqual({ id: "c1p2", chapter: 1, paragraph: 1 });
  expect(slideOf(slides, "c2p1")).toEqual({ id: "c2p1", chapter: 2, paragraph: 0 });
  expect(slideOf(slides, "c9")).toEqual(slides[0]);
  expect(slideOf(slides, "")).toEqual(slides[0]);
});

test("a paragraph's text wraps at spaces", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(wrapSlideText("A dot appears. It then moves right.", 20)).toBe("A dot appears. It\nthen moves right.");
  expect(wrapSlideText("One.", slideWrapChars(SLIDE_TEXT_MAX_FONT_SIZE))).toBe("One.");
});

test("the wrap follows the width and the size (#1349)", async () => {
  await using run = await videoRun(await nodeEngine());
  // 72 characters at fontSize 28 filled the old inner width of 12.8 (#1311); at the new width
  // of 10.8 and the largest size it is floor(72 × 10.8 / 12.8) = 60, and half the size fits
  // twice the count.
  expect(slideWrapChars(SLIDE_TEXT_MAX_FONT_SIZE)).toBe(60);
  expect(slideWrapChars(SLIDE_TEXT_MAX_FONT_SIZE / 2)).toBe(121);
});

test("the text scene of a slide has the words and no shadow (#1262, #1311)", async () => {
  await using run = await videoRun(await nodeEngine());
  const text = "A gold dot appears at the centre.";
  const layout = slideTextFontSize([text], m.theme);
  const ink = await inkBounds(text, layout);
  // The words in the ink of the theme (white by default), and no black shadow copy under them.
  expect(ink.length).toBeGreaterThan(0);
  const scene = slideTextScene(text, m.theme, layout.fontSize, layout.chars);
  const info = sceneInfo(scene);
  const module = await compileSampler((url) => readFile(url));
  using sampler = module.load(scene);
  const fills = fillBounds(sampler.frame(0, 0), info);
  expect(fills.some((f) => f.rgb[0] === 0 && f.rgb[1] === 0 && f.rgb[2] === 0)).toBe(false);
});

/** The longest paragraph of "Bitcoin and Centralized Digital Money" (354 characters): longer
 * than the paragraphs of the videos of this repository today, so it
 * stands for the longest case here (#1349); the build measures each video's own paragraphs itself. */
const LONGEST =
  "It could also take tax out of every payment. Rick's example was a bill he already pays under today's system: Zoom, fifteen thousand six hundred and fifty-four pesos. On top came four thousand four hundred and fifteen pesos of tax on spending in dollars, and five thousand one hundred and fifty-one of income-tax withholding. About sixty-one percent more.";

test("the text of a slide is centred, fits the band's inner box, and keeps its margin at a push-in's most (#1311, #1349)", async () => {
  await using run = await videoRun(await nodeEngine());
  const short = "A gold dot appears at the centre.";
  // One size for the video, from its short and its longest paragraph together (#1349).
  const layout = slideTextFontSize([short, LONGEST], m.theme);
  for (const text of [short, LONGEST]) {
    const ink = await inkBounds(text, layout);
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
    // The whole block fits the box (the longest paragraph still fits the band, #1349), and at
    // a push-in's most (the text grows by 12 %, `TEXT_DEPTH` × the camera's 4 %, #1312) it
    // keeps at least 1 unit (60.05 px here) at each side of the 854 px frame.
    const width = Math.max(...ink.map((f) => f.hi[0])) - Math.min(...ink.map((f) => f.lo[0]));
    const height = Math.max(...ink.map((f) => f.hi[1])) - Math.min(...ink.map((f) => f.lo[1]));
    expect(width).toBeLessThanOrEqual(10.8 * 60.05 + 1);
    expect(height).toBeLessThanOrEqual(2.2 * 60.05 + 1);
    expect((854 - width * 1.12) / 2).toBeGreaterThanOrEqual(60.05 - 1);
  }
});

test("the move between slides (#1350): 90 % of the way at 0.6 s, a long soft tail, settled at 8 s", async () => {
  await using run = await videoRun(await nodeEngine());
  expect(SLIDE_MOVE_SECONDS).toBe(8);
  expect(slideMoveShare(-1)).toBe(0);
  expect(slideMoveShare(0)).toBe(0);
  expect(slideMoveShare(0.6)).toBeCloseTo(0.9, 3);
  expect(slideMoveShare(1)).toBeCloseTo(0.941, 3);
  expect(slideMoveShare(2)).toBeCloseTo(0.974, 3);
  expect(slideMoveShare(4)).toBeCloseTo(0.991, 3);
  expect(slideMoveShare(8)).toBe(1);
  expect(slideMoveShare(9)).toBe(1);
  // It only goes forward, and it has no corner: the speed falls smoothly.
  let last = 0;
  let lastSpeed = Infinity;
  for (let t = 0.01; t <= 8; t += 0.01) {
    const share = slideMoveShare(t);
    const speed = (share - last) / 0.01;
    expect(share).toBeGreaterThanOrEqual(last);
    expect(speed).toBeLessThanOrEqual(lastSpeed);
    last = share;
    lastSpeed = speed;
  }
  // The frame of a move, both ways.
  expect(slideMoveFrame(100, 200, 0)).toBe(100);
  expect(slideMoveFrame(100, 200, 0.6)).toBe(190);
  expect(slideMoveFrame(100, 200, 8)).toBe(200);
  expect(slideMoveFrame(200, 100, 0.6)).toBe(110);
});

test("all the paragraph slides of a video have the same text size (#1349)", async () => {
  await using run = await videoRun(await nodeEngine());
  const short = "A gold dot appears at the centre.";
  // A long paragraph that begins with the short one's words, then filler in letters no taller
  // than its tallest, so the tallest glyph of each scene is the same glyph at the same size.
  const long = `${short} ${"was seen on the mat. ".repeat(16)}`.trim();
  // Alone, the short paragraph is set at the largest size; with the long one in its video,
  // both slides use the one size the long one fits at.
  expect(slideTextFontSize([short], m.theme).fontSize).toBe(SLIDE_TEXT_MAX_FONT_SIZE);
  const layout = slideTextFontSize([short, long], m.theme);
  expect(layout.fontSize).toBeLessThan(SLIDE_TEXT_MAX_FONT_SIZE);
  const tallest = (ink: Awaited<ReturnType<typeof inkBounds>>): number =>
    Math.max(...ink.map((f) => f.hi[1] - f.lo[1]));
  expect(
    Math.abs(tallest(await inkBounds(short, layout)) - tallest(await inkBounds(long, layout))),
  ).toBeLessThanOrEqual(1);
});
