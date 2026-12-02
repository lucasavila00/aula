// The phonemes and batches of real text, with misaki (in the engine) and the vocabulary of the
// pinned Kokoro model.
import { expect, test } from "vitest";

import { splitPhonemes, timesOfWords, tokenize } from "./kokoro.ts";
import { britishPhonemizer } from "./phonemize.ts";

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
  const words = await timesOfWords(phonemize, text, timings);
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
