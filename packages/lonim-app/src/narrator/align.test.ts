import { describe, expect, test } from "vitest";

import { spokenWords, type Timing, wordTimes } from "./align.ts";

/** One timing per character, `step` seconds each (test_align.py's `timed`). */
const timed = (phonemes: string, step = 0.1): Timing[] =>
  Array.from(phonemes).map((phoneme, i) => ({ phoneme, start: i * step, end: (i + 1) * step }));

/** The spoken counts of each source word under `phonemize`. */
const counts = (text: string, phonemize: (word: string) => string): number[] =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => phonemize(word).split(/\s+/).filter(Boolean).length);

describe("word times, the rules of align.py", () => {
  test("spoken words split on spaces", () => {
    expect(spokenWords(timed("ab cd, ef."))).toHaveLength(3);
  });

  test("a source word that spans several spoken words", () => {
    const phonemes: Record<string, string> = { covered: "kv", $250000: "dl tu fi tz", per: "pr" };
    const text = "covered $250000 per";
    const result = wordTimes(
      text,
      timed("kv dl tu fi tz pr"),
      counts(text, (w) => phonemes[w] ?? ""),
    );
    expect(result.map((w) => w.text)).toEqual(["covered", "$250000", "per"]);
    expect(result[1]?.char).toBe(8);
    expect(result[1]?.start).toBeCloseTo(0.3);
    expect(result[1]?.end).toBeCloseTo(1.4);
    expect(result[2]?.start).toBeCloseTo(1.5);
  });

  test("a count mismatch spreads the words proportionally", () => {
    const result = wordTimes("one two", timed("a b c"), [1, 1]);
    expect(result).toHaveLength(2);
    expect(result[0]?.end ?? 0).toBeLessThanOrEqual(result[1]?.start ?? 0);
  });

  test("no timings is an error", () => {
    expect(() => wordTimes("one", [], [1])).toThrow(/no phoneme timings/);
  });
});
