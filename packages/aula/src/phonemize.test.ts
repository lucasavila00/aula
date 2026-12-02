// The engine's phonemize (misaki in Rust, with the eSpeak NG component plugged in) against Python
// misaki 0.9.4: the fixtures of crates/aula-g2p/tests/data, the 96 cues of aula-voice and 400 fuzz
// texts. The Rust test checks misaki with eSpeak's recorded output; here eSpeak NG runs too.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { loadEngine } from "./load.ts";
import { phonemize } from "./text.ts";

const FIXTURES = new URL("../../../crates/aula-g2p/tests/data/misaki.jsonl", import.meta.url);

interface Row {
  text: string;
  phonemes: string;
}

test("phonemize gives Python misaki's phonemes, byte for byte", { timeout: 120_000 }, async () => {
  await loadEngine();
  const rows = readFileSync(FIXTURES, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const row: Row = JSON.parse(line);
      return row;
    });
  expect(rows.length).toBe(496);
  // No fixture text makes misaki raise an error.
  const different = rows.flatMap((row) => {
    const got = phonemize(row.text);
    return got === row.phonemes ? [] : [{ text: row.text, want: row.phonemes, got }];
  });
  expect(different).toEqual([]);
});

test("phonemize reads empty and whitespace-only text as nothing", async () => {
  await loadEngine();
  expect(["", " ", "\n\t "].map((text) => phonemize(text))).toEqual(["", "", ""]);
});
