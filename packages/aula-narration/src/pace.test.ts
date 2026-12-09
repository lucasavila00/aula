import { describe, expect, test } from "vitest";

import { cutSpans, placeSpans, placeWords, soundSpan, spansOfWords } from "./pace.ts";

/** Samples a second of these tests: one sample a millisecond. */
const RATE = 1000;

/** A word from `start` to `end` seconds. */
const word = (text: string, start: number, end: number) => ({ text, start, end });

/** The sound of each word: one phoneme from its start to its end. */
const soundsOf = (words: readonly { start: number; end: number }[]) =>
  words.map(({ start, end }) => ({ phoneme: "a", start, end }));

describe("pace", () => {
  test("each sentence is its sound and the tail; the spans go one after the other with the pause", () => {
    const words = [word("It", 0.1, 0.2), word("runs.", 0.25, 0.5), word("Then", 1.2, 1.3), word("stops.", 1.3, 1.6)];
    const spans = spansOfWords(words, [0, 2], soundsOf(words), RATE, 40, 2000);
    expect(spans).toEqual([
      { start: 100, end: 540 },
      { start: 1200, end: 1640 },
    ]);
    const { at, length } = placeSpans(spans, 1000);
    expect(at).toEqual([0, 1440]);
    expect(length).toBe(440 + 1000 + 440);
    expect(placeWords(words, [0, 2], spans, at, RATE)).toEqual([
      word("It", 0, 0.1),
      word("runs.", 0.15, 0.4),
      word("Then", 1.44, 1.54),
      word("stops.", 1.54, 1.84),
    ]);
  });

  test("a span ends where the next one starts when the gap is shorter than the tail", () => {
    const words = [word("Go.", 0.1, 0.3), word("Now.", 0.32, 0.6)];
    // 20 ms between the two sentences, and a tail of 40 ms: the first span stops at the second.
    const spans = spansOfWords(words, [0, 1], soundsOf(words), RATE, 40, 700);
    expect(spans).toEqual([
      { start: 100, end: 320 },
      { start: 320, end: 640 },
    ]);
    // The last span ends at the end of the raw audio.
    expect(spansOfWords(words, [0, 1], soundsOf(words), RATE, 400, 700)[1]).toEqual({ start: 320, end: 700 });
  });

  test("a span edge is the nearest phoneme edge, not the word time rounded to the millisecond", () => {
    const words = [word("Hi.", 0.1, 0.2)];
    const spans = spansOfWords(words, [0], [{ phoneme: "a", start: 0.1004, end: 0.1996 }], 10_000, 0, 5000);
    expect(spans).toEqual([{ start: 1004, end: 1996 }]);
  });

  test("a word with no sound at the start of a sentence moves to the start of its span", () => {
    const words = [word("Go.", 0.1, 0.3), word("—", 0.3, 0.3), word("now.", 0.9, 1.1)];
    const spans = spansOfWords(words, [0, 1], soundsOf(words), RATE, 0, 2000);
    expect(spans).toEqual([
      { start: 100, end: 300 },
      { start: 900, end: 1100 },
    ]);
    const { at } = placeSpans(spans, 500);
    expect(placeWords(words, [0, 1], spans, at, RATE).map((w) => w.start)).toEqual([0, 0.7, 0.7]);
  });

  test("a sentence with no sound, and sentence starts that do not fit the cue, are errors", () => {
    const words = [word("Go.", 0.1, 0.3), word("—", 0.3, 0.3)];
    expect(() => spansOfWords(words, [0, 1], soundsOf(words), RATE, 0, 1000)).toThrow('the sentence "—" has no sound');
    for (const sentences of [[1], [0, 0], [0, 2], []]) {
      expect(() => spansOfWords(words, sentences, soundsOf(words), RATE, 0, 1000)).toThrow(
        "do not fit a cue of 2 words",
      );
    }
  });

  test("the cut samples fade in and out over 5 ms, and the pause is silence", () => {
    const raw = new Float32Array(100).fill(1);
    const spans = [
      { start: 10, end: 30 },
      { start: 60, end: 80 },
    ];
    const { at, length } = placeSpans(spans, 10);
    // At 1000 samples a second, the fade is 5 samples.
    const out = cutSpans(raw, RATE, spans, at, length);
    /** Samples `from` to `to` of the cut, to 3 decimals (the samples are 32-bit floats). */
    const part = (from: number, to: number): number[] =>
      Array.from(out.subarray(from, to), (sample) => Math.round(sample * 1000) / 1000);
    expect(part(0, 6)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(part(15, 20)).toEqual([0.8, 0.6, 0.4, 0.2, 0]);
    expect(out.subarray(20, 30).every((sample) => sample === 0)).toBe(true);
    expect(part(30, 36)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  test("the sound of a piece is from its first to its last 10 ms frame above -40 dBFS", () => {
    const piece = new Float32Array(1000);
    // Frames of 10 samples: frame 20 is quiet (-46 dBFS), frames 30 to 59 are loud.
    piece.fill(0.005, 200, 210);
    piece.fill(0.5, 300, 600);
    expect(soundSpan(piece, RATE)).toEqual({ start: 300, end: 600 });
    expect(soundSpan(new Float32Array(1000).fill(0.005), RATE)).toBeNull();
  });
});
