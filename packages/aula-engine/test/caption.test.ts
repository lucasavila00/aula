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
  words: words.map((at, i) => ({ text: `w${String(i)}`, ...(at == null ? {} : { start: time(at) }) })),
});

const blocks = [block(1, 2, [1, 1.5]), block(3, 4, [3, 3.25, 3.5])];

test("the block at a second, and its last word that started", () => {
  expect(captionAt(blocks, 1)).toEqual({ block: 0, word: 0 });
  expect(captionAt(blocks, 1.75)).toEqual({ block: 0, word: 1 });
  expect(captionAt(blocks, 3.3)).toEqual({ block: 1, word: 1 });
});

test("no block before, between and at the end of blocks", () => {
  expect([0.5, 2, 2.5, 4].map((s) => captionAt(blocks, s))).toEqual([null, null, null, null]);
});

test("a block with no word times (an estimate) has no word", () => {
  expect(captionAt([block(0, 2, [null, null])], 1)).toEqual({ block: 0, word: -1 });
});
