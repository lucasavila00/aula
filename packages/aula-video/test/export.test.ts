import { expect, test } from "vitest";

import type { Narration } from "@beff/aula-core/text";
import { delayNarration, subtitlesOf } from "@beff/aula-narration";

import { scriptSubtitles } from "../src/export.ts";

test("scriptSubtitles offsets chapters like clipPlan starts", () => {
  const first: Narration = {
    sampleRate: 10,
    endFrame: 20,
    cues: [
      {
        text: "One.",
        startFrame: 0,
        speechStartFrame: 0,
        endFrame: 10,
        sentences: [],
        words: [{ text: "One.", startFrame: 0 }],
      },
    ],
  };
  const second: Narration = {
    sampleRate: 10,
    endFrame: 15,
    cues: [
      {
        text: "Two.",
        startFrame: 0,
        speechStartFrame: 0,
        endFrame: 10,
        sentences: [],
        words: [{ text: "Two.", startFrame: 0 }],
      },
    ],
  };
  expect(scriptSubtitles([first, second])).toEqual([
    { start: 0, end: 1, text: "One.", words: [{ text: "One.", start: 0 }] },
    { start: 2, end: 3, text: "Two.", words: [{ text: "Two.", start: 2 }] },
  ]);
});

test("web delayNarration captions match export delayed narration times", () => {
  const undelayed: Narration = {
    sampleRate: 10,
    endFrame: 10,
    cues: [
      {
        text: "Wait then speak.",
        startFrame: 0,
        speechStartFrame: 0,
        endFrame: 10,
        sentences: [],
        words: [
          { text: "Wait", startFrame: 0 },
          { text: "then", startFrame: 3 },
          { text: "speak.", startFrame: 6 },
        ],
      },
    ],
  };
  const waits = [{ sample: 0, samples: 20 }];
  const delayed = delayNarration(undelayed, waits);
  // Export uses Chapter::narration() (delayed). Web builds captions with delayNarration.
  expect(subtitlesOf(delayed)).toEqual(scriptSubtitles([delayed]));
  expect(subtitlesOf(delayed)[0]?.start).toBe(2);
});
