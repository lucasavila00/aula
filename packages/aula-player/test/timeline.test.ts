import { readyEnd, readyParts } from "aula-project";
import { describe, expect, test } from "vitest";

import { barStep, clock, chapterAt, makingAt, paragraphAt, paragraphStart } from "../src/timeline.ts";

describe("timeline", () => {
  test("clock", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(61.9)).toBe("1:01");
    expect(clock(-3)).toBe("0:00");
  });

  test("the chapter at a second", () => {
    const chapters = [0, 3, 5].map((start) => ({ title: "", start }));
    expect(chapterAt(chapters, 0)).toBe(0);
    expect(chapterAt(chapters, 4)).toBe(1);
    expect(chapterAt(chapters, 99)).toBe(2);
    expect(chapterAt([], 1)).toBe(0);
  });

  test("the sentence at a second, and the start of a sentence", () => {
    // The title card, then chapters with a heading and paragraphs.
    const chapters = [[0], [3, 4, 6], [9, 10]].map((starts) => ({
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
    expect(paragraphStart(chapters, last)).toBe(10);
    for (const none of [
      { chapterNumber: 1, number: 0 },
      { chapterNumber: 1, number: 3 },
      { chapterNumber: 9, number: 1 },
    ])
      expect(paragraphStart(chapters, none) == null).toBe(true);
  });

  test("the seek bar shows the played part in whole pixels", () => {
    expect(barStep(0.5, 600)).toBe(300);
    expect(barStep(1 / 7, 600)).toBe(86);
    expect(barStep(-1, 600)).toBe(0);
    expect(barStep(2, 600)).toBe(600);
  });
});

/** Four chapters of 4 s: a 16 s video. */
const CHAPTERS = [0, 4, 8, 12].map((start) => ({ title: "", start }));
/** A drawn chapter: its audio, and each cue as [start s, length s, spoken]. */
interface Drawn {
  sound: unknown;
  cues: [number, number, boolean][];
}
/** A drawn chapter with audio. */
const drawn = (...cues: [number, number, boolean][]): Drawn => ({ sound: true, cues });
/** A chapter of 4 s with two cues of 2 s. */
const halves = (first: boolean, second: boolean): Drawn => drawn([0, 2, first], [2, 2, second]);

/** A time of the video at 10 samples a second. */
const time = (seconds: number) => ({ sample: seconds * 10, seconds });

/** The ready parts of a video of `loaded.length` chapters of 4 s (`CHAPTERS`), each drawn as in
 * `loaded` (undefined: not drawn), on a video timeline at 10 samples a second. */
const partsOf = (loaded: readonly (Drawn | null | undefined)[], none: boolean) => {
  const video = {
    end: time(4 * loaded.length),
    chapters: loaded.map((chapter, i) => ({
      start: time(4 * i),
      cues: (chapter?.cues ?? []).map(([at, length]) => ({ start: time(4 * i + at), end: time(4 * i + at + length) })),
    })),
  };
  const ready = loaded.map((chapter) =>
    chapter ? { sound: chapter.sound, cues: chapter.cues.map(([, , spoken]) => ({ spoken })) } : undefined,
  );
  return readyParts(video, ready, none);
};

describe("the ready parts (#1025)", () => {
  test("a drawn chapter with audio is ready; a chapter with no drawing is not; ready chapters next to each other make one part", () => {
    const loaded = [halves(true, true), halves(true, true), undefined, halves(true, true)];
    expect(partsOf(loaded, false)).toEqual([
      { start: 0, end: 8 },
      { start: 12, end: 16 },
    ]);
  });

  test("a cue with no sound is not ready; the silence around the cues is", () => {
    const loaded = [drawn([0.5, 1, true], [2, 1, false]), halves(false, true)];
    expect(partsOf(loaded, false)).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 4 },
      { start: 6, end: 8 },
    ]);
  });

  test("a chapter with no audio (the stems of the music load) is not ready", () => {
    const loaded = [halves(true, true), { ...halves(true, true), sound: undefined }];
    expect(partsOf(loaded, false)).toEqual([{ start: 0, end: 4 }]);
  });

  test("a chapter that the build dropped is not ready any more", () => {
    const before = [halves(true, true), halves(true, true), halves(true, true), halves(true, true)];
    expect(partsOf(before, false)).toEqual([{ start: 0, end: 16 }]);
    const dropped = [undefined, halves(true, true), halves(true, true), halves(true, true)];
    expect(partsOf(dropped, false)).toEqual([{ start: 4, end: 16 }]);
  });

  test("after a pick of a voice that the build does not have yet, no part is ready", () => {
    expect(partsOf([halves(true, true)], true)).toEqual([]);
  });

  test("a cue with no sound and no length ends a part: a start before it waits for it", () => {
    const parts = partsOf([drawn([0, 2, true], [2, 0, false], [2, 2, true])], false);
    expect(readyEnd(parts, 1)).toBe(2);
    expect(readyEnd(parts, 2)).toBe(4);
  });

  test("the ready part from a position: before and after it, in a part and out of one", () => {
    // Chapter 0 is ready; chapter 1 has its second cue with no sound; chapter 2 has no drawing;
    // chapter 3 is ready (a seek back to it after the build made it).
    const loaded = [halves(true, true), halves(true, false), undefined, halves(true, true)];
    const parts = partsOf(loaded, false);
    expect(parts).toEqual([
      { start: 0, end: 6 },
      { start: 12, end: 16 },
    ]);
    expect(readyEnd(parts, 1)).toBe(6);
    expect(readyEnd(parts, 5.5)).toBe(6);
    // In the cue with no sound, and in the chapter with no drawing: nothing is ready.
    expect(readyEnd(parts, 6)).toBe(6);
    expect(readyEnd(parts, 9)).toBe(9);
    expect(readyEnd(parts, 13)).toBe(16);
    expect(readyEnd(parts, 16)).toBe(16);
  });

  test("the part that the build makes for a position: from the end of its ready part to the next ready part, in one chapter", () => {
    const loaded = [halves(true, true), halves(true, false), undefined, halves(true, true)];
    const parts = partsOf(loaded, false);
    // From a ready position: the cue with no sound after it.
    expect(makingAt(CHAPTERS, parts, 16, 1)).toEqual({ start: 6, end: 8 });
    // From a position in that cue: the whole cue.
    expect(makingAt(CHAPTERS, parts, 16, 7)).toEqual({ start: 6, end: 8 });
    // From a chapter with no drawing: that chapter.
    expect(makingAt(CHAPTERS, parts, 16, 9)).toEqual({ start: 8, end: 12 });
    // The rest of the video is ready: nothing.
    expect(makingAt(CHAPTERS, parts, 16, 13)).toBeNull();
    // No chapter is drawn: the first chapter.
    expect(makingAt(CHAPTERS, [], 16, 0)).toEqual({ start: 0, end: 4 });
  });
});
