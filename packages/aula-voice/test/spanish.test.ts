// Spanish tokens, through the engine: eSpeak NG `es-419` and misaki 0.9.4 `EspeakG2P`.
// `spanish-probes.json` is the output of Python phonemizer-fork 3.3.2 (the backend misaki
// 0.9.4 uses) with Kokoro's token table on the pinned espeakng_loader data; misaki itself is
// not installed in the aula-voice env.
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

const fixture: Fixture = JSON.parse(readFileSync(new URL("spanish-probes.json", import.meta.url), "utf8"));
/** The phonemes of `text` that the narrator reads with the video lexicon `lexicon`. */
const reader =
  (lexicon: Parameters<typeof textTokens>[1], language: Parameters<typeof textTokens>[2]) =>
  async (text: string): Promise<string> =>
    (await textTokens(engineCapabilities, lexicon, language)(text)).map((batch) => batch.phonemes).join(" ");
const batchesOf = textTokens(engineCapabilities, {}, "es");
/** The token batches of `text`, with the ids as a plain list. */
const tokenBatches = async (text: string): Promise<{ phonemes: string; ids: number[] }[]> =>
  (await batchesOf(text)).map(({ phonemes, ids }) => ({ phonemes, ids: [...ids] }));
const phonemize = reader({}, "es");

// A probe with digits is not here: the spoken step writes the digits as words before eSpeak NG
// (#1541), so Python's reading of the digits is not the narrator's.
test("the eight probes give the tokens of Kokoro's es-419 front end", async () => {
  await using _run = await videoRun(engineCapabilities);
  expect(fixture.probes).toHaveLength(8);
  for (const { text, batches } of fixture.probes) {
    expect(await tokenBatches(text)).toEqual(batches);
  }
});

test("cielo, zapato and lluvia have no Castilian sounds: /s/ for c and z, /ʝ/ for ll", async () => {
  await using _run = await videoRun(engineCapabilities);
  expect(await tokenBatches("cielo")).toEqual([{ phonemes: "sjˈelo", ids: [61, 52, 156, 47, 54, 57] }]);
  expect(await tokenBatches("zapato")).toEqual([{ phonemes: "sapˈato", ids: [61, 43, 58, 156, 43, 62, 57] }]);
  expect(await tokenBatches("lluvia")).toEqual([{ phonemes: "ʝˈuβja", ids: [103, 156, 63, 75, 52, 43] }]);
});

test("the Spanish rules of the lexicon are said as words, then read by eSpeak NG", async () => {
  await using _run = await videoRun(engineCapabilities);
  // Each form phonemizes exactly as its words do: the spoken step runs before eSpeak NG
  // (crates/aula-voice-g2p/src/spoken/es.rs, tested there as text).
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

test("the spoken step writes the numbers as words before eSpeak NG: 3,5 and 1.024 are not read digit by digit", async () => {
  await using _run = await videoRun(engineCapabilities);
  // crates/aula-voice-g2p/src/spoken/es.rs (#1541): no digit gets to eSpeak NG, so misaki's
  // backend has no mark between digits to cut at.
  expect(await phonemize("3,5")).toBe(await phonemize("tres coma cinco"));
  expect(await phonemize("1.024")).toBe(await phonemize("mil veinticuatro"));
  expect(await phonemize("2024")).toBe(await phonemize("dos mil veinticuatro"));
});

test("a word of the project lexicon is read with its Spanish say", async () => {
  await using _run = await videoRun(engineCapabilities);
  const withLexicon = reader({ Docker: { say: "dóquer" } }, "es");
  expect(await withLexicon("el Docker corre")).toContain("dˈokeɾ");
  expect(await withLexicon("el Docker corre")).not.toBe(await phonemize("el Docker corre"));
});

test("an es read leaves the British eSpeak voice as it was", async () => {
  await using _run = await videoRun(engineCapabilities);
  const word = "Kolmogorov"; // a name that the dictionaries do not have: eSpeak NG reads it
  await tokenBatches("cielo");
  // A fresh British read, after the es calls above: the literal is a British-only read.
  expect(await reader({}, "en")(word)).toBe("kˈɒlməɡˌɔːɹɒv");
});
