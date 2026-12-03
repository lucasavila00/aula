import { describe, expect, test } from "vitest";

import { alignWords, type PhonemeTime, tokens } from "./align.ts";

/** One timing per character, 0.1 seconds each. */
const timed = (phones: string): PhonemeTime[] =>
  Array.from(phones).map((phoneme, i) => ({ phoneme, start: i / 10, end: (i + 1) / 10 }));

/** Each word with the spoken phones of its time. */
const covered = (text: string, phones: string, read: string[]): string[] =>
  alignWords(
    text,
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
    expect(alignWords("a — b", timed("ab"), [["a"], [], ["b"]])).toMatchInlineSnapshot(`
      [
        {
          "char": 0,
          "end": 0.1,
          "start": 0,
          "text": "a",
        },
        {
          "char": 2,
          "end": 0.1,
          "start": 0.1,
          "text": "—",
        },
        {
          "char": 4,
          "end": 0.2,
          "start": 0.1,
          "text": "b",
        },
      ]
    `);
  });

  test("each word needs its reading", () => {
    expect(() => alignWords("one two", timed("a"), [["a"]])).toThrowErrorMatchingInlineSnapshot(
      `[Error: 2 words but 1 readings]`,
    );
  });
});

test("misaki's inline form is a part of one word, also with spaces in its phonemes", () => {
  expect(tokens("The file is 4 [GB](/ɡˈɪɡə bˌIts/). Then  x")).toEqual([
    { text: "The", char: 0 },
    { text: "file", char: 4 },
    { text: "is", char: 9 },
    { text: "4", char: 12 },
    { text: "[GB](/ɡˈɪɡə bˌIts/).", char: 14 },
    { text: "Then", char: 35 },
    { text: "x", char: 41 },
  ]);
  expect(tokens("[a b](/c d/)").map((t) => t.text)).toEqual(["[a", "b](/c", "d/)"]);
});
