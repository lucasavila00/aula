import { expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, readChapter, say, show } from "@beff/aula";
import * as engine from "@beff/aula/text";
import { estimateNarration, type Theme } from "@beff/aula/text";
import { Capabilities } from "@beff/diy";

import type { EngineCapability } from "./capabilities.ts";
import { cueWindow, LOTTIE_FPS, parseNarration } from "./narration.ts";
import { stillTimes, videoSeconds } from "./stills.ts";

const capabilities = Capabilities.create<EngineCapability>({ engine });

const theme: Theme = {
  background: "#000000",
  heading: "#FFFFFF",
  accent: "#FFFF00",
  docked: "#888888",
  headingSize: 52,
  kickerSize: 20,
  dockedSize: 24,
  numberSize: 16,
};

// The still of a move is its end state: the last frame before the next move of the chapter
// starts (also in the next paragraph), or the end of the chapter. The tiles take 8 seconds, and
// their still is after them, not 1.5 seconds in.
test("the still of a move is just before the next move", () => {
  const chapter = defineChapter({
    heading: "Tiles",
    metaphor: "the floor",
    rows: () => [
      paragraph(),
      say`The tiles arrive one by one, while we count them from the left wall to the right wall of the room.`,
      show`the tiles arrive one by one`((s) => {
        const tiles = Array.from({ length: 8 }, (_, i) => m.Square({ sideLength: 0.5 }).shift([i - 4, 0]));
        s.play(m.LaggedStart(...tiles.map((t) => m.FadeIn(t)), { lagRatio: 1 }), { runTime: 8 });
      }),
      say`Then the floor is done.`,
      show`the floor flashes`,
      paragraph(),
      say`It holds.`,
      show`the floor dims`,
    ],
  });
  const { value: text } = readChapter(defineProject({ title: "Floors", theme, chapters: [chapter] }), 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const narration = parseNarration(estimateNarration("Floors", [text]));
  const stills = stillTimes(capabilities, narration, [text]);
  expect(stills.map((s) => `${s.name} frame ${String(s.frame)}: ${s.note}`)).toMatchInlineSnapshot(`
    [
      "title frame 16: title card",
      "L0031 frame 125: the tiles arrive one by one",
      "L0036 frame 151: the floor flashes",
      "L0039 frame 159: the floor dims",
    ]
  `);
});

// The engine starts a move at the Lottie frame nearest to its word. Here the word of the second
// move is at 3.026 s: chapter frame 30.39 (the chapter starts at 1 s), which rounds down to 30.
// The still of the first move is frame 29, and the 5 fps preview video shows frame 27 for it,
// not frame 30, where the second move starts.
test("the still of a move is on the frame grid, before a next move that rounds down", () => {
  const chapter = defineChapter({
    heading: "Grid",
    metaphor: "the floor",
    rows: () => [paragraph(), say`First.`, show`a square`, say`Then.`, show`a circle`],
  });
  const { value: text } = readChapter(defineProject({ title: "Grid", theme, chapters: [chapter] }), 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const narration = parseNarration(
    JSON.stringify({
      sample_rate: 1000,
      duration_seconds: 6,
      chapters: [
        { first_cue: 0, start_frame: 0, end_frame: 1000 },
        { first_cue: 1, start_frame: 1000, end_frame: 6000 },
      ],
      cues: [
        { text: "Grid.", start_frame: 0, end_frame: 1000 },
        { text: "Grid.", start_frame: 1000, end_frame: 2000 },
        {
          text: "First. Then.",
          start_frame: 2000,
          end_frame: 6000,
          words: [
            { text: "First.", char: 0, start_frame: 2000 },
            { text: "Then.", char: 7, start_frame: 3026 },
          ],
        },
      ],
    }),
  );
  const stills = stillTimes(capabilities, narration, [text]).filter((s) => s.chapter === 1);
  const shown = (window: [number, number]): string[] =>
    stills.map((s) => {
      const seconds = videoSeconds(s.frame, window, 5);
      const frame = window[0] + Math.round(seconds * LOTTIE_FPS);
      return `${s.note}: frame ${String(s.frame)}, video ${seconds.toFixed(1)} s shows frame ${String(frame)}`;
    });
  expect({ chapter: shown([0, 75]), paragraph: shown(cueWindow(narration, 1, 1, 75)) }).toMatchInlineSnapshot(`
    {
      "chapter": [
        "a square: frame 29, video 1.8 s shows frame 27",
        "a circle: frame 74, video 4.8 s shows frame 72",
      ],
      "paragraph": [
        "a square: frame 29, video 0.8 s shows frame 27",
        "a circle: frame 74, video 3.8 s shows frame 72",
      ],
    }
  `);
});

// A chapter of 1174 Lottie frames (15 fps) has a 5 fps preview video of round(1174 / 3) = 391
// frames: the last one is at 78.0 s and shows Lottie frame 1170. The still of a last move (the
// chapter's last frame, 1173) is at that frame, not after the end of the video.
test("the still of a last move is at most the last frame of the video", () => {
  const shown = [1050, 1173].map(
    (frame) => `frame ${String(frame)}: ${videoSeconds(frame, [0, 1174], 5).toFixed(3)} s`,
  );
  expect(shown).toMatchInlineSnapshot(`
    [
      "frame 1050: 70.000 s",
      "frame 1173: 78.000 s",
    ]
  `);
});
