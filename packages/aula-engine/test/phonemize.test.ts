// The English G2P in the WebAssembly of the engine against the Python model: the texts of
// crates/aula-voice-g2p/tests/data/neural_en.tsv. The Rust test reads all of them with the model
// alone. `phonemize` first says numbers, file names and the words of aula's lexicon in its own way
// (`lexicon::say`), so the texts with those are not here.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { phonemize } from "../src/text.ts";
import { pageEngine } from "./page-engine.ts";

const TEXTS = new URL("../../../crates/aula-voice-g2p/tests/data/neural_en.tsv", import.meta.url);

/** A text that the engine changes before the model: a digit, a power, a file name or a word of the
 * lexicon, or a text with no letter, which the model does not read. */
const CHANGED = /[\d²³]|\w\.\w|\bjson\b|^\P{L}*$/u;

test("the engine gives the phonemes of the Python model", { timeout: 120_000 }, async () => {
  const bag = await pageEngine();
  const rows = readFileSync(TEXTS, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t"))
    .filter(([text = ""]) => !CHANGED.test(text));
  expect(rows.length).toBe(1098);
  expect(rows.map(([text = ""]) => [text, phonemize(bag, text, {})])).toEqual(rows.map((row) => row.slice(0, 2)));
});

test("phonemize reads empty and whitespace-only text as nothing", async () => {
  const bag = await pageEngine();
  expect(["", " ", "\n\t "].map((text) => phonemize(bag, text, {}))).toEqual(["", "", ""]);
});
