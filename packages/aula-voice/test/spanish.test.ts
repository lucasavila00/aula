// Spanish tokens, through the engine: eSpeak NG `es-419` and misaki 0.9.4 `EspeakG2P`.
// `spanish-probes.json` is the output of Python phonemizer-fork 3.3.2 (the backend misaki
// 0.9.4 uses) with Kokoro's token table on the pinned espeakng_loader data; misaki itself is
// not installed in the aula-voice env.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import { britishPhonemizer, spanishPhonemizer } from "../src/phonemize.ts";
import { tokenBatches, type TokenBatch } from "../src/tokens.ts";
import { KOKORO_VOCAB } from "../src/vocab.ts";

interface Fixture {
  probes: { text: string; batches: TokenBatch[] }[];
}

const fixture: Fixture = JSON.parse(readFileSync(new URL("spanish-probes.json", import.meta.url), "utf8"));
const phonemize = spanishPhonemizer(new Set(KOKORO_VOCAB.keys()), {});

test("the nine probes give the tokens of Kokoro's es-419 front end", async () => {
  expect(fixture.probes).toHaveLength(9);
  for (const { text, batches } of fixture.probes) {
    expect(await tokenBatches(KOKORO_VOCAB, phonemize, text)).toEqual(batches);
  }
});

test("cielo, zapato and lluvia have no Castilian sounds: /s/ for c and z, /ʝ/ for ll", async () => {
  expect(await tokenBatches(KOKORO_VOCAB, phonemize, "cielo")).toEqual([
    { phonemes: "sjˈelo", ids: [61, 52, 156, 47, 54, 57] },
  ]);
  expect(await tokenBatches(KOKORO_VOCAB, phonemize, "zapato")).toEqual([
    { phonemes: "sapˈato", ids: [61, 43, 58, 156, 43, 62, 57] },
  ]);
  expect(await tokenBatches(KOKORO_VOCAB, phonemize, "lluvia")).toEqual([
    { phonemes: "ʝˈuβja", ids: [103, 156, 63, 75, 52, 43] },
  ]);
});

test("the Spanish rules of the lexicon are said as words, then read by eSpeak NG", async () => {
  // Each form phonemizes exactly as its words do: the rule runs before eSpeak NG (`apply_es`
  // of crates/aula-engine/src/lexicon.rs, tested there as text).
  const pairs: [string, string][] = [
    ["en 50 ms", "en 50 milisegundos"],
    ["en 8 GB", "en 8 gigabytes"],
    ["a 25°C", "a 25 grados Celsius"],
    ["en 3 s", "en 3 segundos"],
    ["a 10 km/h", "a 10 kilómetros por hora"],
    ["a => b", "a flecha b"],
    ["a != b", "a distinto de b"],
    ["a < b", "a menor que b"],
    ["el # aquí", "el numeral aquí"],
    ["∑ de todo", "suma de todo"],
    ["x ∈ A", "x pertenece a A"],
    ["package.json", "package punto json"],
    [".ts", "punto ts"],
    ["x²", "x al cuadrado"],
    ["10⁻³", "10 elevado a menos 3"],
    ["cuesta $ 3,5 millones", "cuesta 3,5 millones de pesos"],
    ["cuesta US$ 20", "cuesta 20 dólares"],
    ["en 12%", "en 12 por ciento"],
  ];
  for (const [text, words] of pairs) {
    expect(await phonemize(text)).toBe(await phonemize(words));
  }
});

test("eSpeak NG reads the plain numbers, with the marks split as misaki's backend splits them", async () => {
  expect(await phonemize("2024")).toBe("dˈos mˈil βAntikwˈatɾo");
  // `3,5` and `1.024` as written: phonemizer-fork cuts the text at every mark, `.` and `,` between
  // digits included, so eSpeak NG reads the pieces apart ("tres, cinco", "uno.cero veinticuatro"),
  // not "tres coma cinco" or "mil veinticuatro" (verified #1418 against phonemizer-fork 3.3.2; no
  // rule reads them yet, as in Portuguese #1429).
  expect(await phonemize("3,5")).toBe("tɾˈes,sˈinko");
  expect(await phonemize("1.024")).toBe("ˈuno.sˈeɾo βˌAntikwˈatɾo");
});

test("a word of the project lexicon is read with its Spanish say", async () => {
  const withLexicon = spanishPhonemizer(new Set(KOKORO_VOCAB.keys()), { Docker: { say: "dóquer" } });
  expect(await withLexicon("el Docker corre")).toContain("dˈokeɾ");
  expect(await withLexicon("el Docker corre")).not.toBe(await phonemize("el Docker corre"));
});

test("an es-419 read leaves the British eSpeak voice as it was", async () => {
  const vocab = new Set(KOKORO_VOCAB.keys());
  const word = "Kolmogorov"; // a name that the dictionaries do not have: eSpeak NG reads it
  await tokenBatches(KOKORO_VOCAB, phonemize, "cielo");
  // A fresh British read, after the es calls above: the literal is a British-only read.
  expect(await britishPhonemizer(vocab, {})(word)).toBe("kˈɒlməɡˌɔːɹɒv");
});
