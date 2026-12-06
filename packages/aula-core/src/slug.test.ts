// The chapter slug of a heading: the same rule for the loader names and for load errors.
import { expect, test } from "vitest";

import { slugOf } from "./run.ts";

test("the slug drops marks and joins words with a dash", () => {
  expect(slugOf("Café résumé!")).toBe("cafe-resume");
  expect(slugOf("  Who Absorbs the Loss?  ")).toBe("who-absorbs-the-loss");
  expect(slugOf("---")).toBe("");
});

test("a chapter id is the number and the slug of the heading", () => {
  // The same form as `chapterNames` and as the load-error name in `node.ts`.
  const headings = ["Café résumé!", "Who Absorbs the Loss?"];
  expect(headings.map((heading, i) => `${String(i + 1).padStart(2, "0")}-${slugOf(heading)}`)).toEqual([
    "01-cafe-resume",
    "02-who-absorbs-the-loss",
  ]);
});
