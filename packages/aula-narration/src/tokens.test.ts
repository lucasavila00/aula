import { describe, expect, test } from "vitest";

import { pauseAfter, splitPhonemes, tokenBatches, tokenEdges, trimSpan } from "./tokens.ts";

// The phonemizer's newline is not in the vocabulary: the batches have one space there.
const phonemize = async (text: string): Promise<string> => text.replace("|", "\n");

describe("the token path", () => {
  test("phonemes split at sentences first, into balanced batches", () => {
    const sentence = `${"a".repeat(300)}.`;
    const batches = splitPhonemes(`${sentence} ${sentence} ${sentence}`, 700);
    expect(batches.map((batch) => batch.length)).toMatchInlineSnapshot(`
      [
        603,
        301,
      ]
    `);
  });

  test("a long word is sliced, not dropped", () => {
    expect(splitPhonemes("x".repeat(25), 10)).toMatchInlineSnapshot(`
      [
        "xxxxxxxxxx",
        "xxxxxxxxxx",
        "xxxxx",
      ]
    `);
  });

  test("the pause after a batch follows its last mark", () => {
    expect(["ab.", "ab, ", "ab"].map(pauseAfter)).toMatchInlineSnapshot(`
      [
        0.25,
        0.1,
        0,
      ]
    `);
  });

  test("token batches are the phoneme batches, with their ids", async () => {
    const vocab = new Map(["a", "b", " ", ".", ","].map((symbol, id) => [symbol, id + 1]));
    expect(await tokenBatches(vocab, phonemize, "ab,|ba.")).toEqual([
      { phonemes: "ab, ba.", ids: [1, 2, 5, 3, 2, 1, 4] },
    ]);
    expect(await tokenBatches(vocab, phonemize, "")).toEqual([]);
  });

  test("token edges spread the frames over the samples", () => {
    expect(tokenEdges([1, 2, 1], 400)).toMatchInlineSnapshot(`
      [
        0,
        100,
        300,
        400,
      ]
    `);
  });

  test("trimming keeps the loud part", () => {
    const audio = new Float32Array(20_000);
    audio.fill(0.5, 8_000, 12_000);
    expect(trimSpan(audio)).toMatchInlineSnapshot(`
      [
        7168,
        13312,
      ]
    `);
  });
});
