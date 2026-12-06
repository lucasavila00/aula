// The chapter slug of a heading: the same rule for the loader names and for load errors.
import { expect, test } from "vitest";

import { chapterNames, slugOf, TITLE } from "./run.ts";

test("the slug drops marks and joins words with a dash", () => {
  expect(slugOf("Café résumé!")).toBe("cafe-resume");
  expect(slugOf("  Who Absorbs the Loss?  ")).toBe("who-absorbs-the-loss");
  expect(slugOf("---")).toBe("");
});

test("chapter names use the same slug as slugOf", () => {
  const project = {
    chapters: [{ heading: "Café résumé!" }, { heading: "Who Absorbs the Loss?" }],
  };
  expect(chapterNames(project)).toEqual([TITLE, "01-cafe-resume", "02-who-absorbs-the-loss"]);
});
