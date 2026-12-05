import { describe, expect, it } from "vitest";

import type { StackFrame } from "@beff/aula-core/run";

import { crashOf, ForeignError, placeStack } from "./crash.ts";

/** The frames of an error: one fake frame for each `at url:line:col` line of its stack. */
const frames = (error: Error): StackFrame[] =>
  [...(error.stack ?? "").matchAll(/at (\S+):(\d+):(\d+)/g)].map((m) => ({
    function: "",
    file: m[1] ?? "",
    line: Number(m[2]),
    col: Number(m[3]),
  }));

describe("crashOf", () => {
  it("gives the message, the place of the top frame and each frame", () => {
    const error = new ForeignError(
      "the narrator stopped: boom",
      `${placeStack("a.ts", 3, 7)}\n${placeStack("b.ts", 9, 1)}`,
    );
    expect(crashOf(error, frames)).toEqual({
      message: "the narrator stopped: boom",
      place: "a.ts:3:7",
      stack: ["at a.ts:3:7", "at b.ts:9:1"],
    });
  });

  it("names an error that is not a plain Error", () => {
    const error = new TypeError("x is not a function");
    error.stack = "";
    expect(crashOf(error, frames)).toEqual({ message: "TypeError: x is not a function", place: null, stack: [] });
  });

  it("shows a thrown value that is not an Error as text", () => {
    expect(crashOf("lost", frames)).toEqual({ message: "lost", place: null, stack: [] });
  });

  it("has no place when the browser gives none", () => {
    expect(placeStack("", 0, 0)).toBe("");
  });
});
