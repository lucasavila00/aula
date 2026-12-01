import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { defineChapter, defineProject, m, paragraph, readChapter, renderChapter, say, show } from "@beff/aula";
import * as engine from "@beff/aula/text";
import { estimateNarration, type Narration, type Theme } from "@beff/aula/text";
import { Capabilities } from "@beff/diy";

import type { EngineCapability, SpawnCapability } from "./capabilities.ts";
import { render } from "./generated/aula-render.js";
import { createRender } from "./render.ts";
import { paragraphWindow, stillsOf } from "./stills.ts";

const capabilities = Capabilities.create<EngineCapability | SpawnCapability>({ engine, spawn });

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
  const narration = estimateNarration("Floors", [text]);
  const stills = stillsOf(capabilities, narration, 1, text, 160);
  expect(stills.map((s) => `${s.name} frame ${String(s.frame)}: ${s.note}`)).toMatchInlineSnapshot(`
    [
      "L0041 frame 125: the tiles arrive one by one",
      "L0046 frame 151: the floor flashes",
      "L0049 frame 159: the floor dims",
    ]
  `);
});

// The engine starts a move at the Lottie frame nearest to its word. Here the word of the second
// move is at 3.026 s: chapter frame 30.39 (the chapter starts at 1 s), which rounds down to 30.
// The still of the first move is frame 29, not frame 30, where the second move starts.
test("the still of a move is on the frame grid, before a next move that rounds down", () => {
  const chapter = defineChapter({
    heading: "Grid",
    metaphor: "the floor",
    rows: () => [paragraph(), say`First.`, show`a square`, say`Then.`, show`a circle`],
  });
  const { value: text } = readChapter(defineProject({ title: "Grid", theme, chapters: [chapter] }), 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const narration: Narration = {
    sampleRate: 1000,
    durationSeconds: 6,
    chapters: [
      { firstCue: 0, startFrame: 0, endFrame: 1000 },
      { firstCue: 1, startFrame: 1000, endFrame: 6000 },
    ],
    cues: [
      { text: "Grid.", startFrame: 0, speechStartFrame: 0, endFrame: 1000, words: [] },
      { text: "Grid.", startFrame: 1000, speechStartFrame: 1000, endFrame: 2000, words: [] },
      {
        text: "First. Then.",
        startFrame: 2000,
        speechStartFrame: 2000,
        endFrame: 6000,
        words: [
          { text: "First.", char: 0, startFrame: 2000 },
          { text: "Then.", char: 7, startFrame: 3026 },
        ],
      },
    ],
  };
  const stills = stillsOf(capabilities, narration, 1, text, 75);
  expect(stills.map((s) => `${s.note}: frame ${String(s.frame)}`)).toMatchInlineSnapshot(`
    [
      "a square: frame 29",
      "a circle: frame 74",
    ]
  `);
  // The paragraph starts at its cue, 1 s after the chapter start, and runs to the chapter end.
  expect(paragraphWindow(capabilities, narration, 1, text, 1, 75)).toEqual([15, 75]);
});

// The preview writes each still from the Lottie file at the frame of its move: the same PNG file
// as the renderer's frame there.
test("a still has the pixels of the Lottie frame of its move", { timeout: 60_000 }, async () => {
  const project = defineProject({
    title: "Pixels",
    theme,
    chapters: [
      defineChapter({
        heading: "Pixels",
        metaphor: "a square",
        rows: () => [
          paragraph(),
          say`A square comes in.`,
          show`a square fades in`((s) => s.play(m.FadeIn(m.Square({ sideLength: 2 })), { runTime: 0.5 })),
          say`Then a circle comes in.`,
          show`a circle fades in`((s) => s.play(m.FadeIn(m.Circle({ radius: 1 }).shift([3, 0])), { runTime: 0.5 })),
        ],
      }),
    ],
  });
  const { value: text } = readChapter(project, 1);
  if (text === undefined) throw new Error("the chapter did not read");
  const narration = estimateNarration(project.title, [text]);
  const drawn = renderChapter(project, 1, { narration });
  if (drawn.value === undefined) throw new Error("the chapter did not draw");
  const out = await fs.mkdtemp(path.join(os.tmpdir(), "aula-stills-"));
  const lottie = path.join(out, "chapter.json");
  await fs.writeFile(lottie, drawn.value.lottie);
  const stills = stillsOf(capabilities, narration, 1, text, drawn.value.frames);
  await createRender(capabilities, process.execPath).pictures({
    lottie,
    out,
    window: [0, drawn.value.frames],
    stills,
  });
  const player = render.Player.parse(await fs.readFile(lottie));
  expect(stills.map((s) => s.note)).toEqual(["a square fades in", "a circle fades in"]);
  for (const still of stills) {
    const png = new Uint8Array(await fs.readFile(path.join(out, "stills", `${still.name}.png`)));
    expect(png).toEqual(player.png(still.frame));
  }
  await fs.rm(out, { recursive: true, force: true });
});
