// The stack frames of an error (`parseFrame`, `v8Frames`): V8 and SpiderMonkey/JavaScriptCore
// lines give the same frame, and a `file:` URL is a path.
import { expect, test } from "vitest";

import { parseFrame, v8Frames } from "../src/run.ts";

test("parseFrame reads a V8 frame and a Firefox frame the same way", () => {
  expect(parseFrame("    at draw (/work/chapter.ts:12:3)")).toEqual({
    function: "draw",
    file: "/work/chapter.ts",
    line: 12,
    col: 3,
  });
  expect(parseFrame("draw@/work/chapter.ts:12:3")).toEqual({
    function: "draw",
    file: "/work/chapter.ts",
    line: 12,
    col: 3,
  });
  expect(parseFrame("@/work/chapter.ts:12:3")).toEqual({ function: "", file: "/work/chapter.ts", line: 12, col: 3 });
});

test("parseFrame turns a file: URL into its path, and drops lines that are not frames", () => {
  expect(parseFrame("at async draw (file:///work/my%20chapter.ts:12:3)")).toEqual({
    function: "draw",
    file: "/work/my chapter.ts",
    line: 12,
    col: 3,
  });
  expect(parseFrame("Error: something failed")).toBeNull();
  expect(parseFrame("at native")).toBeNull();
});

test("v8Frames reads each frame line of a stack", () => {
  const made = new Error("here");
  made.stack = "Error: here\n    at draw (file:///work/chapter.ts:12:3)\n    at /work/run.ts:1:1";
  expect(v8Frames(made)).toEqual([
    { function: "draw", file: "/work/chapter.ts", line: 12, col: 3 },
    { function: "", file: "/work/run.ts", line: 1, col: 1 },
  ]);
});
