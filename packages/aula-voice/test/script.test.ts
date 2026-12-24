import { expect, test } from "vitest";

import type { Speech } from "../src/cue.ts";
import { narratedChapter, narrateScript, timeChapter } from "../src/script.ts";
import type { ScriptCue, Sentence } from "aula-engine";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const CUES: ScriptCue[] = [
  {
    text: "One heading.",
    words: ["One", "heading."],
    plain: ["One", "heading."],
    readers: Array.from({ length: 2 }, () => ({ phonemes: false, text: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "heading",
    pause: 1,
  },
  {
    text: "First words.",
    words: ["First", "words."],
    plain: ["First", "words."],
    readers: Array.from({ length: 2 }, () => ({ phonemes: false, text: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0.25,
  },
  {
    text: "Second words.",
    words: ["Second", "words."],
    plain: ["Second", "words."],
    readers: Array.from({ length: 2 }, () => ({ phonemes: false, text: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  },
];

/** The samples of a frame of the engine's voices: 24,000 samples a second. */
const FRAME = 2400;

/** Speech of 0.1 s per word, at 10 samples a second, each word one sample long, of value 0.5. Its
 * margins (0.2 s and 0.15 s, 2 samples each) are a part of the pause after it. */
const speech = (words: readonly string[]): Speech => ({
  samples: new Float32Array(words.length).fill(0.5),
  sampleRate: 10,
  seconds: words.length / 10,
  sentences: Uint32Array.of(0),
  words: Uint32Array.from({ length: words.length }, (_, i) => i),
});

test("each cue has its speech, word times and pause, from sample 0", async () => {
  await using _run = await videoRun(await pageEngine());
  const narrated = narratedChapter(
    tested,
    CUES,
    CUES.map((cue) => speech(cue.words)),
  );
  expect({
    sampleRate: narrated.narration.sampleRate,
    endFrame: narrated.narration.endFrame,
    cues: narrated.narration.cues.map((cue) => ({
      frames: [cue.startFrame, cue.speechStartFrame, cue.endFrame],
      words: cue.words.map((w) => `${w.text} ${String(w.startFrame)}`),
    })),
  }).toEqual({
    sampleRate: 10,
    endFrame: 12,
    cues: [
      { frames: [0, 0, 2], words: ["One 0", "heading. 1"] },
      { frames: [8, 8, 10], words: ["First 8", "words. 9"] },
      { frames: [10, 10, 12], words: ["Second 10", "words. 11"] },
    ],
  });
});

/** A speech with no audio. */
const silent: Speech = {
  samples: new Float32Array(0),
  sampleRate: 10,
  seconds: 0,
  sentences: Uint32Array.of(0),
  words: new Uint32Array(),
};

test("empty audio is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(() => narratedChapter(tested, CUES, [silent])).toThrowErrorMatchingInlineSnapshot(
    `[Error: the narrator returned empty or invalid audio for "One heading."]`,
  );
});

test("the narrator speaks the words of the cue, and the word times are on the written words", async () => {
  await using _run = await videoRun(await pageEngine());
  const cue: ScriptCue = {
    text: "🙂 The file is 4 GB, not 3.",
    words: ["🙂", "The", "file", "is", "4", "[GB](/ɡˈɪɡə bˌaɪts/),", "not", "3."],
    plain: ["🙂", "The", "file", "is", "4", "gigabytes,", "not", "3."],
    readers: [
      { phonemes: false, text: false },
      { phonemes: false, text: false },
      { phonemes: false, text: false },
      { phonemes: false, text: false },
      { phonemes: false, text: false },
      { phonemes: true, text: true },
      { phonemes: false, text: false },
      { phonemes: false, text: false },
    ],
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  };
  const heard: Sentence[] = [];
  /** Speech of one frame per word. */
  const speak = (sentence: Sentence) => {
    heard.push(sentence);
    return Promise.resolve({
      samples: new Float32Array(sentence.words.length * FRAME).fill(0.5),
      words: Uint32Array.from(sentence.words, (_, i) => i * FRAME),
    });
  };
  const [chapter] = await narrateScript(tested, speak, [[cue]], () => {});
  expect(heard).toEqual([{ words: cue.words, plain: cue.plain.join(" ") }]);
  const words = chapter?.narration.cues[0]?.words.map((w) => [w.text, w.startFrame / FRAME]);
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
  const { samples, sampleRate, words: times } = speech(cue.words);
  expect(
    timeChapter(
      tested,
      [cue],
      [{ samples: samples.length, sampleRate, words: times, sentences: undefined }],
    ).cues[0]?.words.map((w) => [w.text, w.startFrame]),
  ).toEqual(words);
  // The words that the narrator spoke go to the cue: the engine counts them.
  expect(
    timeChapter(tested, [cue], [{ samples: samples.length, sampleRate, words: times, spoken: 7, sentences: undefined }])
      .cues[0]?.spoken,
  ).toBe(7);
  // A clock with no word times (an estimate) gives none.
  expect(
    timeChapter(tested, [cue], [{ samples: 8, sampleRate, words: undefined, sentences: undefined }]).cues[0]?.words,
  ).toEqual([]);
});

test("a narrator that gives another number of word starts is an error", async () => {
  await using _run = await videoRun(await pageEngine());
  // The narrator leaves out the first word of each cue.
  expect(() =>
    narratedChapter(
      tested,
      CUES,
      CUES.map((cue) => speech(cue.words.slice(1))),
    ),
  ).toThrow('the narrator gave 1 word starts for the 2 words of "One heading."');
});

test("the start of each sentence of a speech reaches its cue, and the clock gives the same", async () => {
  await using _run = await videoRun(await pageEngine());
  const cue: ScriptCue = {
    text: "It runs. Then stops.",
    words: ["It", "runs.", "Then", "stops."],
    plain: ["It", "runs.", "Then", "stops."],
    readers: Array.from({ length: 4 }, () => ({ phonemes: false, text: false })),
    sentences: Uint32Array.of(0, 2),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  };
  const spoken = { ...speech(cue.words), sentences: Uint32Array.of(0, 2) };
  const { narration } = narratedChapter(tested, [cue], [spoken]);
  expect(narration.cues[0]?.sentences).toEqual([
    { word: 0, startFrame: 0 },
    { word: 2, startFrame: 2 },
  ]);
  const timing = { samples: spoken.samples.length, sampleRate: 10, words: spoken.words, sentences: spoken.sentences };
  expect(timeChapter(tested, [cue], [timing]).cues[0]?.sentences).toEqual(narration.cues[0]?.sentences);
  // Another number of sentence starts is an error.
  expect(() => narratedChapter(tested, [cue], [{ ...spoken, sentences: Uint32Array.of(0) }])).toThrow(
    'the narrator gave 1 sentence starts for the 2 sentences of "It runs. Then stops."',
  );
});
