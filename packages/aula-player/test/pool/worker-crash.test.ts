import { describe, expect, it } from "vitest";

import { diagnosticCrash } from "../../src/pool/worker-crash.ts";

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
