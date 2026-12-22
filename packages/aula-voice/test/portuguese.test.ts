// Brazilian Portuguese tokens, through the engine: eSpeak NG `pt-br` and misaki 0.9.4
// `EspeakG2P`. `portuguese-probes.json` is the output of Python misaki 0.9.4 with Kokoro's token
// table (aula-voice `listen/probe-tokens-pt-br.json`).
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { textTokens } from "../src/program.ts";
import { pageEngine } from "aula-engine/test";

/** The engine of the tests, as a capability. */
const engineCapabilities = await pageEngine();

interface Fixture {
  probes: { text: string; batches: { phonemes: string; ids: number[] }[] }[];
}

const fixture: Fixture = JSON.parse(readFileSync(new URL("portuguese-probes.json", import.meta.url), "utf8"));
/** The phonemes of `text` that the narrator reads with the video lexicon `lexicon`. */
const reader =
  (lexicon: Parameters<typeof textTokens>[1], language: Parameters<typeof textTokens>[2]) =>
  async (text: string): Promise<string> =>
    (await textTokens(engineCapabilities, lexicon, language)(text)).map((batch) => batch.phonemes).join(" ");
const batchesOf = textTokens(engineCapabilities, {}, "pt-br");
/** The token batches of `text`, with the ids as a plain list. */
const tokenBatches = async (text: string): Promise<{ phonemes: string; ids: number[] }[]> =>
  (await batchesOf(text)).map(({ phonemes, ids }) => ({ phonemes, ids: [...ids] }));
const phonemize = reader({}, "pt-br");

test("the nine probes give the tokens of Kokoro's pt-br front end", async () => {
  await using _run = await videoRun(engineCapabilities);
  expect(fixture.probes).toHaveLength(9);
  for (const { text, batches } of fixture.probes) {
    expect(await tokenBatches(text)).toEqual(batches);
  }
});

test("coração keeps its nasal vowel and its tap", async () => {
  await using _run = await videoRun(engineCapabilities);
  expect(await tokenBatches("coração")).toEqual([
    { phonemes: "kˌoɾasˈɐ̃ʊ̃", ids: [53, 157, 57, 125, 43, 61, 156, 70, 17, 135, 17] },
  ]);
});

test("the Portuguese rules of the lexicon are said as words, then read by eSpeak NG", async () => {
  await using _run = await videoRun(engineCapabilities);
  // Each form phonemizes exactly as its words do: the spoken step runs before eSpeak NG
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

test("the spoken step writes the numbers as words before eSpeak NG: 3,5 and 1.024 are not read digit by digit", async () => {
  await using _run = await videoRun(engineCapabilities);
  // crates/aula-voice-g2p/src/spoken/pt.rs (#1541): no digit gets to eSpeak NG.
  expect(await phonemize("3,5")).toBe(await phonemize("três vírgula cinco"));
  expect(await phonemize("1.024")).toBe(await phonemize("mil e vinte e quatro"));
  expect(await phonemize("2024")).toBe(await phonemize("dois mil e vinte e quatro"));
});

test("a word of the project lexicon is read with its Portuguese say", async () => {
  await using _run = await videoRun(engineCapabilities);
  const withLexicon = reader({ Docker: { say: "dóquer" } }, "pt-br");
  expect(await withLexicon("o Docker roda")).toContain("dˈɔkɛr");
  expect(await withLexicon("o Docker roda")).not.toBe(await phonemize("o Docker roda"));
});

test("a pt-BR read leaves the British eSpeak voice as it was", async () => {
  await using _run = await videoRun(engineCapabilities);
  const word = "Kolmogorov"; // a name that the dictionaries do not have: eSpeak NG reads it
  await tokenBatches("coração");
  // A fresh British read, after the pt-BR calls above: the literal is a British-only read.
  expect(await reader({}, "en")(word)).toBe("kˈɒlməɡˌɔːɹɒv");
});
