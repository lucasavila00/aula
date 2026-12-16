// The engine's misaki (misaki in Rust, with the eSpeak NG component plugged in) against Python
// misaki 0.9.4: the fixtures of crates/aula-voice-g2p/tests/data, the 96 cues of aula-voice and 400 fuzz
// texts. The Rust test checks misaki with eSpeak's recorded output; here eSpeak NG runs too.
// `phonemize` is aula's pronunciation lexicon, then this same misaki: the lexicon changes the words
// that it lists, so the parity test reads misaki alone (`engine.misaki`).
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import { expect, test } from "vitest";

import { type EngineClient, engineClient, initG2p } from "../src/load.ts";
import { compileEngine } from "../src/capability.ts";
import { phonemize } from "../src/text.ts";

const FIXTURES = new URL("../../../crates/aula-voice-g2p/tests/data/misaki.jsonl", import.meta.url);

/** A new engine client, with the G2P data. */
async function nodeEngine(): Promise<EngineClient> {
  const client = await engineClient(await compileEngine((url) => readFile(url)));
  await initG2p(client);
  return client;
}

interface Row {
  text: string;
  phonemes: string;
}

test("the engine's misaki gives Python misaki's phonemes, byte for byte", { timeout: 120_000 }, async () => {
  const { engine } = await nodeEngine();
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
    const got = engine.misaki(row.text);
    return got === row.phonemes ? [] : [{ text: row.text, want: row.phonemes, got }];
  });
  expect(different).toEqual([]);
});

test("phonemize reads empty and whitespace-only text as nothing", async () => {
  const engine = await nodeEngine();
  expect(["", " ", "\n\t "].map((text) => phonemize(engine, text, {}))).toEqual(["", "", ""]);
});
