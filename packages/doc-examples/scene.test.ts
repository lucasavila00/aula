// The section test of docs/kits.md: runScene runs a scene as the CLI runs it, with no files
// and no narration (the text pass).
// #region test
import { expect, test } from "vitest";
import { runScene } from "@beff/lonim";
import { theme } from "example-kit";

import scene from "../example-videos/examples/two-columns/01-a-bank-in-two-columns/scene.ts";

test("the section has two paragraphs and three finished moves", () => {
  const run = runScene(scene, { kind: "text", theme, section: 1, count: 1 });
  expect(run.text.heading).toBe("A bank in two columns");
  expect(run.text.paragraphs.map((p) => p.moves.length)).toEqual([2, 1]);
  expect(run.text.paragraphs.flatMap((p) => p.moves).every((move) => move.done)).toBe(true);
  expect(run.diagnostics).toEqual([]);
});
// #endregion test
