// Chapter and kit code that throws is a Left with what it threw; a value is a Right.
import { expect, test } from "vitest";

import { importUserModule, runUserCode } from "../src/user-code.ts";

const broken = (): never => {
  throw new TypeError("x is undefined");
};

test("a throw of user code is a Left; a value is a Right", async () => {
  expect(runUserCode(broken)).toMatchInlineSnapshot(`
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
