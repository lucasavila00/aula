// Brazilian Portuguese tokens, through the engine: eSpeak NG `pt-br` and misaki 0.9.4
// `EspeakG2P`. `portuguese-probes.json` is the output of Python misaki 0.9.4 with Kokoro's token
// table (aula-voice `listen/probe-tokens-pt-br.json`).
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { britishPhonemizer, portuguesePhonemizer } from "../src/phonemize.ts";
import { tokenBatches, type TokenBatch } from "../src/tokens.ts";
import { KOKORO_VOCAB } from "../src/vocab.ts";

interface Fixture {
  probes: { text: string; batches: TokenBatch[] }[];
}

const fixture: Fixture = JSON.parse(readFileSync(new URL("portuguese-probes.json", import.meta.url), "utf8"));
const phonemize = portuguesePhonemizer(new Set(KOKORO_VOCAB.keys()), {});

test("the nine probes give the tokens of Kokoro's pt-br front end", async () => {
  expect(fixture.probes).toHaveLength(9);
  for (const { text, batches } of fixture.probes) {
    expect(await tokenBatches(KOKORO_VOCAB, phonemize, text)).toEqual(batches);
  }
});

test("coração keeps its nasal vowel and its tap", async () => {
  expect(await tokenBatches(KOKORO_VOCAB, phonemize, "coração")).toEqual([
    { phonemes: "kˌoɾasˈɐ̃ʊ̃", ids: [53, 157, 57, 125, 43, 61, 156, 70, 17, 135, 17] },
  ]);
});

test("the Portuguese rules of the lexicon are said as words, then read by eSpeak NG", async () => {
  // Each form phonemizes exactly as its words do: the rule runs before eSpeak NG (`apply_pt`
  // of crates/aula-engine/src/lexicon.rs, tested there as text).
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

test("eSpeak NG reads the plain numbers: 3,5 is three and a half, 2024 is its words", async () => {
  expect(await phonemize("3,5")).toBe("trˈes,sˈiŋkʊ");
  expect(await phonemize("2024")).toBe("dˈoɪz mˈiʊ i vˈiŋʧyikwˈatrʊ");
  // `1.024` as written: eSpeak NG reads the dot as a mark, so it says "um zero vinte e
  // quatro", not "mil e vinte e quatro" (verified #1429; no rule reads it yet).
  expect(await phonemize("1.024")).toBe("ˈũŋ.zˈɛɾʊ vˈiŋʧyikwˈatrʊ");
});

test("a word of the project lexicon is read with its Portuguese say", async () => {
  const withLexicon = portuguesePhonemizer(new Set(KOKORO_VOCAB.keys()), { Docker: { say: "dóquer" } });
  expect(await withLexicon("o Docker roda")).toContain("dˈɔkɛr");
  expect(await withLexicon("o Docker roda")).not.toBe(await phonemize("o Docker roda"));
});

test("a pt-BR read leaves the British eSpeak voice as it was", async () => {
  const vocab = new Set(KOKORO_VOCAB.keys());
  const word = "Kolmogorov"; // a name that the dictionaries do not have: eSpeak NG reads it
  await tokenBatches(KOKORO_VOCAB, phonemize, "coração");
  // A fresh British read, after the pt-BR calls above: the literal is a British-only read.
  expect(await britishPhonemizer(vocab, {})(word)).toBe("kˈɒlməɡˌɔːɹɒv");
});
