// Latin American Spanish tokens, through the engine: the spoken step, then the neural G2P of aula-voice.
import { expect, test } from "vitest";

import { videoRun } from "@beff/aula";
import { textTokens } from "../src/program.ts";
import { engineCapabilities, engineTokens, pythonTokens, reader } from "./python-texts.ts";

const phonemize = reader({}, "es");

test("the engine gives the voice the tokens of the Python model", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(engineCapabilities);
  const python = pythonTokens("es");
  expect(python.length).toBe(363);
  expect(
    await engineTokens(
      "es",
      python.map(({ text }) => text),
    ),
  ).toEqual(python);
});

test("the opening marks of the G2P do not get to the voice, which has no token for them", async () => {
  await using _run = await videoRun(engineCapabilities);
  for (const text of ["¿Quién llama? ¡Nadie!", "Dime, ¿cuándo llegas?", "¿¡Cómo!?"]) {
    const batches = await textTokens(engineCapabilities, {}, "es")(text);
    for (const { phonemes, ids } of batches) {
      expect(phonemes).not.toMatch(/[¿¡]/);
      expect(ids).toHaveLength(Array.from(phonemes).length);
    }
  }
});

test("the Spanish rules of the lexicon are said as words, then read by the G2P", async () => {
  await using _run = await videoRun(engineCapabilities);
  // Each form phonemizes exactly as its words do: the spoken step runs before the G2P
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
    [".ts", "punto T S"],
    ["x²", "x al cuadrado"],
    ["10⁻³", "10 elevado a menos 3"],
    ["cuesta $ 3,5 millones", "cuesta 3,5 millones de pesos"],
    ["cuesta US$ 20", "cuesta 20 dólares"],
    ["en 12%", "en 12 por ciento"],
    ["Mira la figura No. 5. Es clara.", "Mira la figura número 5. Es clara."],
  ];
  for (const [text, words] of pairs) {
    expect(await phonemize(text)).toBe(await phonemize(words));
  }
});

test("the spoken step writes the numbers as words before the G2P: 3,5 and 1.024 are not read digit by digit", async () => {
  await using _run = await videoRun(engineCapabilities);
  // crates/aula-voice-g2p/src/spoken/es.rs: no digit gets to the G2P.
  expect(await phonemize("3,5")).toBe(await phonemize("tres coma cinco"));
  expect(await phonemize("1.024")).toBe(await phonemize("mil veinticuatro"));
  expect(await phonemize("2024")).toBe(await phonemize("dos mil veinticuatro"));
});

test("a word of the project lexicon is read with its Spanish say", async () => {
  await using _run = await videoRun(engineCapabilities);
  const withLexicon = reader({ nginx: { say: "énchin equis" } }, "es");
  expect(await withLexicon("el nginx corre")).toBe("el ˈenʧin ˈekis kˈore");
  expect(await withLexicon("¿nginx corre?")).toBe("ˈenʧin ˈekis kˈore?");
  expect(await withLexicon("el nginx corre")).not.toBe(await phonemize("el nginx corre"));
});
