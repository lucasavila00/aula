// Brazilian Portuguese tokens, through the engine: the spoken step, then the neural G2P of aula-voice.
// The texts of crates/aula-voice-g2p/tests/data/neural_pt.tsv are from the Python model of the G2P: the
// Rust test reads all of them with the model alone. The engine first says numbers, symbols and file names
// as words, so the texts with those are not here.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { textTokens } from "../src/program.ts";
import { pageEngine } from "aula-engine/test";

/** The engine of the tests, as a capability. */
const engineCapabilities = await pageEngine();

/** The phonemes of `text` that the narrator reads with the video lexicon `lexicon`. */
const reader =
  (lexicon: Parameters<typeof textTokens>[1], language: Parameters<typeof textTokens>[2]) =>
  async (text: string): Promise<string> =>
    (await textTokens(engineCapabilities, lexicon, language)(text)).map((batch) => batch.phonemes).join(" ");
const phonemize = reader({}, "pt-br");

const TEXTS = new URL("../../../crates/aula-voice-g2p/tests/data/neural_pt.tsv", import.meta.url);

/** A text that the engine changes before the model: a digit, a power, a symbol or a file name, or a text with
 * no letter, which the model does not read. */
const CHANGED = /[\d²³/]|\w\.\w|^\P{L}*$/u;

test("the engine gives the phonemes of the Python model", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(engineCapabilities);
  const rows = readFileSync(TEXTS, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.split("\t"))
    .filter(([text = ""]) => !CHANGED.test(text));
  expect(rows.length).toBe(139);
  const read = await Promise.all(rows.map(async ([text = ""]) => [text, await phonemize(text)]));
  expect(read).toEqual(rows.map((row) => row.slice(0, 2)));
});

test("the Portuguese rules of the lexicon are said as words, then read by the G2P", async () => {
  await using _run = await videoRun(engineCapabilities);
  // Each form phonemizes exactly as its words do: the spoken step runs before the G2P
  // (crates/aula-voice-g2p/src/spoken/pt.rs, tested there as text).
  const pairs: [string, string][] = [
    ["em 50 ms", "em 50 milissegundos"],
    ["em 8 GB", "em 8 gigabytes"],
    ["a 25°C", "a 25 graus Celsius"],
    ["em 3 s", "em 3 segundos"],
    ["a 10 km/h", "a 10 quilômetros por hora"],
    ["a => b", "a seta b"],
    ["a != b", "a diferente de b"],
    ["a < b", "a menor que b"],
    ["o # aqui", "o cerquilha aqui"],
    ["∑ de tudo", "soma de tudo"],
    ["x ∈ A", "x pertence a A"],
    ["package.json", "package ponto json"],
    [".ts", "ponto ts"],
    ["x²", "x ao quadrado"],
    ["10⁻³", "10 elevado a menos 3"],
    ["custa R$ 3,5 milhões", "custa 3,5 milhões de reais"],
    ["custa R$ 20", "custa 20 reais"],
    ["em 12%", "em 12 por cento"],
  ];
  for (const [text, words] of pairs) {
    expect(await phonemize(text)).toBe(await phonemize(words));
  }
});

test("the spoken step writes the numbers as words before the G2P: 3,5 and 1.024 are not read digit by digit", async () => {
  await using _run = await videoRun(engineCapabilities);
  // crates/aula-voice-g2p/src/spoken/pt.rs no digit gets to the G2P.
  expect(await phonemize("3,5")).toBe(await phonemize("três vírgula cinco"));
  expect(await phonemize("1.024")).toBe(await phonemize("mil e vinte e quatro"));
  expect(await phonemize("2024")).toBe(await phonemize("dois mil e vinte e quatro"));
});

test("a word of the project lexicon is read with its Portuguese say", async () => {
  await using _run = await videoRun(engineCapabilities);
  const withLexicon = reader({ nginx: { say: "engine xis" } }, "pt-br");
  expect(await withLexicon("o nginx roda")).toBe("ʊ ˈẽʤĩ ʃˈis xˈɔdɐ".normalize("NFD"));
  expect(await withLexicon("o nginx roda")).not.toBe(await phonemize("o nginx roda"));
  // The phonemes of a nasal vowel are the same with the vowel and its tilde in one character or in two.
  for (const form of ["NFC", "NFD"]) {
    const given = reader({ nginx: { phonemes: { aula: "ˈẽʤĩ ʃˈis õ ã ũ".normalize(form) } } }, "pt-br");
    expect(await given("o nginx roda")).toBe("ʊ ˈẽʤĩ ʃˈis õ ã ũ xˈɔdɐ".normalize("NFD"));
  }
});
