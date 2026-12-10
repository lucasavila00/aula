// Sparse-picture warnings of `aula check` (#692): more than two spoken lines per picture,
// several bare says, and a long multi-say hold. Assert on `code`, never on `message`.
import path from "node:path";

import { expect, test } from "vitest";

import { AulaChapter, AulaVideo, paragraph, readChapter, say, show, type Row } from "./index.ts";
import { v8Frames } from "./run.ts";
import { check, type ThemePart } from "./text.ts";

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

const host = { frames: v8Frames, name: (file: string) => path.basename(file), exists: () => true };

const codesOf = (rows: () => Row[]): string[] => {
  const chapter = AulaChapter({ id: "sparse", heading: say`Sparse`, metaphor: "a sheet", camera: "off", rows });
  const project = AulaVideo({ id: "sparse", music: false, title: say`Sparse`, theme, chapters: [chapter] });
  const text = readChapter(project, 1, { host }).value;
  expect(text).toBeDefined();
  return check(text!).map((d) => d.code ?? "");
};

test("a chapter with one say per show has no sparse-picture warning", () => {
  expect(
    codesOf(() => [
      paragraph(),
      say`A square appears.`,
      show`a square``25%`(() => {}),
      say`Then a circle joins it.`,
      show`a circle``25%`(() => {}),
    ]),
  ).toEqual([]);
});

test("more than two spoken lines per picture is sparse-pictures", () => {
  expect(
    codesOf(() => [
      paragraph(),
      say`One line names the square.`,
      show`a square``25%`(() => {}),
      say`Two keeps the same picture.`,
      say`Three still has no change.`,
      say`Four is still the first picture.`,
    ]),
  ).toEqual(expect.arrayContaining(["sparse-pictures", "held-picture-says"]));
});

test("one bare say between shows is allowed", () => {
  expect(
    codesOf(() => [
      paragraph(),
      say`A square appears on the left of the screen.`,
      show`a square``25%`(() => {}),
      say`It stays while we name it.`,
      say`Then a circle joins the square on the right.`,
      show`a circle``25%`(() => {}),
    ]),
  ).toEqual([]);
});
