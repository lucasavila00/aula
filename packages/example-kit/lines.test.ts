import { expect, test } from "vitest";

import { kit } from "./index.ts";

const text = ["a", "  rows: [", "    x,", "", "    y,", "  ],", "z", ""].join("\n");

test("lines gives the lines from first to last without their shared indentation", () => {
  expect(kit.aula.lines(text, 3, 5)).toBe("x,\n\ny,");
  expect(kit.aula.lines(text, 2, 6)).toBe("rows: [\n  x,\n\n  y,\n],");
  expect(kit.aula.lines(text, 6)).toBe("  ],\nz");
});

test("lines throws for lines that the text does not have", () => {
  expect(() => kit.aula.lines(text, 6, 8)).toThrow("lines 6 to 8: the text has 7 lines");
  expect(() => kit.aula.lines(text, 0, 2)).toThrow("lines 0 to 2: the text has 7 lines");
});
