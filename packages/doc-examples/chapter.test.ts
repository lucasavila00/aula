// The chapter test of docs/kits.md: readChapter reads a chapter as the CLI reads it, with no
// files, no narration and no move run.
// #region test
import { expect, test } from "vitest";
import { readChapter } from "@beff/lonim";
import { theme } from "example-kit";

import chapter from "../example-videos/examples/two-columns/a-bank-in-two-columns.ts";

test("the chapter has two paragraphs and three finished moves", () => {
  const { text, diagnostics } = readChapter(chapter, { theme });
  expect(text.heading).toBe("A bank in two columns");
  expect(text.paragraphs.map((p) => p.moves.length)).toEqual([2, 1]);
  expect(text.paragraphs.flatMap((p) => p.moves).every((move) => move.done)).toBe(true);
  expect(diagnostics).toEqual([]);
});
// #endregion test
