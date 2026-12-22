// The phonemes and batches of real text, with misaki and Kokoro v1.0's token table (in the
// engine): the tokens of `aula tokens`, which the narrator reads.
import { videoRun } from "@beff/aula";
import { phonemize as enginePhonemes } from "aula-engine";
import { expect, test } from "vitest";

import { textTokens } from "../src/program.ts";
import { pageEngine } from "aula-engine/test";

/** The engine as a capability. */
const engineCapabilities = await pageEngine();

/** The token batches of `text` in English. */
const tokens = textTokens(engineCapabilities, {}, "en");

/** The phonemes of `text` that the narrator reads: those of the token table. */
const phonemize = async (text: string): Promise<string> =>
  (await tokens(text)).map((batch) => batch.phonemes).join(" ");

test("British English phonemes keep the punctuation and the stress marks", async () => {
  await using _run = await videoRun(engineCapabilities);
  expect(await phonemize("A bank lends the deposits of savers to borrowers, plus interest.")).toMatchInlineSnapshot(
    `"ɐ bˈaŋk lˈɛndz ðə dɪpˈɒzɪts ɒv sˈAvəz tə bˈɒɹQəz, plˈʌs ˈɪntɹɪst."`,
  );
  expect(await phonemize("In 2023, it covered $250,000 per depositor!")).toMatchInlineSnapshot(
    `"ɪn twˈɛnti twˈɛnti θɹˈiː, ɪt kˈʌvəd tˈuː hˈʌndɹəd fˈɪfti θˈWzᵊnd dˈɒləz pɜː dɪpˈɒzɪtə!"`,
  );
});

test("a number is read whole, with its currency after it", async () => {
  await using _run = await videoRun(engineCapabilities);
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
  await using _run = await videoRun(engineCapabilities);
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
  stdout: "stˈandəd ˈWt",
  kHz: "kˈɪlQhəːts",
  simd: "sˈɪmdiː",
  SIMD: "sˈɪmdiː",
  JSON: "ʤˈAsᵊn",
  json: "ʤˈAsᵊn",
  WASM: "wˈɒzəm",
  TOML: "tˈɒmᵊl",
  println: "pɹˈɪnt lˈIn",
  Noether: "nˈɜːtə",
  YAML: "jˈamᵊl",
  IDEs: "ˌIdˌiːˈiːz",
  NaN: "nˈan",
  Config: "kˈɒnfɪɡ",
  sinh: "ʃˈIn",
};

test("each word of the lexicon gives its phonemes, and each phoneme is in Kokoro's token table", async () => {
  await using _run = await videoRun(engineCapabilities);
  for (const [word, expected] of Object.entries(LEXICON)) {
    // The engine's own output: no phoneme is dropped by the token table.
    expect({ word, phonemes: enginePhonemes(engineCapabilities, word, {}) }).toEqual({ word, phonemes: expected });
    expect({ word, phonemes: await phonemize(word) }).toEqual({ word, phonemes: expected });
  }
});

test("a file name is said with dot between its parts, and a full stop does not change", async () => {
  await using _run = await videoRun(engineCapabilities);
  const cases = ["join.wasm", "size.lock", "index.ts", "package.json", "Node.js", "It ends here.", "e.g. this"];
  const readings: Record<string, string> = {};
  for (const text of cases) readings[text] = await phonemize(text);
  expect(readings).toMatchInlineSnapshot(`
    {
      "It ends here.": "ˌɪt ˈɛndz hˈɪə.",
      "Node.js": "nˈQd dˈɒt ʤˌAˈɛs",
      "e.g. this": "ˌiːʤˈiː ðˈɪs",
      "index.ts": "ˈɪndɛks dˈɒt tˌiːˈɛs",
      "join.wasm": "ʤˈYn dˈɒt wˈɒzəm",
      "package.json": "pˈakɪʤ dˈɒt ʤˈAsᵊn",
      "size.lock": "sˈIz dˈɒt lˈɒk",
    }
  `);
});

// misaki puts its inline form on the wrong word in some places, and then it says the word twice.
// The lexicon keeps a word joined to another word (`x(Noether`, `a/Noether`) as misaki reads it.
test("a word of the lexicon is read once in context: marks, a possessive, a new line", async () => {
  await using _run = await videoRun(engineCapabilities);
  const cases = [
    "Noether's voice",
    "The JSON's keys.",
    "(WASM)",
    "“WASM”",
    "'TOML'",
    "the WASM-based file",
    "Open package.json's keys.",
    "One line\nNoether on the next",
    "A [Noether] note",
    "x(Noether",
    "a/Noether",
  ];
  const readings: Record<string, string> = {};
  for (const text of cases) readings[text] = await phonemize(text);
  expect(readings).toMatchInlineSnapshot(`
    {
      "'TOML'": "“tˈɒmᵊl”",
      "(WASM)": "(wˈɒzəm)",
      "A [Noether] note": "ɐ (nˈɜːtə) nˈQt",
      "Noether's voice": "nˈɜːtəz vˈYs",
      "One line
    Noether on the next": "wˈʌn lˈIn nˈɜːtə ˌɒn ðə nˈɛkst",
      "Open package.json's keys.": "ˈQpᵊn pˈakɪʤ dˈɒt ʤˈAsᵊnz kˈiːz.",
      "The JSON's keys.": "ðə ʤˈAsᵊnz kˈiːz.",
      "a/Noether": "ə slˈaʃ nˈQðə",
      "the WASM-based file": "ðə wˈɒzəmbˈAst fˈIl",
      "x(Noether": "ˈɛks(nˈQðə",
      "“WASM”": "“wˈɒzəm”",
    }
  `);
});

// The rules of the lexicon (issue #460): symbols, units after a number, maths, times and dates.
test("symbols, units, maths, times and dates are said as words", async () => {
  await using _run = await videoRun(engineCapabilities);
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
  await using _run = await videoRun(engineCapabilities);
  const lexicon = { aula: { say: "ow la" } };
  const read = async (text: string, withLexicon: boolean): Promise<string[]> =>
    (await textTokens(engineCapabilities, withLexicon ? lexicon : {}, "en")(text)).map((batch) => batch.phonemes);
  expect(await read("I like aula.", true)).toEqual(await read("I like ow la.", false));
  expect(await read("I like aula.", false)).not.toEqual(await read("I like ow la.", false));
});
