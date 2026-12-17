// The phonemes and batches of real text, with misaki and Kokoro v1.0's token table (in the
// engine): the tokens of `aula tokens`, which the narrator reads.
import { phonemize as enginePhonemes } from "aula-engine";
import type { EngineCapability } from "aula-engine/capability";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import { textTokens } from "../src/node.ts";
import { nodeEngine } from "@beff/aula/node";

/** The engine of the tests. */
const engine = await nodeEngine().getEngine();
/** The engine as a capability. */
const engineCapabilities = Capabilities.create<EngineCapability>({ getEngine: () => Promise.resolve(engine) });

/** The token batches of `text` in English. */
const tokens = textTokens(engineCapabilities, {}, "en");

/** The phonemes of `text` that the narrator reads: those of the token table. */
const phonemize = async (text: string): Promise<string> =>
  (await tokens(text)).map((batch) => batch.phonemes).join(" ");

test("British English phonemes keep the punctuation and the stress marks", async () => {
  expect(await phonemize("A bank lends the deposits of savers to borrowers, plus interest.")).toMatchInlineSnapshot(
    `"ɐ bˈaŋk lˈɛndz ðə dɪpˈɒzɪts ɒv sˈAvəz tə bˈɒɹQəz, plˈʌs ˈɪntɹɪst."`,
  );
  expect(await phonemize("In 2023, it covered $250,000 per depositor!")).toMatchInlineSnapshot(
    `"ɪn twˈɛnti twˈɛnti θɹˈiː, ɪt kˈʌvəd tˈuː hˈʌndɹəd fˈɪfti θˈWzᵊnd dˈɒləz pɜː dɪpˈɒzɪtə!"`,
  );
});

test("a number is read whole, with its currency after it", async () => {
  const cases = ["$250,000", "1,500", "$1.5 million", "3,000.50", "€40,000", "10%", "1, 2, 3", "$1"];
  const readings: Record<string, string> = {};
  for (const text of cases) readings[text] = await phonemize(text);
  expect(readings).toMatchInlineSnapshot(`
    {
      "$1": "wˈʌn dˈɒlə",
      "$1.5 million": "wˈʌn pˈYnt fˈIv mˈɪljən dˈɒləz",
      "$250,000": "tˈuː hˈʌndɹəd fˈɪfti θˈWzᵊnd dˈɒləz",
      "1, 2, 3": "wˈʌn, tˈuː, θɹˈiː",
      "1,500": "wˈʌn θˈWzᵊnd fˈIv hˈʌndɹəd",
      "10%": "tˈɛn pəsˈɛnt",
      "3,000.50": "θɹˈiː θˈWzᵊnd pˈYnt fˈIv",
      "€40,000": "fˈɔːti θˈWzᵊnd jˈʊəɹQz",
    }
  `);
});

test("long text splits into balanced batches at sentences", async () => {
  const sentence = "The bank keeps a small part of its deposits as reserves, and it lends the rest.";
  const batches = await tokens(Array.from({ length: 8 }, () => sentence).join(" "));
  expect(batches.map(({ phonemes }) => [phonemes.length, phonemes.slice(-3)])).toMatchInlineSnapshot(`
    [
      [
        339,
        "st.",
      ],
      [
        339,
        "st.",
      ],
    ]
  `);
});

// aula's pronunciation lexicon (crates/aula-engine/src/lexicon.rs, issues #438 and #460). The CLI and the
// browser's narrator worker both read with this same engine, so these readings are the readings
// of both.
const LEXICON: Record<string, string> = {
  rustc: "ɹˈʌst sˈiː",
  kHz: "kˈɪlQhəːts",
  onnx: "ˈɒnɪks",
  ONNX: "ˈɒnɪks",
  JSON: "ʤˈAsᵊn",
  json: "ʤˈAsᵊn",
  WASM: "wˈɒzəm",
  CUDA: "kˈuːdə",
  esbuild: "ˌiːˌɛs bˈɪld",
  Kokoro: "kˈQkəɹQ",
  YAML: "jˈamᵊl",
  IDEs: "ˌIdˌiːˈiːz",
  stdout: "stˈandəd ˈWt",
  NaN: "nˈan",
  Vite: "vˈiːt",
  sinh: "ʃˈIn",
};

test("each word of the lexicon gives its phonemes, and each phoneme is in Kokoro's token table", async () => {
  for (const [word, expected] of Object.entries(LEXICON)) {
    // The engine's own output: no phoneme is dropped by the token table.
    expect({ word, phonemes: enginePhonemes(engine, word, {}) }).toEqual({ word, phonemes: expected });
    expect({ word, phonemes: await phonemize(word) }).toEqual({ word, phonemes: expected });
  }
});

test("a file name is said with dot between its parts, and a full stop does not change", async () => {
  const cases = ["join.onnx", "size.lock", "index.ts", "package.json", "Node.js", "It ends here.", "e.g. this"];
  const readings: Record<string, string> = {};
  for (const text of cases) readings[text] = await phonemize(text);
  expect(readings).toMatchInlineSnapshot(`
    {
      "It ends here.": "ˌɪt ˈɛndz hˈɪə.",
      "Node.js": "nˈQd dˈɒt ʤˌAˈɛs",
      "e.g. this": "ˌiːʤˈiː ðˈɪs",
      "index.ts": "ˈɪndɛks dˈɒt tˌiːˈɛs",
      "join.onnx": "ʤˈYn dˈɒt ˈɒnɪks",
      "package.json": "pˈakɪʤ dˈɒt ʤˈAsᵊn",
      "size.lock": "sˈIz dˈɒt lˈɒk",
    }
  `);
});

// misaki puts its inline form on the wrong word in some places, and then it says the word twice.
// The lexicon keeps a word joined to another word (`x(Kokoro`, `a/Kokoro`) as misaki reads it.
test("a word of the lexicon is read once in context: marks, a possessive, a new line", async () => {
  const cases = [
    "Kokoro's voice",
    "The JSON's keys.",
    "(WASM)",
    "“ONNX”",
    "'CUDA'",
    "the ONNX-based file",
    "Open package.json's keys.",
    "One line\nKokoro on the next",
    "A [Kokoro] note",
    "x(Kokoro",
    "a/Kokoro",
  ];
  const readings: Record<string, string> = {};
  for (const text of cases) readings[text] = await phonemize(text);
  expect(readings).toMatchInlineSnapshot(`
    {
      "'CUDA'": "“kˈuːdə”",
      "(WASM)": "(wˈɒzəm)",
      "A [Kokoro] note": "ɐ (kˈQkəɹQ) nˈQt",
      "Kokoro's voice": "kˈQkəɹQz vˈYs",
      "One line
    Kokoro on the next": "wˈʌn lˈIn kˈQkəɹQ ˌɒn ðə nˈɛkst",
      "Open package.json's keys.": "ˈQpᵊn pˈakɪʤ dˈɒt ʤˈAsᵊnz kˈiːz.",
      "The JSON's keys.": "ðə ʤˈAsᵊnz kˈiːz.",
      "a/Kokoro": "ə slˈaʃ kəkˈɔːɹQ",
      "the ONNX-based file": "ði ˈɒnɪksbˈAst fˈIl",
      "x(Kokoro": "ˈɛks(kəkˈɔːɹQ",
      "“ONNX”": "“ˈɒnɪks”",
    }
  `);
});

// The rules of the lexicon (issue #460): symbols, units after a number, maths, times and dates.
test("symbols, units, maths, times and dates are said as words", async () => {
  const cases = [
    "a => b",
    "x ≠ y",
    "∑",
    "50 ms",
    "8GB",
    "25°C",
    "x²",
    "f'(x)",
    "n!",
    "3/4",
    "03/04",
    "9:30am",
    "2026-12-02",
    ".ts",
  ];
  const readings: Record<string, string> = {};
  for (const text of cases) readings[text] = await phonemize(text);
  expect(readings).toMatchInlineSnapshot(`
    {
      ".ts": "dˈɒt tˌiːˈɛs",
      "03/04": "zˈɪəɹQ θɹˈiː slˈaʃ zˈɪəɹQ fˈɔː",
      "2026-12-02": "tˈuː dɪsˈɛmbə twˈɛnti twˈɛnti sˈɪks",
      "25°C": "twˈɛnti fˈIv dɪɡɹˈiːz sˈɛlsɪəs",
      "3/4": "θɹˈiː kwˈɔːtəz",
      "50 ms": "fˈɪfti mˈɪlɪsˌɛkᵊndz",
      "8GB": "ˈAt ɡˈɪɡəbIts",
      "9:30am": "nˈIn θˈɜːti ˌAˈɛm",
      "a => b": "ɐ ˈaɹQ bˈiː",
      "f'(x)": "ˈɛf pɹˈIm ɒv ˈɛks",
      "n!": "ˈɛn faktˈɔːɹɪəl",
      "x ≠ y": "ˈɛks nˈɒt ˈiːkwᵊl tʊ wˈI",
      "x²": "ˈɛks skwˈɛːd",
      "∑": "sˈʌm",
    }
  `);
});

test("the tokens of a text with the video lexicon are the reading of the narrator (aula tokens --video <id>)", async () => {
  const lexicon = { aula: { say: "ow la" } };
  const read = async (text: string, withLexicon: boolean): Promise<string[]> =>
    (await textTokens(engineCapabilities, withLexicon ? lexicon : {}, "en")(text)).map((batch) => batch.phonemes);
  expect(await read("I like aula.", true)).toEqual(await read("I like ow la.", false));
  expect(await read("I like aula.", false)).not.toEqual(await read("I like ow la.", false));
});
