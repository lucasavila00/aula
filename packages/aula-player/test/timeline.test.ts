import { clockOf } from "aula-ui/clock";
import { describe, expect, test } from "vitest";

import { readyEnd, readyParts } from "../src/ready.ts";
import { barStep, chapterAt, makingAt, paragraphAt, startSecond } from "../src/timeline.ts";

describe("timeline", () => {
  test("clock", () => {
    expect(clockOf(0)).toBe("0:00");
    expect(clockOf(61.9)).toBe("1:01");
    expect(clockOf(-3)).toBe("0:00");
  });

  test("the chapter at a second", () => {
    const chapters = [0, 3, 5].map((start) => ({ title: "", start }));
    expect(chapterAt(chapters, 0)).toBe(0);
    expect(chapterAt(chapters, 4)).toBe(1);
    expect(chapterAt(chapters, 99)).toBe(2);
    expect(chapterAt([], 1)).toBe(0);
  });

  test("the sentence at a second, and the start of a sentence", () => {
    // The intro, then chapters with a heading and paragraphs.
    const chapters = [[0], [3, 4, 6], [9, 10]].map((starts) => ({
      start: { seconds: starts[0] ?? 0 },
      cues: starts.map((seconds) => ({ start: { seconds } })),
    }));
    const [first, second, last] = [
      { chapterNumber: 1, number: 1 },
      { chapterNumber: 1, number: 2 },
      { chapterNumber: 2, number: 1 },
    ];
    expect([0, 4, 5.9, 6, 9.5, 10, 99].map((t) => paragraphAt(chapters, t))).toEqual([
      first,
      first,
      first,
      second,
      second,
      last,
      last,
    ]);
    expect(paragraphAt(chapters.slice(0, 1), 1)).toBeNull();
    expect(startSecond(chapters, last)).toBe(10);
    // The start of the chapter, for its heading and for a paragraph that it does not have.
    for (const number of [0, 3]) expect(startSecond(chapters, { chapterNumber: 1, number })).toBe(3);
    expect(startSecond(chapters, { chapterNumber: 9, number: 1 }) == null).toBe(true);
  });

  test("the seek bar shows the played part in whole pixels", () => {
    expect(barStep(0.5, 600)).toBe(300);
    expect(barStep(1 / 7, 600)).toBe(86);
    expect(barStep(-1, 600)).toBe(0);
    expect(barStep(2, 600)).toBe(600);
  });
});

/** Four chapters of 4 s: a 16 s video. */
const STARTS = [0, 4, 8, 12];
const CHAPTERS = STARTS.map((start) => ({ title: "", start }));

/** The ready parts of the video when the scene of each chapter of `loaded` is loaded, and the pieces of the sound of 0.5 s
 * from each start to each end of `heard` are made. */
const partsOf = (loaded: readonly boolean[], heard: readonly [number, number][]) =>
  readyParts(
    STARTS.map((start) => ({ start: { seconds: start }, end: { seconds: start + 4 } })),
    loaded.map((is) => (is ? {} : null)),
    heard.flatMap(([from, to]) =>
      Array.from({ length: (to - from) * 2 }, (_, i) => ({
        part: { start: from + i / 2, end: from + (i + 1) / 2 },
      })),
    ),
  );

describe("the ready parts (#1025)", () => {
  test("a part is ready when its scene is loaded and its sound is made; loaded chapters next to each other make one part", () => {
    const all: [number, number][] = [[0, 16]];
    expect(partsOf([true, true, false, true], all)).toEqual([
      { start: 0, end: 8 },
      { start: 12, end: 16 },
    ]);
    expect(partsOf([true, true, true, true], [[1, 6]])).toEqual([{ start: 1, end: 6 }]);
    expect(partsOf([true, true, true, true], [])).toEqual([]);
  });

  test("the ready part from a position, and the part that loads for it: to the next ready part, in one chapter", () => {
    const parts = partsOf(
      [true, true, false, true],
      [
        [0, 6],
        [12, 16],
      ],
    );
    expect(parts).toEqual([
      { start: 0, end: 6 },
      { start: 12, end: 16 },
    ]);
    expect([1, 5.5, 6, 9, 13, 16].map((at) => readyEnd(parts, at))).toEqual([6, 6, 6, 9, 16, 16]);
    // From a ready position, and from the part with no sound after it.
    expect(makingAt(CHAPTERS, parts, 16, 1)).toEqual({ start: 6, end: 8 });
    expect(makingAt(CHAPTERS, parts, 16, 7)).toEqual({ start: 6, end: 8 });
    // From a chapter that is not loaded: that chapter.
    expect(makingAt(CHAPTERS, parts, 16, 9)).toEqual({ start: 8, end: 12 });
    // The rest of the video is ready: nothing.
    expect(makingAt(CHAPTERS, parts, 16, 13)).toBeNull();
    expect(makingAt(CHAPTERS, [], 16, 0)).toEqual({ start: 0, end: 4 });
  });
});
