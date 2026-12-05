import { describe, expect, test } from "vitest";

import { Problems } from "./diagnostics.ts";
import { requireMatchingAulaVersion } from "./aula-version.ts";

expect.addSnapshotSerializer({
  test: (value: unknown) => value instanceof Problems,
  serialize: (value: Problems, config, indentation, depth, refs, printer) =>
    printer(value.diagnostics, config, indentation, depth, refs),
});

describe("requireMatchingAulaVersion", () => {
  test("matching versions pass", () => {
    expect(() => requireMatchingAulaVersion("0.8.0", "0.8.0")).not.toThrow();
  });

  test("mismatching versions name both and say to align them", () => {
    expect(() => requireMatchingAulaVersion("0.8.0", "0.1.1")).toThrowErrorMatchingInlineSnapshot(`
      [
        {
          "hint": "align the versions: install the same version of @beff/aula and @beff/aula-cli",
          "message": "the CLI's @beff/aula is 0.8.0, but the project has @beff/aula 0.1.1",
          "related": [],
          "severity": "error",
          "stack": [],
        },
      ]
    `);
  });
});
