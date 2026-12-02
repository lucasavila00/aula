import { describe, expect, test } from "vitest";

import {
  pauseAfter,
  SAMPLE_RATE,
  speak,
  splitPhonemes,
  styleFor,
  tokenBatches,
  tokenEdges,
  trimSpan,
  type Voice,
} from "./kokoro.ts";

// The phonemizer's newline is not in the vocabulary: the batches have one space there.
const phonemize = async (text: string): Promise<string> => text.replace("|", "\n");

describe("kokoro", () => {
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

  test("token batches are the batches of speak, with their ids", async () => {
    const vocab = new Map(["a", "b", " ", ".", ","].map((symbol, id) => [symbol, id + 1]));
    expect(await tokenBatches(vocab, phonemize, "ab,|ba.")).toEqual([
      { phonemes: "ab, ba.", ids: [1, 2, 5, 3, 2, 1, 4] },
    ]);
    expect(await tokenBatches(vocab, phonemize, "")).toEqual([]);
  });

  test("n phonemes use style row n - 1", () => {
    const styles = Float32Array.from({ length: 3 * 256 }, (_, i) => Math.floor(i / 256));
    expect([styleFor(styles, 2)[0], styleFor(styles, 9)[0]]).toMatchInlineSnapshot(`
      [
        1,
        2,
      ]
    `);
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

  test("speak times each word from the model's durations", async () => {
    const voice: Voice = {
      vocab: new Map([...["a", "b", " ", "."].entries()].map(([i, p]) => [p, i + 1])),
      styles: new Float32Array(512 * 256),
    };
    const words: Record<string, string> = { one: "aa", two: "bb." };
    const seen: number[][] = [];
    const speech = await speak(
      voice,
      (ids) => {
        seen.push([...ids]);
        // Every token lasts one frame of 0.1 s, all loud.
        return Promise.resolve({
          audio: new Float32Array(ids.length * SAMPLE_RATE * 0.1).fill(0.3),
          durations: ids.map(() => 1),
        });
      },
      (text) =>
        Promise.resolve(
          text
            .split(" ")
            .map((w) => words[w] ?? "")
            .join(" "),
        ),
      "one two",
      1,
    );
    expect({ seen, samples: speech.samples.length, words: speech.words }).toMatchInlineSnapshot(`
      {
        "samples": 19200,
        "seen": [
          [
            0,
            1,
            1,
            3,
            2,
            2,
            4,
            0,
          ],
        ],
        "words": [
          {
            "char": 0,
            "end": 0.3,
            "start": 0.1,
            "text": "one",
          },
          {
            "char": 4,
            "end": 0.6,
            "start": 0.4,
            "text": "two",
          },
        ],
      }
    `);
  });
});
