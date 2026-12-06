// The phonemes and batches of real text, with misaki (in the engine) and Kokoro v1.0's token
// table (vocab.ts).
import { phonemize as engine, words as wordsOf } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { alignWords } from "./align.ts";
import { aloneSounds, aloneSoundsPerWord, isSound, splitPhonemes, timesOfWords, tokenize } from "./tokens.ts";
import { britishPhonemizer } from "./phonemize.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** The phonemes of Kokoro v1.0's vocabulary (its tokenizer.json). */
const VOCAB = new Set(
  Array.from(
    '$;:,.!?—…"()“” ̃ʣʥʦʨᵝꭧAIOQSTWYᵊabcdefhijklmnopqrstuvwxyzɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ',
  ),
);
const phonemize = britishPhonemizer(VOCAB);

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
      "$1.5 million": "wˈʌn pYnt fˈIv mˈɪljən dˈɒləz",
      "$250,000": "tˈuː hˈʌndɹəd fˈɪfti θˈWzᵊnd dˈɒləz",
      "1, 2, 3": "wˈʌn, tˈuː, θɹˈiː",
      "1,500": "wˈʌn θˈWzᵊnd fˈIv hˈʌndɹəd",
      "10%": "tˈɛn pəsˈɛnt",
      "3,000.50": "θɹˈiː θˈWzᵊnd pYnt fˈIv",
      "€40,000": "fˈɔːti θˈWzᵊnd jˈʊəɹQz",
    }
  `);
});

test("long text splits into balanced batches at sentences", async () => {
  const sentence = "The bank keeps a small part of its deposits as reserves, and it lends the rest.";
  const phonemes = await phonemize(Array.from({ length: 8 }, () => sentence).join(" "));
  expect(splitPhonemes(phonemes).map((batch) => [batch.length, batch.slice(-3)])).toMatchInlineSnapshot(`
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

test("phonemes outside the vocabulary are dropped before the model call", () => {
  expect(
    tokenize(
      new Map([
        ["a", 1],
        ["b", 2],
      ]),
      "a?b",
    ),
  ).toMatchInlineSnapshot(`
    {
      "ids": [
        1,
        2,
      ],
      "known": [
        "a",
        "b",
      ],
    }
  `);
});

test("each word gets the time of its own sounds, also where the reading depends on the next word", async () => {
  // In context misaki reads "the" before a vowel as "ði", and alone as "ðə".
  const text = "From the text, the engine draws the frame.";
  const phonemes = await phonemize(text);
  expect(phonemes).toMatchInlineSnapshot(`"fɹˌɒm ðə tˈɛkst, ði ˈɛnʤɪn dɹˈɔːz ðə fɹˈAm."`);
  // One phoneme every 0.1 seconds: a word's time gives the phonemes that it covers.
  const timings = Array.from(phonemes).map((phoneme, i) => ({ phoneme, start: i / 10, end: (i + 1) / 10 }));
  const words = await timesOfWords(phonemize, wordsOf(text), timings);
  expect(words.map((word) => `${word.text} ${phonemes.slice(Math.round(word.start * 10), Math.round(word.end * 10))}`))
    .toMatchInlineSnapshot(`
      [
        "From fɹˌɒm",
        "the ðə",
        "text, tˈɛkst",
        "the ði",
        "engine ɛnʤɪn",
        "draws dɹˈɔːz",
        "the ðə",
        "frame. fɹˈAm",
      ]
    `);
});

// aula's pronunciation lexicon (crates/aula-wasm/src/lexicon.rs, issues #438 and #460). The CLI and the
// browser's narrator worker both use `britishPhonemizer` over this same engine, so these
// readings are the readings of both.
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
    expect({ word, phonemes: engine(word) }).toEqual({ word, phonemes: expected });
    expect({ word, phonemes: await phonemize(word) }).toEqual({ word, phonemes: expected });
    const missing = Array.from(expected.replaceAll(" ", "")).filter((phoneme) => !KOKORO_VOCAB.has(phoneme));
    expect({ word, missing }).toEqual({ word, missing: [] });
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

test("a word of the lexicon keeps its place in the word timings", async () => {
  const text = "Run rustc on the ONNX file, then open package.json at 24 kHz.";
  const phonemes = await phonemize(text);
  expect(phonemes).toMatchInlineSnapshot(
    `"ɹˈʌn ɹˈʌst sˈiː ˌɒn ði ˈɒnɪks fˈIl, ðˈɛn ˈQpᵊn pˈakɪʤ dˈɒt ʤˈAsᵊn at twˈɛnti fˈɔː kˈɪlQhəːts."`,
  );
  const timings = Array.from(phonemes).map((phoneme, i) => ({ phoneme, start: i / 10, end: (i + 1) / 10 }));
  const words = await timesOfWords(phonemize, wordsOf(text), timings);
  expect(words.map((word) => `${word.text} ${phonemes.slice(Math.round(word.start * 10), Math.round(word.end * 10))}`))
    .toMatchInlineSnapshot(`
      [
        "Run ɹˈʌn",
        "rustc ɹˈʌst sˈiː",
        "on ɒn",
        "the ði",
        "ONNX ɒnɪks",
        "file, fˈIl",
        "then ðˈɛn",
        "open Qpᵊn",
        "package.json pˈakɪʤ dˈɒt ʤˈAsᵊn",
        "at at",
        "24 twˈɛnti fˈɔː",
        "kHz. kˈɪlQhəːts",
      ]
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

test("a unit after a number keeps its place in the word timings", async () => {
  const text = "It waits 50 ms, then 2 s.";
  const phonemes = await phonemize(text);
  const timings = Array.from(phonemes).map((phoneme, i) => ({ phoneme, start: i / 10, end: (i + 1) / 10 }));
  const words = await timesOfWords(phonemize, wordsOf(text), timings);
  expect(words.map((word) => `${word.text} ${phonemes.slice(Math.round(word.start * 10), Math.round(word.end * 10))}`))
    .toMatchInlineSnapshot(`
    [
      "It ɪt",
      "waits wˈAts",
      "50 fˈɪfti",
      "ms, mˈɪlɪsˌɛkᵊndz",
      "then ðˈɛn",
      "2 tˈuː s",
      "s. ɛkᵊndz",
    ]
  `);
});

test("the phonemizer cache returns the same string for the same text", async () => {
  const first = await phonemize("A bank lends deposits.");
  const second = await phonemize("A bank lends deposits.");
  expect(second).toBe(first);
  expect(second).toBe(await phonemize("A bank lends deposits."));
});

test("two lexicons keep separate cache entries for the same text", async () => {
  const plain = britishPhonemizer(VOCAB);
  const withLexicon = britishPhonemizer(VOCAB, { aula: { phonemes: "ˈWlə" } });
  const text = "I like aula.";
  expect(await withLexicon(text)).not.toBe(await plain(text));
  expect(await withLexicon(text)).toBe(await withLexicon(text));
  expect(await plain(text)).toBe(await plain(text));
});

test("joined phonemes give the same word times as phonemes of each word alone", async () => {
  const cases = [
    "From the text, the engine draws the frame.",
    "A bank lends the deposits of savers to borrowers, plus interest.",
    "Run rustc on the ONNX file, then open package.json at 24 kHz.",
    "It waits 50 ms, then 2 s.",
    "Kokoro's voice",
    "One word",
  ];
  for (const text of cases) {
    const words = wordsOf(text);
    const phonemes = await phonemize(text);
    const timings = Array.from(phonemes).map((phoneme, i) => ({ phoneme, start: i / 10, end: (i + 1) / 10 }));
    const spoken = timings.filter((timing) => isSound(timing.phoneme));
    const batched = await timesOfWords(phonemize, words, timings);
    const perWord = alignWords(words, spoken, await aloneSoundsPerWord(phonemize, words));
    expect({ text, batched }).toEqual({ text, batched: perWord });
    // When the joined read has one piece per word, aloneSounds uses that one call.
    const joinedPieces = phonemes.split(/\s+/).filter(Boolean);
    if (joinedPieces.length === words.length) {
      expect(await aloneSounds(phonemize, words)).toEqual(
        joinedPieces.map((piece) => Array.from(piece).filter(isSound)),
      );
    }
  }
});
