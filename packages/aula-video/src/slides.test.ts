// The slides of a video (#1262): their ids and order, the wrapping of a paragraph's text,
// and its text scene (the words and their shadow, shaped by the engine).

import { m } from "@beff/aula-core";
import { loadSampler, OP, sceneInfo } from "@beff/aula-core/sampler";
import { expect, test } from "vitest";

import { slideOf, slideRefs, slideTextScene, wrapSlideText } from "./slides.ts";

test("the slides of a video: the title, each chapter card, then each paragraph", () => {
  const slides = slideRefs([0, 2, 1]);
  expect(slides.map((slide) => slide.id)).toEqual(["c0", "c1", "c1p1", "c1p2", "c2", "c2p1"]);
  expect(slides[3]).toEqual({ id: "c1p2", chapter: 1, paragraph: 1 });
  expect(slideOf(slides, "c2p1")).toEqual({ id: "c2p1", chapter: 2, paragraph: 0 });
  expect(slideOf(slides, "c9")).toEqual(slides[0]);
  expect(slideOf(slides, "")).toEqual(slides[0]);
});

test("a paragraph's text wraps at spaces", () => {
  expect(wrapSlideText("A dot appears. It then moves right.", 20)).toBe("A dot appears. It\nthen moves right.");
  expect(wrapSlideText("One.")).toBe("One.");
});

test("the text scene of a slide has the words and their shadow (#1262)", async () => {
  const scene = slideTextScene("A gold dot appears at the centre.", m.theme);
  expect(sceneInfo(scene).frames).toBeGreaterThan(0);
  using sampler = (await loadSampler()).load(scene);
  const frame = sampler.frame(0, 0);
  const { words, floats } = frame;
  const colors: [number, number, number][] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.CLEAR) i += 4;
    else if (op === OP.FILL || op === OP.STROKE) {
      colors.push([floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0]);
      i += op === OP.FILL ? 13 : 15;
    } else i += 9;
  }
  // The words in the ink of the theme (white by default), over their black shadow.
  expect(colors).toContainEqual([1, 1, 1]);
  expect(colors).toContainEqual([0, 0, 0]);
});
