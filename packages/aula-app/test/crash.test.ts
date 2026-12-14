import { describe, expect, it } from "vitest";

import type { StackFrame } from "@beff/aula-core/run";

import { crashOf, ForeignError, placeStack, workerCrash } from "../src/crash.ts";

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

  it("writes each cause after the message, in order, with the stack of the deepest cause", () => {
    const first = new ForeignError("called `Result::unwrap_throw()` on an `Err` value", placeStack("wasm.js", 5, 2));
    const middle = new Error("thread pool start failed: called `Result::unwrap_throw()` on an `Err` value", {
      cause: first,
    });
    const error = new Error("phonon/zoey: runtime load failed: thread pool start failed", { cause: middle });
    error.stack = placeStack("top.ts", 1, 1);
    expect(crashOf(error, frames)).toEqual({
      message: [
        "phonon/zoey: runtime load failed: thread pool start failed",
        "caused by: thread pool start failed: called `Result::unwrap_throw()` on an `Err` value",
        "caused by: called `Result::unwrap_throw()` on an `Err` value",
      ].join("\n"),
      place: "wasm.js:5:2",
      stack: ["at wasm.js:5:2"],
    });
  });

  it("writes a cause that is not an Error as text, and stops at a cause seen before", () => {
    const error = new Error("outer", { cause: "the disk is full" });
    error.stack = placeStack("a.ts", 2, 3);
    expect(crashOf(error, frames)).toEqual({
      message: "outer\ncaused by: the disk is full",
      place: "a.ts:2:3",
      stack: ["at a.ts:2:3"],
    });
    const loop = new Error("again");
    loop.cause = loop;
    loop.stack = "";
    expect(crashOf(loop, frames).message).toBe("again");
  });

  it("has no place when the browser gives none", () => {
    expect(placeStack("", 0, 0)).toBe("");
  });
});

describe("workerCrash", () => {
  it("gives the page the message with its causes and the stack of the deepest cause", () => {
    const error = new Error("the task failed", { cause: new ForeignError("boom", placeStack("w.js", 4, 4)) });
    expect(workerCrash(error, frames)).toEqual({
      message: "the task failed\ncaused by: boom",
      stack: "    at w.js:4:4",
    });
  });
});
