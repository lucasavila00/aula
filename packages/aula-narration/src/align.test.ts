import { describe, expect, test } from "vitest";

import { spokenWords, type PhonemeTime, wordTimes } from "./align.ts";

/** One timing per character, `step` seconds each. */
const timed = (phonemes: string, step = 0.1): PhonemeTime[] =>
  Array.from(phonemes).map((phoneme, i) => ({ phoneme, start: i * step, end: (i + 1) * step }));

/** The spoken counts of each source word under `phonemize`. */
const counts = (text: string, phonemize: (word: string) => string): number[] =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => phonemize(word).split(/\s+/).filter(Boolean).length);

describe("word times", () => {
  test("spoken words split on spaces", () => {
    expect(spokenWords(timed("ab cd, ef."))).toMatchInlineSnapshot(`
      [
        [
          0,
          0.2,
        ],
        [
          0.30000000000000004,
          0.6000000000000001,
        ],
        [
          0.7000000000000001,
          1,
        ],
      ]
    `);
  });

  test("a source word that spans several spoken words", () => {
    const phonemes: Record<string, string> = { covered: "kv", $250000: "dl tu fi tz", per: "pr" };
    const text = "covered $250000 per";
    const counted = counts(text, (w) => phonemes[w] ?? "");
    expect(wordTimes(text, timed("kv dl tu fi tz pr"), counted)).toMatchInlineSnapshot(`
      [
        {
          "char": 0,
          "end": 0.2,
          "start": 0,
          "text": "covered",
        },
        {
          "char": 8,
          "end": 1.4,
          "start": 0.3,
          "text": "$250000",
        },
        {
          "char": 16,
          "end": 1.7,
          "start": 1.5,
          "text": "per",
        },
      ]
    `);
  });

  test("a count mismatch spreads the words proportionally", () => {
    expect(wordTimes("one two", timed("a b c"), [1, 1])).toMatchInlineSnapshot(`
      [
        {
          "char": 0,
          "end": 0.3,
          "start": 0,
          "text": "one",
        },
        {
          "char": 4,
          "end": 0.5,
          "start": 0.4,
          "text": "two",
        },
      ]
    `);
  });

  test("no timings is an error", () => {
    expect(() => wordTimes("one", [], [1])).toThrowErrorMatchingInlineSnapshot(
      `[Error: Kokoro returned no phoneme timings]`,
    );
  });
});
