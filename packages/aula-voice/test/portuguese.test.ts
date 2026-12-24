// Brazilian Portuguese tokens, through the engine: the spoken step, then the neural G2P of aula-voice.
import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { engineCapabilities, engineTokens, pythonTokens, reader } from "./python-texts.ts";

const phonemize = reader({}, "pt-br");

test("the engine gives the voice the tokens of the Python model", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(engineCapabilities);
  const python = pythonTokens("pt-br");
  expect(python.length).toBe(397);
  expect(
    await engineTokens(
      "pt-br",
      python.map(({ text }) => text),
    ),
  ).toEqual(python);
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
    [".ts", "ponto T S"],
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
