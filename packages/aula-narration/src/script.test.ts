import { expect, test } from "vitest";

import type { Speech } from "./tokens.ts";
import { joinChapter, narrateScript, type ScriptCue, timeChapter, withWaits } from "./script.ts";
import { tokens } from "./align.ts";

const CUES: ScriptCue[] = [
  { text: "One heading.", spoken: "One heading.", kind: "heading", leadIn: 1.4, pause: 1.1, speed: 0.9 },
  { text: "First words.", spoken: "First words.", kind: "paragraph", leadIn: 0, pause: 0.25, speed: 1 },
  { text: "Second words.", spoken: "Second words.", kind: "paragraph", leadIn: 0, pause: 0, speed: 1 },
];

/** Speech of 0.1 s per word, at 10 samples a second, each word one sample long. */
const speak = (text: string, speed: number): Promise<Speech> => {
  const words = text.split(" ");
  return Promise.resolve({
    samples: new Float32Array(words.length).fill(speed),
    sampleRate: 10,
    words: words.map((word, i) => ({ text: word, char: text.indexOf(word), start: i / 10, end: (i + 1) / 10 })),
  });
};

/** The speech of each cue, at its speed. */
const speeches = (): Promise<Speech[]> => Promise.all(CUES.map((c) => speak(c.text, c.speed)));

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

test("the narrator speaks the spoken text, and the word times are on the written words", async () => {
  const cue: ScriptCue = {
    text: "The file is 4 GB, not 3.",
    spoken: "The file is 4 [GB](/ɡˈɪɡə bˌIts/), not 3.",
    kind: "paragraph",
    leadIn: 0,
    pause: 0,
    speed: 1,
  };
  const heard: string[] = [];
  /** Speech of 0.1 s per word of the spoken text, at 10 samples a second. */
  const narrator = (text: string): Promise<Speech> => {
    heard.push(text);
    const words = tokens(text);
    return Promise.resolve({
      samples: new Float32Array(words.length).fill(1),
      sampleRate: 10,
      words: words.map((w, i) => ({ ...w, start: i / 10, end: (i + 1) / 10 })),
    });
  };
  const [chapter] = await narrateScript(narrator, [[cue]], () => {});
  expect(heard).toEqual(["The file is 4 [GB](/ɡˈɪɡə bˌIts/), not 3."]);
  const words = chapter?.narration.cues[0]?.words.map((w) => [w.text, w.char, w.startFrame]);
  expect(words).toEqual([
    ["The", 0, 0],
    ["file", 4, 1],
    ["is", 9, 2],
    ["4", 12, 3],
    ["GB,", 14, 4],
    ["not", 18, 5],
    ["3.", 22, 6],
  ]);
  // The clock with no audio puts the words at the same places.
  const { samples, sampleRate, words: times } = await narrator(cue.spoken);
  expect(
    timeChapter([cue], [{ samples: samples.length, sampleRate, words: times }]).cues[0]?.words.map((w) => [
      w.text,
      w.char,
      w.startFrame,
    ]),
  ).toEqual(words);
});
