import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { PoolCapability } from "aula-project";
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "@beff/aula";
import {
  estimateNarration,
  type Narration,
  narrationScript,
  paragraphFrames,
  type EngineCapability,
  type TexCapability,
  type G2pCapability,
  type TaggerCapability,
} from "aula-engine";
import type { ThemePart } from "@beff/aula";

import { render } from "../src/generated/aula-render.js";
import type { LogCapability } from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { decodePng } from "./png.ts";
import { testFs, lineLog } from "./fixtures/capabilities.ts";
import { testPool } from "./fixtures/test-pool.ts";
import { renderPictures } from "../src/render.ts";
import { resolveRootProjects } from "../src/workspace-load.ts";
import {
  paragraphStillFrame,
  paragraphStillFrames,
  paragraphWindow,
  pictureGroups,
  picturePages,
  stillsOf,
} from "aula-video";
import { lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";
import { userCode } from "./user-code.ts";

/** The engine of the tests. */
const engine = await nodeEngine().getEngine();

const theme: ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
  },
};

// The still of a move is its end state: the last frame before the next move of the chapter
// starts (also in the next paragraph), or the end of the chapter. The tiles take 8 seconds, and
// their still is after them, not 1.5 seconds in.
test("the still of a move is just before the next move", async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "tiles",
    heading: say`Tiles`,
    metaphor: "the floor",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`The tiles arrive one by one, while we count them from the left wall to the right wall of the room.`,
      show`the tiles arrive one by one``8s`((s) => {
        const tiles = Array.from({ length: 8 }, (_, i) => m.Square({ sideLength: 0.5 }).shift([i - 4, 0]));
        s.play(m.LaggedStart(...tiles.map((t) => m.FadeIn(t)), { lagRatio: 1 }));
      }),
      say`Then the floor is done.`,
      show`the floor flashes``25%`,
      paragraph({}, {}),
      say`It holds.`,
      show`the floor dims``25%`,
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "floors",
      music: false,
      title: say`Floors`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const estimate = estimateNarration(
    engine,
    narrationScript(engine, { titleParts: project.titleParts, theme: m.theme, language: project.language }, [
      text,
    ])[1] ?? [],
    "en",
  );
  const drawn = renderChapter(project, 1, { narration: estimate }).value;
  if (drawn == null) throw new Error("the chapter did not draw");
  const stills = stillsOf(engine, drawn.timeline, text);
  expect(stills.map((s) => `${s.name} frame ${String(s.frame)}: ${s.note}`)).toMatchInlineSnapshot(`
    [
      "L0083 frame 588: the tiles arrive one by one",
      "L0088 frame 802: the floor flashes",
      "L0091 frame 830: the floor dims",
    ]
  `);
});

// The stills take the frame where each move started from the drawing (`ChapterRun.moves`): the
// engine puts it on the frame grid, and a lead puts it before the word. Here the second move
// starts at frame 120. The still of the first move is frame 119, the last frame before it.
test("the still of a move is the frame before the next move starts in the drawing", async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "grid",
    heading: say`Grid`,
    metaphor: "the floor",
    camera: "off",
    timeline: () => [paragraph({}, {}), say`First.`, show`a square``25%`, say`Then.`, show`a circle``25%`],
  });
  const { value: text } = readChapter(
    await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "grid",
        music: false,
        title: say`Grid`,
        theme,
        chapters: [lazy(chapter)],
      }),
    ),
    1,
    {},
  );
  if (text == null) throw new Error("the chapter did not read");
  const narration: Narration = {
    sampleRate: 1000,
    endFrame: 5000,
    cues: [
      { text: "Grid.", startFrame: 0, speechStartFrame: 0, endFrame: 1000, sentences: [], words: [] },
      {
        text: "First. Then.",
        startFrame: 1000,
        speechStartFrame: 1000,
        endFrame: 5000,
        sentences: [],
        words: [
          { text: "First.", startFrame: 1000 },
          { text: "Then.", startFrame: 2006 },
        ],
      },
    ],
  };
  const timeline = {
    sampleRate: 1000,
    samples: 5000,
    frames: 300,
    narration,
    cues: [],
    clips: [],
    moves: Uint32Array.of(60, 120),
  };
  const stills = stillsOf(engine, timeline, text);
  expect(stills.map((s) => `${s.note}: frame ${String(s.frame)}`)).toMatchInlineSnapshot(`
    [
      "a square: frame 119",
      "a circle: frame 299",
    ]
  `);
  // The paragraph starts at its cue, 1 s after the chapter start, and runs to the chapter end.
  expect(paragraphWindow(engine, narration, text, 1, 300, [60, 120])).toEqual([60, 300]);
  // A first move that starts before its cue (a lead) starts the window.
  expect(paragraphWindow(engine, narration, text, 1, 300, [54, 120])).toEqual([54, 300]);
});

/** A narration cue at `start` to `end` samples (1 s is frame 60 at 1000 samples a second). */
const cueAt = (cueText: string, start: number, end: number): Narration["cues"][number] => ({
  text: cueText,
  startFrame: start,
  speechStartFrame: start,
  endFrame: end,
  sentences: [],
  words: [],
});

// The still of a paragraph (#1265) is the last frame of its window: the frame before the next
// paragraph starts, or the last frame of the chapter for the last paragraph. A paragraph with
// no move shows its held picture at that frame.
test("the still of a paragraph is the last frame of its window, also for the last paragraph and a held picture", async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "paras",
    heading: say`Paras`,
    metaphor: "the floor",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`One.`,
      show`one``25%`,
      paragraph({}, {}),
      say`Two.`,
      paragraph({}, {}),
      say`Three.`,
      show`three``25%`,
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "paras",
      music: false,
      title: say`Paras`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const narration: Narration = {
    sampleRate: 1000,
    endFrame: 5000,
    cues: [cueAt("Paras.", 0, 500), cueAt("One.", 1000, 2000), cueAt("Two.", 2000, 3000), cueAt("Three.", 3000, 5000)],
  };
  // The first paragraph runs to the second cue (frame 120); the second has no move, so it starts
  // at its cue and ends where the third starts; the last runs to the chapter end (frame 300).
  expect(text.paragraphs).toHaveLength(3);
  expect(paragraphWindow(engine, narration, text, 1, 300, [70, 190])).toEqual([60, 120]);
  expect(paragraphWindow(engine, narration, text, 2, 300, [70, 190])).toEqual([120, 180]);
  expect(paragraphWindow(engine, narration, text, 3, 300, [70, 190])).toEqual([180, 300]);
  expect(paragraphStillFrame(engine, narration, text, 1, 300, [70, 190])).toBe(119);
  expect(paragraphStillFrame(engine, narration, text, 2, 300, [70, 190])).toBe(179);
  expect(paragraphStillFrame(engine, narration, text, 3, 300, [70, 190])).toBe(299);
  expect(paragraphStillFrames(engine, narration, text, 300, [70, 190])).toEqual([
    { cue: 1, frame: 119 },
    { cue: 2, frame: 179 },
    { cue: 3, frame: 299 },
  ]);
});

// A J-cut (#1265): the next paragraph's first move starts before its cue (a lead), during the
// previous paragraph's last cue — as in "Bank Funding and Solvency", where the ruler of the
// second paragraph starts drawing before the first paragraph's cue ends. The still of the first
// paragraph is the last frame before that move starts (113), not the last frame before its cue
// (119): at 119 the next move is already on screen. When the next move is clamped to the end of
// the move before it, or starts after its cue, the window's end is the cue and the still is the
// frame before it.
test("the still of a paragraph is before the next move, also when that move starts before its cue (a J-cut)", async () => {
  await using run = await videoRun(await nodeEngine());
  const chapter = AulaChapter({
    id: "jcuts",
    heading: say`Jcuts`,
    metaphor: "the floor",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`One.`,
      show`one``25%`,
      paragraph({}, {}),
      say`Two.`,
      show`two``25%`,
      paragraph({}, {}),
      say`Three.`,
      show`three``25%`,
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "jcuts",
      music: false,
      title: say`Jcuts`,
      theme,
      chapters: [lazy(chapter)],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const narration: Narration = {
    sampleRate: 1000,
    endFrame: 5000,
    cues: [cueAt("Jcuts.", 0, 500), cueAt("One.", 1000, 2000), cueAt("Two.", 2000, 3000), cueAt("Three.", 3000, 5000)],
  };
  // The cues start at frames 60, 120 and 180. The second move starts at 114: six frames (a lead)
  // before its cue, while the first cue is still playing. The third starts at 174, likewise.
  expect(paragraphWindow(engine, narration, text, 1, 300, [70, 114, 174])).toEqual([60, 114]);
  expect(paragraphStillFrame(engine, narration, text, 1, 300, [70, 114, 174])).toBe(113);
  expect(paragraphStillFrame(engine, narration, text, 2, 300, [70, 114, 174])).toBe(173);
  expect(paragraphStillFrames(engine, narration, text, 300, [70, 114, 174])).toEqual([
    { cue: 1, frame: 113 },
    { cue: 2, frame: 173 },
    { cue: 3, frame: 299 },
  ]);
  // The next move starts after its cue (the move before it ends late and clamps it): the still
  // is the last frame before the cue, as before.
  expect(paragraphStillFrame(engine, narration, text, 1, 300, [70, 130, 174])).toBe(119);
});

// The clock of `aula site`/`aula web` must be the clock of the browser (#1265): the CLI loads a
// workspace with `@beff/aula-method` stubbed (no check runs), and the stub must keep the
// method's lead, or every move of a method paragraph starts here on its word and in the browser
// 0.1 s before it — and the still frame computed here (the frame before the next move) lands
// inside that move in the browser, showing its first frames in the previous paragraph's still
// (the deposits ruler tick of "Bank Funding and Solvency"). Loaded as the CLI loads it, the
// second paragraph's first move starts six frames before its cue, and the first still is the
// frame before it.
test(
  "the still frames computed by the CLI exclude the next move: its clock keeps the method lead",
  { timeout: 180_000 },
  async () => {
    await using opened = await videoRun(await nodeEngine());
    const fixtures = fileURLToPath(new URL("../../../fixtures", import.meta.url));
    const capabilities = Capabilities.create<
      EngineCapability | TexCapability | FsCapability | LogCapability | G2pCapability | TaggerCapability
    >({
      ...nodeEngine(),
      fs: testFs,
      log: lineLog([], null),
    });
    const { projects } = await resolveRootProjects(Capabilities.extend(capabilities, userCode()), fixtures, false);
    const project = projects.find((one) => one.id === "bank-funding-and-solvency");
    if (project == null) throw new Error("the bank project did not load");
    const texts = project.texts();
    if (texts._tag === "Left") throw new Error("the bank texts did not read");
    const text = texts.right[0];
    if (text == null) throw new Error("the bank chapter did not read");
    const script = project.script();
    if (script._tag === "Left") throw new Error("the bank script did not read");
    const run = project.render(1, estimateNarration(engine, script.right.script[1] ?? [], "en"));
    if (run._tag === "Left") throw new Error("the bank chapter did not draw");
    const { narration, frames } = run.right.timeline;
    const moves = [...run.right.timeline.moves];
    const cues = paragraphFrames(engine, narration, text);
    // Paragraph 1 has three moves; the next move is the fourth, the first of paragraph 2.
    const nextStart = moves[3];
    expect(nextStart).toBeDefined();
    expect(paragraphFrames(engine, narration, text)[1]).toBeDefined();
    // The lead: the move starts before its cue, by the method's 0.1 s (6 frames at 60 a second).
    expect((cues[1] ?? 0) - (nextStart ?? 0)).toBe(6);
    expect(paragraphStillFrame(engine, narration, text, 1, frames, moves)).toBe((nextStart ?? 0) - 1);
    expect(paragraphStillFrames(engine, narration, text, frames, moves)[0]).toEqual({
      cue: 1,
      frame: (nextStart ?? 0) - 1,
    });
  },
);

// The preview writes each still from the scene at the frame of its move: the same PNG file
// as the renderer's review still there (the frame with the guide of the safe area). With no
// guides (#1308) each still is the frame itself, as `png` draws it: the guide pixels of the
// guided still are absent, and no other pixel changes.
test("a still has the pixels of the frame of the scene at its move", { timeout: 60_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "pixels",
      music: false,
      title: say`Pixels`,
      theme,
      chapters: [
        lazy(
          AulaChapter({
            id: "pixels",
            heading: say`Pixels`,
            metaphor: "a square",
            camera: "off",
            timeline: () => [
              paragraph({}, {}),
              say`A square comes in.`,
              show`a square fades in``25%`((s) => s.play(m.FadeIn(m.Square({ sideLength: 2 })))),
              say`Then a circle comes in.`,
              show`a circle fades in``25%`((s) => s.play(m.FadeIn(m.Circle({ radius: 1 }).shift([3, 0])))),
            ],
          }),
        ),
      ],
    }),
  );
  const { value: text } = readChapter(project, 1, {});
  if (text == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(engine, narrationScript(engine, project, [text])[1] ?? [], "en");
  const drawn = renderChapter(project, 1, { narration });
  if (drawn.value == null) throw new Error("the chapter did not draw");
  await using outFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-stills-"));
  const out = outFolder.path;
  const scene = path.join(out, "chapter.scene");
  await fs.writeFile(scene, drawn.value.scene);
  const stills = stillsOf(engine, drawn.value.timeline, text);
  const pool = Capabilities.create<PoolCapability>({ pool: testPool(2, () => undefined) });
  for (const page of picturePages(pictureGroups(engine, [0, drawn.value.timeline.frames], stills))) {
    await renderPictures(pool, { scene, out, page, guides: true, noticeBand: 0 });
  }
  const clean = path.join(out, "clean");
  for (const page of picturePages(pictureGroups(engine, [0, drawn.value.timeline.frames], stills))) {
    await renderPictures(pool, { scene, out: clean, page, guides: false, noticeBand: 0 });
  }
  using player = render.Player.load(await fs.readFile(scene));
  expect(stills.map((s) => s.note)).toEqual(["a square fades in", "a circle fades in"]);
  for (const still of stills) {
    const png = new Uint8Array(await fs.readFile(path.join(out, "stills", `${still.name}.png`)));
    using picture = player.still(still.frame, true, 0);
    expect(png).toEqual(picture.png());
    const cleanPng = new Uint8Array(await fs.readFile(path.join(clean, "stills", `${still.name}.png`)));
    // Without the guide the still is the frame itself.
    expect(cleanPng).toEqual(player.png(still.frame));
    const guided = decodePng(png);
    const plain = decodePng(cleanPng);
    expect(plain.width).toBe(guided.width);
    expect(plain.height).toBe(guided.height);
    const { width, height } = guided;
    const changed: [number, number][] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const at = (y * width + x) * 4;
        if (
          guided.rgba[at] !== plain.rgba[at] ||
          guided.rgba[at + 1] !== plain.rgba[at + 1] ||
          guided.rgba[at + 2] !== plain.rgba[at + 2]
        )
          changed.push([x, y]);
      }
    }
    // The guides are there by default: they change pixels, and only on the border of the safe
    // rectangle and on the amber caption line (y −2, #1356).
    expect(changed.length).toBeGreaterThan(0);
    const xs = changed.map(([x]) => x);
    const ys = changed.map(([, y]) => y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
    const captionY = Math.floor(height / 2 + 2 * (width / m.FRAME_WIDTH));
    expect(changed.some(([, y]) => Math.abs(y - captionY) <= 1)).toBe(true);
    for (const [x, y] of changed) {
      expect(x <= left + 1 || x >= right - 1 || y <= top + 1 || y >= bottom - 1 || Math.abs(y - captionY) <= 1).toBe(
        true,
      );
    }
    // Away from the border nothing changes.
    const centre = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
    expect(guided.rgba.subarray(centre, centre + 3)).toEqual(plain.rgba.subarray(centre, centre + 3));
  }
});
