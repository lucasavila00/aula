import { describe, expect, it } from "vitest";

import { CrashError, crashOf, diagnosticCrash, ForeignError, placeStack, placeText } from "../src/crash.ts";

describe("crashOf", () => {
  it("gives the message, the place that the browser gave and each line of the stack", () => {
    const error = new ForeignError(
      "the narrator stopped: boom",
      `${placeStack("a.ts", 3, 7)}\n${placeStack("b.ts", 9, 1)}`,
    );
    expect(crashOf(error, placeText("a.ts", 3, 7))).toEqual({
      message: "the narrator stopped: boom",
      place: "a.ts:3:7",
      stack: ["at a.ts:3:7", "at b.ts:9:1"],
    });
  });

  it("leaves out the message at the head of a V8 stack", () => {
    const error = new TypeError("x is not a function");
    error.stack = "TypeError: x is not a function\n    at draw (https://a.test/app.js:1:2)";
    expect(crashOf(error, null)).toEqual({
      message: "TypeError: x is not a function",
      place: null,
      stack: ["at draw (https://a.test/app.js:1:2)"],
    });
  });

  it("shows a thrown value that is not an Error as text", () => {
    expect(crashOf("lost", null)).toEqual({ message: "lost", place: null, stack: [] });
  });

  it("writes each cause after the message, in order, with the stack of the deepest cause", () => {
    const first = new ForeignError("called `Result::unwrap_throw()` on an `Err` value", placeStack("wasm.js", 5, 2));
    const middle = new Error("thread pool start failed: called `Result::unwrap_throw()` on an `Err` value", {
      cause: first,
    });
    const error = new Error("phonon/zoey: runtime load failed: thread pool start failed", { cause: middle });
    error.stack = placeStack("top.ts", 1, 1);
    expect(crashOf(error, null)).toEqual({
      message: [
        "phonon/zoey: runtime load failed: thread pool start failed",
        "caused by: thread pool start failed: called `Result::unwrap_throw()` on an `Err` value",
        "caused by: called `Result::unwrap_throw()` on an `Err` value",
      ].join("\n"),
      place: null,
      stack: ["at wasm.js:5:2"],
    });
  });

  it("writes a cause that is not an Error as text, and stops at a cause seen before", () => {
    const error = new Error("outer", { cause: "the disk is full" });
    error.stack = placeStack("a.ts", 2, 3);
    expect(crashOf(error, null).message).toBe("outer\ncaused by: the disk is full");
    const loop = new Error("again");
    loop.cause = loop;
    loop.stack = "";
    expect(crashOf(loop, null).message).toBe("again");
  });

  it("gives the crash of a worker as the worker described it", () => {
    const crash = { message: "boom", place: "w.js:4:4", stack: ["at w.js:4:4"] };
    expect(crashOf(new CrashError(crash), null)).toEqual(crash);
  });

  it("has no place when the browser gives none", () => {
    expect(placeStack("", 0, 0)).toBe("");
    expect(placeText("", 0, 0)).toBeNull();
  });
});

describe("diagnosticCrash", () => {
  it("has the place of the diagnostic, and the place and the frames under it as the stack", () => {
    expect(
      diagnosticCrash({
        severity: "error",
        code: "type-error",
        message: "x is not a function\ncaused by: boom",
        location: { file: "https://a.test/build.js", line: 3, col: 9 },
        stack: [
          { function: "run", location: { file: "https://a.test/build.js", line: 10, col: 2 } },
          { function: "", location: { file: "https://a.test/pool.js", line: 1, col: 1 } },
        ],
        related: [],
      }),
    ).toEqual({
      message: "x is not a function\ncaused by: boom",
      place: "https://a.test/build.js:3:9",
      stack: [
        "at https://a.test/build.js:3:9",
        "at run (https://a.test/build.js:10:2)",
        "at https://a.test/pool.js:1:1",
      ],
    });
  });
});
