import { describe, expect, test } from "vitest";

import type { Speech } from "./tokens.ts";
import {
  cueSamples,
  joinChapter,
  narrateScript,
  placeCues,
  type ScriptCue,
  timeChapter,
  withWaits,
} from "./script.ts";

const CUES: ScriptCue[] = [
  { text: "One heading.", words: ["One", "heading."], kind: "heading", leadIn: 1.4, pause: 1.1, speed: 0.9 },
  { text: "First words.", words: ["First", "words."], kind: "paragraph", leadIn: 0, pause: 0.25, speed: 1 },
  { text: "Second words.", words: ["Second", "words."], kind: "paragraph", leadIn: 0, pause: 0, speed: 1 },
];

/** Speech of 0.1 s per word, at 10 samples a second, each word one sample long. */
const speak = (words: readonly string[], speed: number): Promise<Speech> =>
  Promise.resolve({
    samples: new Float32Array(words.length).fill(speed),
    sampleRate: 10,
    words: words.map((text, i) => ({ text, start: i / 10, end: (i + 1) / 10 })),
  });

/** The speech of each cue, at its speed. */
const speeches = (): Promise<Speech[]> => Promise.all(CUES.map((c) => speak(c.words, c.speed)));

test("each cue has its lead-in, speech, word times and pause, from sample 0", async () => {
  const narrated = joinChapter(CUES, await speeches());
  expect({
    sampleRate: narrated.narration.sampleRate,
    samples: narrated.samples.length,
    endFrame: narrated.narration.endFrame,
    cues: narrated.narration.cues.map((cue) => ({
      frames: [cue.startFrame, cue.speechStartFrame, cue.endFrame],
      words: cue.words.map((w) => `${w.text} ${String(w.startFrame)}`),
    })),
  }).toEqual({
    sampleRate: 10,
    samples: 33,
    endFrame: 33,
    cues: [
      { frames: [0, 14, 16], words: ["One 14", "heading. 15"] },
      { frames: [27, 27, 29], words: ["First 27", "words. 28"] },
      { frames: [31, 31, 33], words: ["Second 31", "words. 32"] },
    ],
  });
  // Each speech is at its place: the heading speaks at speed 0.9.
  expect(narrated.samples[14]).toBeCloseTo(0.9);
  expect(narrated.samples[13]).toBe(0);
});

/** A speech with no audio. */
const silent: Speech = { samples: new Float32Array(0), sampleRate: 10, words: [] };

test("empty audio is an error", () => {
  expect(() => joinChapter(CUES, [silent])).toThrowErrorMatchingInlineSnapshot(
    `[Error: the narrator returned empty or invalid audio for "One heading."]`,
  );
});

test("the waits of a drawing are silence before their samples", () => {
  const samples = Float32Array.from([1, 2, 3, 4, 5]);
  expect([...withWaits(samples, [])]).toEqual([1, 2, 3, 4, 5]);
  const waits = [
    { sample: 5, samples: 1 },
    { sample: 2, samples: 2 },
  ];
  expect([...withWaits(samples, waits)]).toEqual([1, 2, 0, 0, 3, 4, 5, 0]);
});

test("the narrator speaks the words of the cue, and the word times are on the written words", async () => {
  const cue: ScriptCue = {
    text: "🙂 The file is 4 GB, not 3.",
    words: ["🙂", "The", "file", "is", "4", "[GB](/ɡˈɪɡə bˌIts/),", "not", "3."],
    kind: "paragraph",
    leadIn: 0,
    pause: 0,
    speed: 1,
  };
  const heard: (readonly string[])[] = [];
  /** Speech of 0.1 s per word, at 10 samples a second. */
  const narrator = (words: readonly string[]): Promise<Speech> => {
    heard.push(words);
    return speak(words, 1);
  };
  const [chapter] = await narrateScript(narrator, [[cue]], () => {});
  expect(heard).toEqual([cue.words]);
  const words = chapter?.narration.cues[0]?.words.map((w) => [w.text, w.startFrame]);
  expect(words).toEqual([
    ["🙂", 0],
    ["The", 1],
    ["file", 2],
    ["is", 3],
    ["4", 4],
    ["GB,", 5],
    ["not", 6],
    ["3.", 7],
  ]);
  // The clock with no audio puts the words at the same places.
  const { samples, sampleRate, words: times } = await narrator(cue.words);
  expect(
    timeChapter([cue], [{ samples: samples.length, sampleRate, words: times }]).cues[0]?.words.map((w) => [
      w.text,
      w.startFrame,
    ]),
  ).toEqual(words);
  // A clock with no word times (an estimate) gives none.
  expect(timeChapter([cue], [{ samples: 8, sampleRate, words: null }]).cues[0]?.words).toEqual([]);
});

test("a narrator that gives another number of word starts is an error", async () => {
  // The narrator leaves out the first word of each cue.
  await expect(
    narrateScript(
      (words, speed) => speak(words.slice(1), speed),
      [CUES],
      () => {},
    ),
  ).rejects.toMatchObject({
    payload: { message: 'the narrator gave 1 word starts for the 2 words of "One heading."' },
  });
});

describe("each cue sound at its place gives the samples of the joined chapter with its waits", () => {
  /** Speeches of 3 samples, each sample with its own value: 1, 2, 3, then 4, 5, 6, and so on. At
   * 10 samples a second the cues are at [14, 17), [28, 31) and [33, 36), and the chapter is 36
   * samples. */
  const spoken = (): Speech[] =>
    CUES.map((cue, i) => ({
      samples: Float32Array.from([1, 2, 3], (v) => 3 * i + v),
      sampleRate: 10,
      words: cue.words.map((text, w) => ({ text, start: w / 10, end: (w + 1) / 10 })),
    }));

  /** Each cue sound at its `at`, in silence of the length of the chapter. */
  const placed = (waits: { sample: number; samples: number }[]): number[] => {
    const speeches = spoken();
    const { narration } = joinChapter(CUES, speeches);
    const places = placeCues(narration, waits);
    const out = new Float32Array(narration.endFrame + waits.reduce((sum, w) => sum + w.samples, 0));
    places.forEach((place, i) => {
      const speech = speeches[i];
      if (!speech) throw new Error("no speech");
      const sound = cueSamples(speech, place);
      expect(sound.length).toBe(place.length);
      out.set(sound, place.at);
    });
    return [...out];
  };
  const joined = (waits: { sample: number; samples: number }[]): number[] =>
    [...withWaits(joinChapter(CUES, spoken()).samples, waits)];

  test.each([
    ["no wait", []],
    ["a wait before a cue, in the silence between two cues", [{ sample: 20, samples: 3 }]],
    ["a wait inside a cue", [{ sample: 15, samples: 2 }]],
    ["a wait at the first sample of a speech: before the cue", [{ sample: 28, samples: 2 }]],
    ["a wait at the last sample of a speech: inside the cue", [{ sample: 16, samples: 2 }]],
    ["a wait at the end of a speech: after the cue", [{ sample: 17, samples: 2 }]],
    ["a wait after the last cue", [{ sample: 36, samples: 4 }]],
    [
      "waits in each place, not in order",
      [
        { sample: 36, samples: 1 },
        { sample: 15, samples: 2 },
        { sample: 0, samples: 3 },
        { sample: 33, samples: 1 },
        { sample: 28, samples: 2 },
      ],
    ],
  ])("%s", (_, waits) => {
    expect(placed(waits)).toEqual(joined(waits));
  });

  test("a wait inside a cue makes its sound longer, and a wait before it moves it", () => {
    const { narration } = joinChapter(CUES, spoken());
    const places = placeCues(narration, [
      { sample: 15, samples: 2 },
      { sample: 28, samples: 4 },
    ]);
    expect(places.map(({ at, length }) => [at, length])).toEqual([
      [14, 5],
      [34, 3],
      [39, 3],
    ]);
    expect(places[0]?.waits).toEqual([{ sample: 1, samples: 2 }]);
  });
});
