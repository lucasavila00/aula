// The source maps of the bundles: the maps of one run, kept in its `runStorage`.

import { Capabilities } from "@beff/diy";
import { memoryStorage, type RunStorageCapability } from "aula-engine";
import { expect, test } from "vitest";

import { getSourceMapsMemoized } from "../src/frames.ts";

/** A source map of one line: column 1 of `bundle.js` is line 3, column 5 of `<root>/a.ts`. */
const MAP = JSON.stringify({ version: 3, sources: ["<root>/a.ts"], names: [], mappings: "AAEI" });

test("one run shares its source maps, and two runs share no entry", async () => {
  await using firstStorage = memoryStorage();
  await using secondStorage = memoryStorage();
  const first = Capabilities.create<RunStorageCapability>({ runStorage: firstStorage });
  const second = Capabilities.create<RunStorageCapability>({ runStorage: secondStorage });
  getSourceMapsMemoized(first).add("bundle.js", MAP, "<root>/");
  expect(getSourceMapsMemoized(first).original("bundle.js", 1, 1)).toEqual({ file: "a.ts", line: 3, column: 5 });
  expect(getSourceMapsMemoized(second).original("bundle.js", 1, 1)).toEqual({ file: "bundle.js", line: 1, column: 1 });
});
