// The chapter test of docs/kits.md: runChapter runs a chapter as the CLI runs it, with no files
// and no narration (the text pass).
// #region test
import { expect, test } from "vitest";
import { runChapter } from "@beff/lonim";
import { theme } from "example-kit";

import chapter from "../example-videos/examples/two-columns/a-bank-in-two-columns.ts";

test("the chapter has two paragraphs and three finished moves", () => {
  const run = runChapter(chapter, { kind: "text", theme, chapter: 1, count: 1 });
  expect(run.text.heading).toBe("A bank in two columns");
  expect(run.text.paragraphs.map((p) => p.moves.length)).toEqual([2, 1]);
  expect(run.text.paragraphs.flatMap((p) => p.moves).every((move) => move.done)).toBe(true);
  expect(run.diagnostics).toEqual([]);
});
// #endregion test
