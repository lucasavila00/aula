// The pages of the pictures of `aula preview`: each contact sheet is one task of the renderer.

import { expect, test } from "vitest";

import { picturePages, type TileGroup } from "../src/preview.ts";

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
