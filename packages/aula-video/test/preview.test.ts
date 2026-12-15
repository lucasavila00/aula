// The pages of the pictures of `aula preview`: each contact sheet is one task of the renderer.

import { expect, test } from "vitest";

import { type ChapterText, type DrawnTimeline, FPS, type Narration } from "aula-engine";

import { picturePages, posterChapter, posterFrame, type TileGroup } from "../src/preview.ts";

const tiles = (prefix: string, count: number): TileGroup["tiles"] =>
  Array.from({ length: count }, (_, k) => ({ name: `${prefix}${String(k)}`, frame: k * 30 }));

test("each cols × rows tiles of a folder make one page with its own sheet, in order", () => {
  const groups: TileGroup[] = [
    { folder: "stills", cols: 3, rows: 3, tiles: tiles("L", 10) },
    { folder: "motion", cols: 4, rows: 4, tiles: tiles("t", 16) },
  ];
  const pages = picturePages(groups);
  expect(pages.map((p) => [p.folder, p.sheet, p.tiles.length])).toEqual([
    ["stills", "sheet-00.png", 9],
    ["stills", "sheet-01.png", 1],
    ["motion", "sheet-00.png", 16],
  ]);
  expect(pages[0]).toMatchObject({ cols: 3, rows: 3 });
  expect(pages[2]).toMatchObject({ cols: 4, rows: 4 });
  // Every tile is on one page, once, in the order of its folder.
  for (const group of groups) {
    expect(pages.filter((p) => p.folder === group.folder).flatMap((p) => p.tiles)).toEqual(group.tiles);
  }
});

test("a folder with no tiles has no page", () => {
  const pages = picturePages([
    { folder: "stills", cols: 3, rows: 3, tiles: [] },
    { folder: "motion", cols: 4, rows: 4, tiles: tiles("t", 1) },
  ]);
  expect(pages.map((p) => `${p.folder}/${p.sheet}`)).toEqual(["motion/sheet-00.png"]);
});

test("the sheets are numbered from 00, with two digits", () => {
  const pages = picturePages([{ folder: "motion", cols: 1, rows: 1, tiles: tiles("t", 12) }]);
  expect(pages.map((p) => p.sheet).slice(8, 12)).toEqual([
    "sheet-08.png",
    "sheet-09.png",
    "sheet-10.png",
    "sheet-11.png",
  ]);
});

/** A chapter text whose moves are done (`done`), with no other content. */
const chapterWith = (...done: boolean[]): ChapterText => ({
  heading: "H",
  headingSpoken: "H",
  headingPlain: ["H"],
  headingReaders: [],
  metaphor: "m",
  paragraphs: [
    {
      notes: [],
      says: [],
      embeds: [],
      moves: done.map((one) => ({
        place: { file: "c.ts", line: 1, col: 0 },
        note: "n",
        timing: "25%",
        done: one,
        say: 0,
      })),
    },
  ],
});

test("the poster is in the first chapter with no open move, else in the title card (#1642)", () => {
  expect(posterChapter([chapterWith(true), chapterWith(true)])).toBe(1);
  // An animatic chapter (an open move) holds an empty picture: the poster is not there.
  expect(posterChapter([chapterWith(true, false), chapterWith(true)])).toBe(2);
  expect(posterChapter([chapterWith(false)])).toBe(0);
  expect(posterChapter([])).toBe(0);
});

test("the poster frame is the last frame of a chapter, and the end of the heading cue in the title card (#1642)", () => {
  // 1 s of sound at 24 kHz: the heading cue ends at frame FPS of the engine's grid.
  const narration: Narration = {
    sampleRate: 24_000,
    endFrame: 48_000,
    cues: [{ text: "T.", startFrame: 0, speechStartFrame: 0, endFrame: 24_000, words: [], sentences: [] }],
  };
  const timeline = (frames: number): DrawnTimeline => ({
    sampleRate: 24_000,
    samples: 48_000,
    frames,
    narration,
    cues: [],
    clips: [],
    moves: new Uint32Array(),
  });
  expect(posterFrame(1, timeline(100))).toBe(99);
  expect(posterFrame(0, timeline(100))).toBe(FPS);
  expect(posterFrame(0, timeline(10))).toBe(9);
  expect(posterFrame(1, timeline(0))).toBe(0);
});
