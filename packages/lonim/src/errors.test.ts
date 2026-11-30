// Expected failures are Left values: JSON that does not parse, the text rules on a narration
// that does not parse, and a throw or an import error of user code.
import { expect, test } from "vitest";

import { parseJson } from "./errors.ts";
import { check, timeline } from "./text.ts";
import { importUserModule, runUserCode } from "./user-code.ts";

const TEXT = { heading: "A", metaphor: "", paragraphs: [] };

test("text that is not JSON is a Left that names the file and has the fix", () => {
  expect(parseJson("{", "a.json", "correct the JSON")).toMatchInlineSnapshot(`
    {
      "_tag": "Left",
      "left": [LonimError: a.json: Expected property name or '}' in JSON at position 1 (line 1 column 2)],
    }
  `);
  expect(parseJson("[1]", "a.json", "correct the JSON")).toMatchInlineSnapshot(`
    {
      "_tag": "Right",
      "right": [
        1,
      ],
    }
  `);
});

test("check and timeline on a narration that does not parse are a Left", () => {
  const checked = check([TEXT], "{");
  const lines = timeline("{", 1, TEXT);
  expect(checked._tag === "Left" ? checked.left.diagnostic : checked).toMatchInlineSnapshot(`
    {
      "hint": "run \`lonim narrate <project>\`",
      "location": undefined,
      "message": "narration.meta.json: EOF while parsing an object at line 1 column 1",
      "related": [],
      "severity": "error",
      "source": undefined,
      "stack": [],
    }
  `);
  expect(lines._tag === "Left" ? lines.left.diagnostic : lines).toMatchInlineSnapshot(`
    {
      "hint": "run \`lonim narrate <project>\`",
      "location": undefined,
      "message": "narration.meta.json: EOF while parsing an object at line 1 column 1",
      "related": [],
      "severity": "error",
      "source": undefined,
      "stack": [],
    }
  `);
});

test("a throw of user code is a Left with the thrown value; a value is a Right", async () => {
  expect(
    runUserCode(() => {
      throw new TypeError("x is undefined");
    }),
  ).toMatchInlineSnapshot(`
    {
      "_tag": "Left",
      "left": [TypeError: x is undefined],
    }
  `);
  expect(runUserCode(() => 1)).toMatchInlineSnapshot(`
    {
      "_tag": "Right",
      "right": 1,
    }
  `);
  expect(await importUserModule(() => Promise.reject(new SyntaxError("Unexpected token")))).toMatchInlineSnapshot(`
    {
      "_tag": "Left",
      "left": [SyntaxError: Unexpected token],
    }
  `);
});
