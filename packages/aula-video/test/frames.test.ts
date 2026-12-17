// The source maps of the bundles: each `sourceMaps` value holds only the maps added to it.

import { expect, test } from "vitest";

import { sourceMaps } from "../src/frames.ts";

/** A source map of one line: column 1 of `bundle.js` is line 3, column 5 of `<root>/a.ts`. */
const MAP = JSON.stringify({ version: 3, sources: ["<root>/a.ts"], names: [], mappings: "AAEI" });

test("two sourceMaps values share no entry", () => {
  const first = sourceMaps();
  const second = sourceMaps();
  first.add("bundle.js", MAP, "<root>/");
  expect(first.original("bundle.js", 1, 1)).toEqual({ file: "a.ts", line: 3, column: 5 });
  expect(second.original("bundle.js", 1, 1)).toEqual({ file: "bundle.js", line: 1, column: 1 });
});
