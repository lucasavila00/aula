import { describe, expect, test } from "vitest";

import { pacedSpeech, sentenceRanges, soundSpan } from "./pace.ts";

/** Samples a second of these tests: one sample a millisecond. */
const RATE = 1000;

/** A word from `start` to `end` seconds. */
const word = (text: string, start: number, end: number) => ({ text, start, end });

/** `length` samples of silence, with `level` from `from` to `to`. */
const sound = (length: number, from: number, to: number, level = 1): Float32Array =>
  new Float32Array(length).fill(level, from, to);

describe("pace", () => {
  test("each sentence is cut to its sound, and the sentences go one after the other with the pause", () => {
    const paced = pacedSpeech(
      [sound(600, 100, 500), sound(800, 200, 600)],
      RATE,
      1,
      ["It runs.", "Then stops."],
      [
        [word("It", 0.1, 0.2), word("runs.", 0.25, 0.5)],
        [word("Then", 0.2, 0.3), word("stops.", 0.3, 0.6)],
      ],
    );
    expect(paced.starts).toEqual([0, 1400]);
    expect(paced.samples.length).toBe(400 + 1000 + 400);
    expect(paced.samples.subarray(400, 1400).every((sample) => sample === 0)).toBe(true);
    expect(paced.words).toEqual([
      word("It", 0, 0.1),
      word("runs.", 0.15, 0.4),
      word("Then", 1.4, 1.5),
      word("stops.", 1.5, 1.8),
    ]);
  });

  test("a word time outside the sound of its sentence moves to its edge", () => {
    const paced = pacedSpeech(
      [sound(600, 100, 500)],
      RATE,
      1,
      ["Go now."],
      [[word("Go", 0.05, 0.2), word("now.", 0.3, 0.55)]],
    );
    expect(paced.words).toEqual([word("Go", 0, 0.1), word("now.", 0.2, 0.4)]);
    // With no word times, the voice times the words another way.
    expect(pacedSpeech([sound(600, 100, 500)], RATE, 1, ["Go now."]).words).toBeNull();
  });

  test("the cut samples fade in and out over 5 ms, and the pause is silence", () => {
    const paced = pacedSpeech([sound(100, 10, 30), sound(100, 60, 80)], RATE, 0.01, ["a", "b"]);
    /** Samples `from` to `to` of the cut, to 3 decimals (the samples are 32-bit floats). */
    const part = (from: number, to: number): number[] =>
      Array.from(paced.samples.subarray(from, to), (sample) => Math.round(sample * 1000) / 1000);
    // At 1000 samples a second, the fade is 5 samples.
    expect(part(0, 6)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
    expect(part(15, 20)).toEqual([0.8, 0.6, 0.4, 0.2, 0]);
    expect(paced.samples.subarray(20, 30).every((sample) => sample === 0)).toBe(true);
    expect(part(30, 36)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  test("a sentence with no sound, and sentence starts that do not fit the cue, are errors", () => {
    expect(() => pacedSpeech([sound(100, 10, 30), new Float32Array(100)], RATE, 1, ["Go.", "Now."])).toThrow(
      'the voice gave no sound for the sentence "Now."',
    );
    for (const sentences of [[1], [0, 0], [0, 2], []]) {
      expect(() => sentenceRanges(sentences, 2)).toThrow("do not fit a cue of 2 words");
    }
    expect(sentenceRanges([0, 2], 3)).toEqual([
      [0, 2],
      [2, 3],
    ]);
  });

  test("the sound of a piece is from its first to its last 10 ms frame above -40 dBFS", () => {
    // Frames of 10 samples: frame 20 is quiet (-46 dBFS), frames 30 to 59 are loud.
    const piece = sound(1000, 300, 600, 0.5).fill(0.005, 200, 210);
    expect(soundSpan(piece, RATE)).toEqual({ start: 300, end: 600 });
    expect(soundSpan(new Float32Array(1000).fill(0.005), RATE)).toBeNull();
    // A last frame that is shorter than 10 ms counts too.
    expect(soundSpan(sound(1005, 1000, 1005, 0.5), RATE)).toEqual({ start: 1000, end: 1005 });
  });
});
