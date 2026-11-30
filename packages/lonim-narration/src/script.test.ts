import { expect, test } from "vitest";

import type { Speech } from "./kokoro.ts";
import { chaptersOf, narrateCues, type ScriptCue } from "./script.ts";

const CUES: ScriptCue[] = [
  { text: "Title.", kind: "title", lead_in: 0.8, pause: 1.7 },
  { text: "One heading.", kind: "heading", lead_in: 1.4, pause: 1.1 },
  { text: "First words.", kind: "paragraph", lead_in: 0, pause: 0.25 },
  { text: "Second words.", kind: "paragraph", lead_in: 0, pause: 0.25 },
  { text: "Two heading.", kind: "heading", lead_in: 1.4, pause: 1.1 },
  { text: "Last words.", kind: "paragraph", lead_in: 0, pause: 0 },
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

test("each cue has its lead-in, speech, word times and pause; chapters start at headings", async () => {
  const spoken: number[] = [];
  const narrated = await narrateCues(speak, CUES, (index) => spoken.push(index));
  expect({
    spoken,
    sampleRate: narrated.sampleRate,
    samples: narrated.samples.length,
    cues: narrated.cues.map((cue) => ({
      kind: cue.kind,
      frames: [cue.start_frame, cue.speech_start_frame, cue.end_frame],
      words: cue.words.map((w) => `${w.text} ${String(w.start_frame)}-${String(w.end_frame)}`),
    })),
    chapters: chaptersOf(narrated),
  }).toMatchInlineSnapshot(`
    {
      "chapters": [
        {
          "end_frame": 26,
          "first_cue": 0,
          "start_frame": 0,
        },
        {
          "end_frame": 61,
          "first_cue": 1,
          "start_frame": 26,
        },
        {
          "end_frame": 90,
          "first_cue": 4,
          "start_frame": 61,
        },
      ],
      "cues": [
        {
          "frames": [
            0,
            8,
            9,
          ],
          "kind": "title",
          "words": [
            "Title. 8-9",
          ],
        },
        {
          "frames": [
            26,
            40,
            42,
          ],
          "kind": "heading",
          "words": [
            "One 40-41",
            "heading. 41-42",
          ],
        },
        {
          "frames": [
            53,
            53,
            55,
          ],
          "kind": "paragraph",
          "words": [
            "First 53-54",
            "words. 54-55",
          ],
        },
        {
          "frames": [
            57,
            57,
            59,
          ],
          "kind": "paragraph",
          "words": [
            "Second 57-58",
            "words. 58-59",
          ],
        },
        {
          "frames": [
            61,
            75,
            77,
          ],
          "kind": "heading",
          "words": [
            "Two 75-76",
            "heading. 76-77",
          ],
        },
        {
          "frames": [
            88,
            88,
            90,
          ],
          "kind": "paragraph",
          "words": [
            "Last 88-89",
            "words. 89-90",
          ],
        },
      ],
      "sampleRate": 10,
      "samples": 90,
      "spoken": [
        0,
        1,
        2,
        3,
        4,
        5,
      ],
    }
  `);
});

test("a chapter that does not end the script keeps the pause after its last cue", async () => {
  const narrated = await narrateCues(speak, CUES.slice(0, 2));
  expect(narrated.cues.map((cue) => [cue.start_frame, cue.end_frame])).toMatchInlineSnapshot(`
    [
      [
        0,
        9,
      ],
      [
        26,
        42,
      ],
    ]
  `);
  expect(narrated.samples.length).toMatchInlineSnapshot(`53`);
});

/** A narrator that returns no audio. */
const silent = (): Promise<Speech> => Promise.resolve({ samples: new Float32Array(0), sampleRate: 10, words: [] });

test("empty audio is an error", async () => {
  await expect(narrateCues(silent, CUES)).rejects.toThrowErrorMatchingInlineSnapshot(
    `[Error: the narrator returned empty or invalid audio for "Title."]`,
  );
});
