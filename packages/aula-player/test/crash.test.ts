import { describe, expect, it } from "vitest";

import { crashOf, ForeignError, placeStack, workerCrash } from "../src/crash.ts";

describe("crashOf", () => {
  it("gives the message and each line of the stack, as the browser wrote it", () => {
    const error = new ForeignError(
      "the narrator stopped: boom",
      `${placeStack("a.ts", 3, 7)}\n${placeStack("b.ts", 9, 1)}`,
    );
    expect(crashOf(error)).toEqual({ message: "the narrator stopped: boom", stack: ["at a.ts:3:7", "at b.ts:9:1"] });
  });

  it("leaves out the message at the head of a V8 stack", () => {
    const error = new TypeError("x is not a function");
    error.stack = "TypeError: x is not a function\n    at draw (https://a.test/app.js:1:2)";
    expect(crashOf(error)).toEqual({
      message: "TypeError: x is not a function",
      stack: ["at draw (https://a.test/app.js:1:2)"],
    });
  });

  it("names an error that is not a plain Error", () => {
    const error = new TypeError("x is not a function");
    error.stack = "";
    expect(crashOf(error)).toEqual({ message: "TypeError: x is not a function", stack: [] });
  });

  it("shows a thrown value that is not an Error as text", () => {
    expect(crashOf("lost")).toEqual({ message: "lost", stack: [] });
  });

  it("writes each cause after the message, in order, with the stack of the deepest cause", () => {
    const first = new ForeignError("called `Result::unwrap_throw()` on an `Err` value", placeStack("wasm.js", 5, 2));
    const middle = new Error("thread pool start failed: called `Result::unwrap_throw()` on an `Err` value", {
      cause: first,
    });
    const error = new Error("phonon/zoey: runtime load failed: thread pool start failed", { cause: middle });
    error.stack = placeStack("top.ts", 1, 1);
    expect(crashOf(error)).toEqual({
      message: [
        "phonon/zoey: runtime load failed: thread pool start failed",
        "caused by: thread pool start failed: called `Result::unwrap_throw()` on an `Err` value",
        "caused by: called `Result::unwrap_throw()` on an `Err` value",
      ].join("\n"),
      stack: ["at wasm.js:5:2"],
    });
  });

  it("writes a cause that is not an Error as text, and stops at a cause seen before", () => {
    const error = new Error("outer", { cause: "the disk is full" });
    error.stack = placeStack("a.ts", 2, 3);
    expect(crashOf(error)).toEqual({ message: "outer\ncaused by: the disk is full", stack: ["at a.ts:2:3"] });
    const loop = new Error("again");
    loop.cause = loop;
    loop.stack = "";
    expect(crashOf(loop).message).toBe("again");
  });

  it("has no place when the browser gives none", () => {
    expect(placeStack("", 0, 0)).toBe("");
  });
});

describe("workerCrash", () => {
  it("gives the page the message with its causes and the stack of the deepest cause", () => {
    const error = new Error("the task failed", { cause: new ForeignError("boom", placeStack("w.js", 4, 4)) });
    expect(workerCrash(error)).toEqual({ message: "the task failed\ncaused by: boom", stack: "    at w.js:4:4" });
  });
});
