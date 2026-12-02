import { expect, test } from "vitest";

import type { Speech } from "./kokoro.ts";
import { joinChapter, type ScriptCue, withWaits } from "./script.ts";

const CUES: ScriptCue[] = [
  { text: "One heading.", kind: "heading", leadIn: 1.4, pause: 1.1, speed: 0.9 },
  { text: "First words.", kind: "paragraph", leadIn: 0, pause: 0.25, speed: 1 },
  { text: "Second words.", kind: "paragraph", leadIn: 0, pause: 0, speed: 1 },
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

test("the first cues give the start of the narration of all cues", async () => {
  const spoken = await speeches();
  const all = joinChapter(CUES, spoken);
  for (const k of [1, 2]) {
    const part = joinChapter(CUES, spoken.slice(0, k));
    expect(part.narration.cues).toEqual(all.narration.cues.slice(0, k));
    expect(part.samples).toEqual(all.samples.slice(0, part.samples.length));
    // The part ends where the next cue starts: after the pause of its last cue.
    expect(part.samples.length).toBe(all.narration.cues[k]?.startFrame);
  }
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
