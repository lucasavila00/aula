// The phonemes and batches of real text, with the English G2P and the token table of
// the engine: the tokens of `aula tokens`, which the narrator reads.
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
    `"ə bˈæŋk lˈɛndz ðə dɪpˈɒzɪts əv sˈeɪvəz tə bˈɔːɹəʊəz, plˈʌs ˈɪntɹɪst."`,
  );
  expect(await phonemize("In 2023, it covered $250,000 per depositor!")).toMatchInlineSnapshot(
    `"ɪn twˈɛnti twˈɛnti θɹˈiː, ɪt kˈʌvəd tˈuː hˈʌndɹəd fˈɪfti θˈaʊzənd dˈɒləz pˈɜː dɪpˈɒzɪtə!"`,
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
      "$1.5 million": "wˈʌn pˈɔɪnt fˈaɪv mˈɪljən dˈɒləz",
      "$250,000": "tˈuː hˈʌndɹəd fˈɪfti θˈaʊzənd dˈɒləz",
      "1, 2, 3": "wˈʌn, tˈuː, θɹˈiː",
      "1,500": "wˈʌn θˈaʊzənd fˈaɪv hˈʌndɹəd",
      "10%": "tˈɛn pəsˈɛnt",
      "3,000.50": "θɹˈiː θˈaʊzənd pˈɔɪnt fˈaɪv",
      "€40,000": "fˈɔːti θˈaʊzənd jˈʊəɹəʊz",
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

// aula's pronunciation lexicon (crates/aula-engine/src/lexicon.rs). The CLI and the
// browser's narrator worker both read with this same engine, so these readings are the readings
// of both.
const LEXICON: Record<string, string> = {
  stdout: "stˈændəd ˈaʊt",
  kHz: "kˈɪləʊhɜːts",
  simd: "sˈɪmdiː",
  SIMD: "sˈɪmdiː",
  JSON: "ʤˈeɪsən",
  json: "ʤˈeɪsən",
  WASM: "wˈɒzəm",
  TOML: "tˈɒməl",
  println: "pɹˈɪnt lˈaɪn",
  Noether: "nˈɜːtə",
  YAML: "jˈæməl",
  IDEs: "ˌaɪdˌiːˈiːz",
  NaN: "nˈæn",
  Config: "kˈɒnfɪɡ",
  sinh: "ʃˈaɪn",
};

test("each word of the lexicon gives its phonemes, and each phoneme is in the token table", async () => {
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
      "It ends here.": "ɪt ˈɛndz hˈɪə.",
      "Node.js": "nˈəʊd dˈɒt ʤˌeɪˈɛs",
      "e.g. this": "ˈiːə ʤɡzˈɑːmpə ðˈɪs",
      "index.ts": "ˈɪndɛks dˈɒt tˌiːˈɛs",
      "join.wasm": "ʤˈɔɪn dˈɒt wˈɒzəm",
      "package.json": "pˈækɪʤ dˈɒt ʤˈeɪsən",
      "size.lock": "sˈaɪz dˈɒt lˈɒk",
    }
  `);
});

// The lexicon keeps a word joined to another word (`x(Noether`, `a/Noether`) as the G2P reads it.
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
      "'TOML'": ""tˈɒməl"",
      "(WASM)": "(wˈɒzəm)",
      "A [Noether] note": "ə (nˈɜːtə) nˈəʊt",
      "Noether's voice": "nˈɜːtəz vˈɔɪs",
      "One line
    Noether on the next": "wˈʌn lˈaɪn nˈɜːtə ɒn ðə nˈɛkst",
      "Open package.json's keys.": "ˈəʊpən pˈækɪʤ dˈɒt ʤˈeɪsənz kˈiːz.",
      "The JSON's keys.": "ðə ʤˈeɪsənz kˈiːz.",
      "a/Noether": "əʃnˈəʊðə",
      "the WASM-based file": "ðə wˈɒzəm bˈeɪst fˈaɪl",
      "x(Noether": "ˈɛks(nˈiːðə",
      "“WASM”": "“wˈɒzəm”",
    }
  `);
});

// The rules of the lexicon: symbols, units after a number, maths, times and dates.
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
      "03/04": "zˈɪəɹəʊ θɹˈiː slˈæʃ zˈɪəɹəʊ fˈɔː",
      "2026-12-02": "tˈuː dɪsˈɛmbə twˈɛnti twˈɛnti sˈɪks",
      "25°C": "twˈɛnti fˈaɪv dɪɡɹˈiːz sˈɛlsiəs",
      "3/4": "θɹˈiː kwˈɔːtəz",
      "50 ms": "fˈɪfti mˈɪlɪsˌɛkəndz",
      "8GB": "ˈeɪt ɡˈɪɡəbˌaɪts",
      "9:30am": "nˈaɪn θˈɜːti ˌeɪˈɛm",
      "a => b": "ə ˈæɹəʊ bˈiː",
      "f'(x)": "ˈɛf pɹˈaɪm əv ˈɛks",
      "n!": "ˈɛn fæktˈɔːɹiəl",
      "x ≠ y": "ˈɛks nˈɒt ˈiːkwəl tə wˈaɪ",
      "x²": "ˈɛks skwˈɛəd",
      "∑": "sˈʌm",
    }
  `);
});

test("the tokens of a text with the video lexicon are the reading of the narrator (aula tokens --video <id>)", async () => {
  await using _run = await videoRun(engineCapabilities);
  const lexicon = { aula: { phonemes: { aula: "ˈaʊlə" } } };
  const read = async (text: string, withLexicon: boolean): Promise<string[]> =>
    (await textTokens(engineCapabilities, withLexicon ? lexicon : {}, "en")(text)).map((batch) => batch.phonemes);
  expect(await read("I like aula.", true)).toEqual(["aɪ lˈaɪk ˈaʊlə."]);
  expect(await read("I like aula.", false)).not.toEqual(["aɪ lˈaɪk ˈaʊlə."]);
});
