import { expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, readChapter, say, show } from "@beff/aula";
import { estimateNarration, type Theme } from "@beff/aula/text";

import { parseNarration } from "./narration.ts";
import { stillTimes, videoStills } from "./stills.ts";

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
  const { value: text } = readChapter(defineProject({ title: "Floors", chapters: [chapter] }), 1, { theme });
  if (text === undefined) throw new Error("the chapter did not read");
  const narration = parseNarration(estimateNarration("Floors", [text]));
  const stills = stillTimes(narration, [text]);
  expect(stills.map((s) => `${s.name} ${s.seconds.toFixed(2)} s: ${s.note}`)).toMatchInlineSnapshot(`
    [
      "title 1.07 s: title card",
      "L0031 11.17 s: the tiles arrive one by one",
      "L0036 12.94 s: the floor flashes",
      "L0039 13.46 s: the floor dims",
    ]
  `);
});

// A chapter of 1174 Lottie frames (15 fps) is 78.27 seconds, but its 5 fps preview video has
// round(1174 / 3) = 391 frames: the last one is at 78.0 s. A still after it is at that frame.
test("the still of a last move is at most the last frame of the video", () => {
  const stills = [
    { name: "L0290", seconds: 70.05 },
    { name: "L0294", seconds: 78.1 },
  ];
  const shown = videoStills(stills, 0, 1174 / 15, 5).map((s) => `${s.name} ${s.seconds.toFixed(3)} s`);
  expect(shown).toMatchInlineSnapshot(`
    [
      "L0290 70.050 s",
      "L0294 78.000 s",
    ]
  `);
});
