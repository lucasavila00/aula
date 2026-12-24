import { expect, test } from "vitest";

import { captionAt } from "../src/caption.ts";
import type { CaptionBlock } from "../src/index.ts";

const time = (seconds: number) => ({ sample: seconds * 100, seconds });

/** A block from `start` to `end` with a word at each of `words` (null: no start, an estimate). */
const block = (start: number, end: number, words: readonly (number | null | undefined)[]): CaptionBlock => ({
  start: time(start),
  end: time(end),
  from: start * 60,
  to: end * 60,
  lines: [words.map((_, i) => `w${String(i)}`).join(" ")],
  shape: new Int32Array(),
  words: words.map((at, i) => ({ text: `w${String(i)}`, ...(at == null ? {} : { start: time(at) }) })),
});

test("a block with no word times (an estimate) has no word", () => {
  expect(captionAt([block(0, 2, [null, null])], 1)).toEqual({ block: 0, word: -1 });
});
