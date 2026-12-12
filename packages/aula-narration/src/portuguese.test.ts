// Brazilian Portuguese tokens, through the engine: eSpeak NG `pt-br` and misaki 0.9.4
// `EspeakG2P`. `portuguese-probes.json` is the output of Python misaki 0.9.4 with Kokoro's token
// table (aula-voice `listen/probe-tokens-pt-br.json`).
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { britishPhonemizer, portuguesePhonemizer } from "./phonemize.ts";
import { tokenBatches, type TokenBatch } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

interface Fixture {
  probes: { text: string; batches: TokenBatch[] }[];
}

const fixture: Fixture = JSON.parse(readFileSync(new URL("./portuguese-probes.json", import.meta.url), "utf8"));
const phonemize = portuguesePhonemizer(new Set(KOKORO_VOCAB.keys()));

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

test("a pt-BR read leaves the British eSpeak voice as it was", async () => {
  const vocab = new Set(KOKORO_VOCAB.keys());
  const word = "Kolmogorov"; // no dictionary has it: eSpeak NG reads it
  const before = await britishPhonemizer(vocab)(word);
  await tokenBatches(KOKORO_VOCAB, phonemize, "coração");
  // A new phonemizer: the first one's cache would answer without reading again.
  expect(await britishPhonemizer(vocab)(word)).toBe(before);
});
