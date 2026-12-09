import { describe, expect, test } from "vitest";

import type { Speech } from "./tokens.ts";
import { cueSamples, joinChapter, narrateScript, placeCues, type ScriptCue, timeChapter, withWaits } from "./script.ts";

const CUES: ScriptCue[] = [
  {
    text: "One heading.",
    words: ["One", "heading."],
    plain: ["One", "heading."],
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "heading",
    pause: 1,
  },
  {
    text: "First words.",
    words: ["First", "words."],
    plain: ["First", "words."],
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0.5,
  },
  {
    text: "Second words.",
    words: ["Second", "words."],
    plain: ["Second", "words."],
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  },
];

/** Speech of 0.1 s per word, at 10 samples a second, each word one sample long, of value 0.5. At 10
 * samples a second the margins of a speech are 2 samples each, so the silence after a speech is its
 * pause less 4 samples. */
const speak = (words: readonly string[]): Promise<Speech> =>
  Promise.resolve({
    samples: new Float32Array(words.length).fill(0.5),
    sampleRate: 10,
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
    samples: 13,
    endFrame: 13,
    cues: [
      { frames: [0, 0, 2], words: ["One 0", "heading. 1"] },
      { frames: [8, 8, 10], words: ["First 8", "words. 9"] },
      { frames: [11, 11, 13], words: ["Second 11", "words. 12"] },
    ],
  });
  // Each speech is at its place: the heading at once, then silence.
  expect(narrated.samples[0]).toBe(0.5);
  expect(narrated.samples[2]).toBe(0);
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
    plain: ["🙂", "The", "file", "is", "4", "gigabytes,", "not", "3."],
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
    timeChapter([cue], [{ samples: samples.length, sampleRate, words: times }]).cues[0]?.words.map((w) => [
      w.text,
      w.startFrame,
    ]),
  ).toEqual(words);
  // The words that the narrator spoke go to the cue: the engine counts them.
  expect(timeChapter([cue], [{ samples: samples.length, sampleRate, words: times, spoken: 7 }]).cues[0]?.spoken).toBe(
    7,
  );
  // A clock with no word times (an estimate) gives none.
  expect(timeChapter([cue], [{ samples: 8, sampleRate, words: null }]).cues[0]?.words).toEqual([]);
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

/** Speeches of 3 samples, each sample with its own value: 1, 2, 3, then 4, 5, 6, and so on. At 10
 * samples a second the cues are at [0, 3), [9, 12) and [13, 16), and the chapter is 16
 * samples. */
const spoken = (): Speech[] =>
  CUES.map((cue, i) => ({
    samples: Float32Array.from([1, 2, 3], (v) => 3 * i + v),
    sampleRate: 10,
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
    ["a wait at the first sample of a speech: before the cue", [{ sample: 9, samples: 2 }]],
    ["a wait at the last sample of a speech: inside the cue", [{ sample: 2, samples: 2 }]],
    ["a wait at the end of a speech: after the cue", [{ sample: 3, samples: 2 }]],
    ["a wait after the last cue", [{ sample: 16, samples: 4 }]],
    [
      "waits in each place, not in order",
      [
        { sample: 16, samples: 1 },
        { sample: 1, samples: 2 },
        { sample: 8, samples: 3 },
        { sample: 0, samples: 3 },
        { sample: 13, samples: 1 },
        { sample: 9, samples: 2 },
      ],
    ],
  ])("%s", (_, waits) => {
    expect(placed(waits)).toEqual(joined(waits));
  });

  test("a wait inside a cue makes its sound longer, and a wait before it moves it", () => {
    const { narration } = joinChapter(CUES, spoken());
    const places = placeCues(narration, [
      { sample: 1, samples: 2 },
      { sample: 9, samples: 4 },
    ]);
    expect(places.map(({ at, length }) => [at, length])).toEqual([
      [0, 5],
      [15, 3],
      [19, 3],
    ]);
    expect(places[0]?.waits).toEqual([{ sample: 1, samples: 2 }]);
  });
});
