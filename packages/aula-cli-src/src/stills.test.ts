import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, readChapter, renderChapter, say, show } from "@beff/aula-core";
import { estimateNarration, type Narration, narrationScript, type Theme } from "@beff/aula-core/text";
import { Capabilities } from "@beff/diy";

import type { SpawnCapability } from "./capabilities.ts";
import { render } from "./generated/aula-render.js";
import { createRender } from "./render.ts";
import { paragraphWindow, pictureGroups, stillsOf } from "@beff/aula-project";

const capabilities = Capabilities.create<SpawnCapability>({ spawn });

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
    camera: "off",
    rows: () => [
      paragraph(),
      say`The tiles arrive one by one, while we count them from the left wall to the right wall of the room.`,
      show`the tiles arrive one by one``8s`((s) => {
        const tiles = Array.from({ length: 8 }, (_, i) => m.Square({ sideLength: 0.5 }).shift([i - 4, 0]));
        s.play(m.LaggedStart(...tiles.map((t) => m.FadeIn(t)), { lagRatio: 1 }));
      }),
      say`Then the floor is done.`,
      show`the floor flashes``25%`,
      paragraph(),
      say`It holds.`,
      show`the floor dims``25%`,
    ],
  });
  const project = defineProject({ music: false, title: "Floors", theme, chapters: [chapter] });
  const { value: text } = readChapter(project, 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const estimate = estimateNarration(narrationScript({ title: "Floors" }, [text])[1] ?? []);
  const drawn = renderChapter(project, 1, { narration: estimate }).value;
  if (drawn === undefined) throw new Error("the chapter did not draw");
  const stills = stillsOf(drawn.narration, text, drawn.frames, drawn.moves);
  expect(stills.map((s) => `${s.name} frame ${String(s.frame)}: ${s.note}`)).toMatchInlineSnapshot(`
    [
      "L0041 frame 569: the tiles arrive one by one",
      "L0046 frame 679: the floor flashes",
      "L0049 frame 712: the floor dims",
    ]
  `);
});

// The stills take the frame where each move started from the drawing (`ChapterRun.moves`): the
// engine puts it on the frame grid, and a lead puts it before the word. Here the second move
// starts at frame 120. The still of the first move is frame 119, the last frame before it.
test("the still of a move is the frame before the next move starts in the drawing", () => {
  const chapter = defineChapter({
    heading: "Grid",
    metaphor: "the floor",
    camera: "off",
    rows: () => [paragraph(), say`First.`, show`a square``25%`, say`Then.`, show`a circle``25%`],
  });
  const { value: text } = readChapter(defineProject({ music: false, title: "Grid", theme, chapters: [chapter] }), 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const narration: Narration = {
    sampleRate: 1000,
    endFrame: 5000,
    cues: [
      { text: "Grid.", startFrame: 0, speechStartFrame: 0, endFrame: 1000, words: [] },
      {
        text: "First. Then.",
        startFrame: 1000,
        speechStartFrame: 1000,
        endFrame: 5000,
        words: [
          { text: "First.", startFrame: 1000 },
          { text: "Then.", startFrame: 2006 },
        ],
      },
    ],
  };
  const stills = stillsOf(narration, text, 300, [60, 120]);
  expect(stills.map((s) => `${s.note}: frame ${String(s.frame)}`)).toMatchInlineSnapshot(`
    [
      "a square: frame 119",
      "a circle: frame 299",
    ]
  `);
  // The paragraph starts at its cue, 1 s after the chapter start, and runs to the chapter end.
  expect(paragraphWindow(narration, text, 1, 300, [60, 120])).toEqual([60, 300]);
  // A first move that starts before its cue (a lead) starts the window.
  expect(paragraphWindow(narration, text, 1, 300, [54, 120])).toEqual([54, 300]);
});

// The preview writes each still from the Lottie file at the frame of its move: the same PNG file
// as the renderer's review still there (the frame with the guide of the safe area).
test("a still has the pixels of the Lottie frame of its move", { timeout: 60_000 }, async () => {
  const project = defineProject({
    music: false,
    title: "Pixels",
    theme,
    chapters: [
      defineChapter({
        heading: "Pixels",
        metaphor: "a square",
        camera: "off",
        rows: () => [
          paragraph(),
          say`A square comes in.`,
          show`a square fades in``25%`((s) => s.play(m.FadeIn(m.Square({ sideLength: 2 })))),
          say`Then a circle comes in.`,
          show`a circle fades in``25%`((s) => s.play(m.FadeIn(m.Circle({ radius: 1 }).shift([3, 0])))),
        ],
      }),
    ],
  });
  const { value: text } = readChapter(project, 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(narrationScript(project, [text])[1] ?? []);
  const drawn = renderChapter(project, 1, { narration });
  if (drawn.value === undefined) throw new Error("the chapter did not draw");
  const out = await fs.mkdtemp(path.join(os.tmpdir(), "aula-stills-"));
  const lottie = path.join(out, "chapter.json");
  await fs.writeFile(lottie, drawn.value.lottie);
  const stills = stillsOf(drawn.value.narration, text, drawn.value.frames, drawn.value.moves);
  await createRender(capabilities, "node").pictures({
    lottie,
    out,
    groups: pictureGroups([0, drawn.value.frames], stills),
  });
  const player = render.Player.parse(await fs.readFile(lottie));
  expect(stills.map((s) => s.note)).toEqual(["a square fades in", "a circle fades in"]);
  for (const still of stills) {
    const png = new Uint8Array(await fs.readFile(path.join(out, "stills", `${still.name}.png`)));
    expect(png).toEqual(player.still(still.frame));
  }
  await fs.rm(out, { recursive: true, force: true });
});
