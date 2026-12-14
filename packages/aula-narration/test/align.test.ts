import { describe, expect, test } from "vitest";

import { alignWords, type PhonemeTime, roundHalfEven } from "../src/align.ts";

/** One timing per character, 0.1 seconds each. */
const timed = (phones: string): PhonemeTime[] =>
  Array.from(phones).map((phoneme, i) => ({ phoneme, start: i / 10, end: (i + 1) / 10 }));

/** Each word with the spoken phones of its time. */
const covered = (text: string, phones: string, read: string[]): string[] =>
  alignWords(
    text.split(" "),
    timed(phones),
    read.map((word) => Array.from(word)),
  ).map((word) => `${word.text} ${phones.slice(Math.round(word.start * 10), Math.round(word.end * 10))}`);

describe("word times", () => {
  test("words that the speech joins keep their own phones", () => {
    expect(covered("from the text", "frmdətekst", ["from", "di", "tekst"])).toMatchInlineSnapshot(`
      [
        "from frm",
        "the də",
        "text tekst",
      ]
    `);
  });

  test("a spoken phone that no word reads belongs to the word before it", () => {
    expect(covered("one two", "wanxtu", ["wan", "tu"])).toMatchInlineSnapshot(`
      [
        "one wanx",
        "two tu",
      ]
    `);
  });

  test("a word with no spoken phone starts where the word before it ends", () => {
    expect(alignWords(["a", "—", "b"], timed("ab"), [["a"], [], ["b"]])).toMatchInlineSnapshot(`
      [
        {
          "end": 0.1,
          "start": 0,
          "text": "a",
        },
        {
          "end": 0.1,
          "start": 0.1,
          "text": "—",
        },
        {
          "end": 0.2,
          "start": 0.1,
          "text": "b",
        },
      ]
    `);
  });

  test("roundHalfEven rounds halves to the even neighbour", () => {
    expect([2.4, 2.5, 2.6, 3.5, -2.5, -1.5].map(roundHalfEven)).toEqual([2, 2, 3, 4, -2, -2]);
  });

  test("each word needs its reading", () => {
    expect(() => alignWords(["one", "two"], timed("a"), [["a"]])).toThrowErrorMatchingInlineSnapshot(
      `[Error: 2 words but 1 readings]`,
    );
  });
});
