import { expect, test } from "vitest";

import { sentenceRanges } from "../src/pace.ts";

test("sentence starts that do not fit the cue are an error", () => {
  for (const sentences of [[1], [0, 0], [0, 2], []]) {
    expect(() => sentenceRanges(sentences, 2)).toThrow("do not fit a cue of 2 words");
  }
  expect(sentenceRanges([0, 2], 3)).toEqual([
    [0, 2],
    [2, 3],
  ]);
});
