import { describe, expect, test } from "vitest";

import type { Speech } from "../src/tokens.ts";
import { cueSamples, joinChapter, narrateScript, placeCues, timeChapter, withWaits } from "../src/script.ts";
import type { ScriptCue } from "@beff/aula-core/text";

const CUES: ScriptCue[] = [
  {
    text: "One heading.",
    words: ["One", "heading."],
    plain: ["One", "heading."],
    readers: Array.from({ length: 2 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "heading",
    pause: 1,
  },
  {
    text: "First words.",
    words: ["First", "words."],
    plain: ["First", "words."],
    readers: Array.from({ length: 2 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0.25,
  },
  {
    text: "Second words.",
    words: ["Second", "words."],
    plain: ["Second", "words."],
    readers: Array.from({ length: 2 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  },
];

/** Speech of 0.1 s per word, at 10 samples a second, each word one sample long, of value 0.5. It
 * has no sentence starts, so no margins: the whole pause is after it. */
const speak = (words: readonly string[]): Promise<Speech> =>
  Promise.resolve({
    samples: new Float32Array(words.length).fill(0.5),
    sampleRate: 10,
    sentences: null,
    words: words.map((text, i) => ({ text, start: i / 10, end: (i + 1) / 10 })),
  });

/** The speech of each cue. */
const speeches = (): Promise<Speech[]> => Promise.all(CUES.map((c) => speak(c.words)));

test("each cue has its speech, word times and pause, from sample 0", async () => {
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
    samples: 18,
    endFrame: 18,
    cues: [
      { frames: [0, 0, 2], words: ["One 0", "heading. 1"] },
      { frames: [12, 12, 14], words: ["First 12", "words. 13"] },
      { frames: [16, 16, 18], words: ["Second 16", "words. 17"] },
    ],
  });
  // Each speech is at its place: the heading at once, then silence.
  expect(narrated.samples[0]).toBe(0.5);
  expect(narrated.samples[2]).toBe(0);
});

/** A speech with no audio. */
const silent: Speech = { samples: new Float32Array(0), sampleRate: 10, sentences: null, words: [] };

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
    plain: ["🙂", "The", "file", "is", "4", "gigabytes,", "not", "3."],
    readers: [
      { aula: false, phonon: false },
      { aula: false, phonon: false },
      { aula: false, phonon: false },
      { aula: false, phonon: false },
      { aula: false, phonon: false },
      { aula: true, phonon: true },
      { aula: false, phonon: false },
      { aula: false, phonon: false },
    ],
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  };
  const heard: (readonly string[])[] = [];
  /** Speech of 0.1 s per word, at 10 samples a second. */
  const narrator = (words: readonly string[]): Promise<Speech> => {
    heard.push(words);
    return speak(words);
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
    timeChapter([cue], [{ samples: samples.length, sampleRate, words: times, sentences: null }]).cues[0]?.words.map(
      (w) => [w.text, w.startFrame],
    ),
  ).toEqual(words);
  // The words that the narrator spoke go to the cue: the engine counts them.
  expect(
    timeChapter([cue], [{ samples: samples.length, sampleRate, words: times, spoken: 7, sentences: null }]).cues[0]
      ?.spoken,
  ).toBe(7);
  // A clock with no word times (an estimate) gives none.
  expect(timeChapter([cue], [{ samples: 8, sampleRate, words: null, sentences: null }]).cues[0]?.words).toEqual([]);
});

test("a narrator that gives another number of word starts is an error", async () => {
  // The narrator leaves out the first word of each cue.
  await expect(
    narrateScript(
      (words) => speak(words.slice(1)),
      [CUES],
      () => {},
    ),
  ).rejects.toMatchObject({
    payload: { message: 'the narrator gave 1 word starts for the 2 words of "One heading."' },
  });
});

test("the start of each sentence of a speech reaches its cue, and the clock gives the same", async () => {
  const cue: ScriptCue = {
    text: "It runs. Then stops.",
    words: ["It", "runs.", "Then", "stops."],
    plain: ["It", "runs.", "Then", "stops."],
    readers: Array.from({ length: 4 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0, 2),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  };
  const speech = { ...(await speak(cue.words)), sentences: [0, 0.2] };
  const { narration } = joinChapter([cue], [speech]);
  expect(narration.cues[0]?.sentences).toEqual([
    { word: 0, startFrame: 0 },
    { word: 2, startFrame: 2 },
  ]);
  const timing = { samples: speech.samples.length, sampleRate: 10, words: speech.words, sentences: speech.sentences };
  expect(timeChapter([cue], [timing]).cues[0]?.sentences).toEqual(narration.cues[0]?.sentences);
  // Another number of sentence starts is an error.
  expect(() => joinChapter([cue], [{ ...speech, sentences: [0] }])).toThrow(
    expect.objectContaining({
      payload: expect.objectContaining({
        message: 'the narrator gave 1 sentence starts for the 2 sentences of "It runs. Then stops."',
      }),
    }),
  );
});

/** Speeches of 3 samples, each sample with its own value: 1, 2, 3, then 4, 5, 6, and so on. At 10
 * samples a second the cues are at [0, 3), [13, 16) and [18, 21), and the chapter is 21
 * samples. */
const spoken = (): Speech[] =>
  CUES.map((cue, i) => ({
    samples: Float32Array.from([1, 2, 3], (v) => 3 * i + v),
    sampleRate: 10,
    sentences: null,
    words: cue.words.map((text, w) => ({ text, start: w / 10, end: (w + 1) / 10 })),
  }));

/** Each cue sound at its `at`, in silence of the length of the chapter. */
const placed = (waits: { sample: number; samples: number }[]): number[] => {
  const own = spoken();
  const { narration } = joinChapter(CUES, own);
  const places = placeCues(narration, waits);
  const out = new Float32Array(narration.endFrame + waits.reduce((sum, w) => sum + w.samples, 0));
  places.forEach((place, i) => {
    const speech = own[i];
    if (!speech) throw new Error("no speech");
    const sound = cueSamples(speech, place);
    expect(sound.length).toBe(place.length);
    out.set(sound, place.at);
  });
  return [...out];
};
const joined = (waits: { sample: number; samples: number }[]): number[] => [
  ...withWaits(joinChapter(CUES, spoken()).samples, waits),
];

describe("each cue sound at its place gives the samples of the joined chapter with its waits", () => {
  test.each([
    ["no wait", []],
    ["a wait before a cue, in the silence between two cues", [{ sample: 8, samples: 3 }]],
    ["a wait inside a cue", [{ sample: 1, samples: 2 }]],
    ["a wait at the first sample of a speech: before the cue", [{ sample: 13, samples: 2 }]],
    ["a wait at the last sample of a speech: inside the cue", [{ sample: 2, samples: 2 }]],
    ["a wait at the end of a speech: after the cue", [{ sample: 3, samples: 2 }]],
    ["a wait after the last cue", [{ sample: 21, samples: 4 }]],
    [
      "waits in each place, not in order",
      [
        { sample: 21, samples: 1 },
        { sample: 1, samples: 2 },
        { sample: 8, samples: 3 },
        { sample: 0, samples: 3 },
        { sample: 18, samples: 1 },
        { sample: 13, samples: 2 },
      ],
    ],
  ])("%s", (_, waits) => {
    expect(placed(waits)).toEqual(joined(waits));
  });

  test("a wait inside a cue makes its sound longer, and a wait before it moves it", () => {
    const { narration } = joinChapter(CUES, spoken());
    const places = placeCues(narration, [
      { sample: 1, samples: 2 },
      { sample: 13, samples: 4 },
    ]);
    expect(places.map(({ at, length }) => [at, length])).toEqual([
      [0, 5],
      [19, 3],
      [24, 3],
    ]);
    expect(places[0]?.waits).toEqual([{ sample: 1, samples: 2 }]);
  });
});
