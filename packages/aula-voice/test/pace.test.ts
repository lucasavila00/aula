import { describe, expect, test } from "vitest";

import { pacedSpeech, sentenceRanges, soundSpan } from "../src/pace.ts";

/** Samples a second of these tests: one sample a millisecond. */
const RATE = 1000;

/** A word from `start` to `end` seconds. */
const word = (text: string, start: number, end: number) => ({ text, start, end });

/** `length` samples of silence, with `level` from `from` to `to`. */
const sound = (length: number, from: number, to: number, level: number): Float32Array =>
  new Float32Array(length).fill(level, from, to);

describe("pace", () => {
  test("each sentence keeps its margins, and the sentences go one after the other with the pause", () => {
    const paced = pacedSpeech(
      [sound(600, 100, 500, 1), sound(800, 200, 600, 1)],
      RATE,
      1,
      ["It runs.", "Then stops."],
      [
        [word("It", 0.1, 0.2), word("runs.", 0.25, 0.5)],
        [word("Then", 0.2, 0.3), word("stops.", 0.3, 0.6)],
      ],
    );
    // 150 samples before each first sound and 200 after each last sound, and 1000 from the last
    // sound of the first sentence to the first sound of the second.
    expect(paced.starts).toEqual([150, 1550]);
    // The samples of each sentence start with its margin.
    expect(paced.begins).toEqual([0, 1400]);
    expect(paced.samples.length).toBe(150 + 400 + 1000 + 400 + 200);
    expect(paced.samples.subarray(550, 1550).every((sample) => sample === 0)).toBe(true);
    expect(paced.words).toEqual([
      word("It", 0.15, 0.25),
      word("runs.", 0.3, 0.55),
      word("Then", 1.55, 1.65),
      word("stops.", 1.65, 1.95),
    ]);
  });

  test("a word time outside the sound of its sentence moves to its edge", () => {
    const paced = pacedSpeech(
      [sound(600, 100, 500, 1)],
      RATE,
      1,
      ["Go now."],
      [[word("Go", 0.05, 0.2), word("now.", 0.3, 0.55)]],
    );
    expect(paced.words).toEqual([word("Go", 0.15, 0.25), word("now.", 0.35, 0.55)]);
    // With no word times, the voice times the words another way.
    expect(pacedSpeech([sound(600, 100, 500, 1)], RATE, 1, ["Go now."]).words).toBeUndefined();
  });

  test("the quiet sound around the span is kept, and only the outer 10 ms of each margin fade", () => {
    // A quiet ramp (below -40 dBFS) up to a loud part, and a quiet decay after it.
    const raw = new Float32Array(1000);
    for (let i = 200; i < 400; i++) raw[i] = ((i - 200) / 200) * 0.009;
    raw.fill(0.5, 400, 600);
    for (let i = 600; i < 900; i++) raw[i] = ((900 - i) / 300) * 0.009;
    expect(soundSpan(raw, RATE)).toEqual({ start: 400, end: 600 });
    const paced = pacedSpeech([raw], RATE, 1, ["He has a plan."]);
    // The first sound is at 150 ms, and the last sound is 200 ms before the end.
    expect(paced.starts).toEqual([150]);
    expect(paced.samples.length).toBe(150 + 200 + 200);
    // The samples are raw samples 250 to 800: the outer 10 of each side fade, the rest are equal.
    const kept = raw.subarray(250, 800);
    const faded = Array.from(kept, (sample, i) => Math.fround(sample * Math.min(1, i / 10, (549 - i) / 10)));
    expect(Array.from(paced.samples)).toEqual(faded);
    expect(paced.samples.subarray(10, 540)).toEqual(kept.subarray(10, 540));
    expect(paced.samples[9]).toBeLessThan(kept[9] ?? 0);
    expect(paced.samples[540]).toBeLessThan(kept[540] ?? 0);
  });

  test("silence fills a margin where the audio is shorter, and a short pause is the two margins", () => {
    // Sound from sample 50 to 100 of 120: 50 samples of audio before it and 20 after it.
    const paced = pacedSpeech([sound(120, 50, 100, 1), sound(120, 50, 100, 1)], RATE, 0.1, ["a", "b"]);
    const one = 150 + 50 + 200;
    expect(paced.starts).toEqual([150, one + 150]);
    expect(paced.samples.length).toBe(2 * one);
    for (const at of [0, one]) {
      expect(paced.samples.subarray(at, at + 150).every((sample) => sample === 0)).toBe(true);
      expect(paced.samples.subarray(at + 150, at + 200).every((sample) => sample === 1)).toBe(true);
      expect(paced.samples.subarray(at + 200, at + one).every((sample) => sample === 0)).toBe(true);
    }
  });

  test("a sentence with no sound, and sentence starts that do not fit the cue, are errors", () => {
    expect(() => pacedSpeech([sound(100, 10, 30, 1), new Float32Array(100)], RATE, 1, ["Go.", "Now."])).toThrow(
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
