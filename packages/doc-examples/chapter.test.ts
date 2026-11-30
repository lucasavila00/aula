// The chapter test of docs/agents/kits.md: readChapter reads a chapter as the CLI reads it, with no
// files, no narration and no move run.
// #region test
import { expect, test } from "vitest";
import { readChapter } from "@beff/aula";
import { theme } from "example-kit";

import project from "../example-videos/examples/two-columns/index.ts";

test("the chapter reads with its heading and its moves", () => {
  const { value: text, diagnostics } = readChapter(project, 1, { theme });
  const moves = text?.paragraphs.map((p) => p.moves.map((move) => `${move.done ? "show" : "open"}: ${move.note}`));
  expect({ heading: text?.heading, moves, diagnostics }).toMatchInlineSnapshot(`
    {
      "diagnostics": [],
      "heading": "A bank in two columns",
      "moves": [
        [
          "show: the loans block rises on the left, matched by gold equity on the right",
          "show: a deposits block slides under the equity, which shrinks to the gap above it",
        ],
        [
          "show: the gold equity block pulses",
        ],
      ],
    }
  `);
});
// #endregion test
