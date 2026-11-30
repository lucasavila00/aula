import { describe, expect, test } from "vitest";

import { pauseAfter, SAMPLE_RATE, speak, splitPhonemes, styleFor, tokenEdges, trimSpan, type Voice } from "./kokoro.ts";

describe("kokoro", () => {
  test("phonemes split at sentences first, into balanced batches", () => {
    const sentence = `${"a".repeat(300)}.`;
    const batches = splitPhonemes(`${sentence} ${sentence} ${sentence}`, 700);
    expect(batches).toEqual([`${sentence} ${sentence}`, sentence]);
  });

  test("a long word is sliced, not dropped", () => {
    expect(splitPhonemes("x".repeat(25), 10).join("")).toBe("x".repeat(25));
  });

  test("the pause after a batch follows its last mark", () => {
    expect(pauseAfter("ab.")).toBe(0.25);
    expect(pauseAfter("ab, ")).toBe(0.1);
    expect(pauseAfter("ab")).toBe(0);
  });

  test("n phonemes use style row n - 1", () => {
    const styles = Float32Array.from({ length: 3 * 256 }, (_, i) => Math.floor(i / 256));
    expect(styleFor(styles, 2)[0]).toBe(1);
    expect(styleFor(styles, 9)[0]).toBe(2);
  });

  test("token edges spread the frames over the samples", () => {
    expect(tokenEdges([1, 2, 1], 400)).toEqual([0, 100, 300, 400]);
  });

  test("trimming keeps the loud part", () => {
    const audio = new Float32Array(20_000);
    audio.fill(0.5, 8_000, 12_000);
    const [start, end] = trimSpan(audio);
    expect(start).toBeLessThanOrEqual(8_000);
    expect(start).toBeGreaterThan(5_000);
    expect(end).toBeGreaterThanOrEqual(12_000);
    expect(end).toBeLessThan(15_000);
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
    expect(seen).toEqual([[0, 1, 1, 3, 2, 2, 4, 0]]);
    expect(speech.words.map((w) => [w.text, w.char])).toEqual([
      ["one", 0],
      ["two", 4],
    ]);
    expect(speech.words[0]?.start).toBeCloseTo(0.1);
    expect(speech.words[1]?.start ?? 0).toBeGreaterThan(speech.words[0]?.end ?? 0);
  });
});
