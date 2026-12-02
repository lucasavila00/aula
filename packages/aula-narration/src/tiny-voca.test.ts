import { describe, expect, test } from "vitest";

import {
  finished,
  sentences,
  speakTinyVoca,
  timeTinyVoca,
  type TinyVocaModel,
  type TinyVocaPhonemes,
  type TinyVocaPhonemize,
  utterances,
} from "./tiny-voca.ts";

/** A fake dizione: each letter of a word is one phone, words are split by `<sp>`, and the
 * marks stay. A text with no letters has nothing to pronounce. */
const phonemize: TinyVocaPhonemize = (text) => {
  if (!/\p{L}/u.test(text)) return null;
  const symbols = ["<bos>"];
  for (const [index, word] of text.split(/\s+/).filter(Boolean).entries()) {
    if (index > 0 && symbols.at(-1) !== "," && symbols.at(-1) !== ".") symbols.push("<sp>");
    for (const char of word) symbols.push(char);
  }
  symbols.push("<eos>");
  return { symbols, ids: symbols.map((_, i) => i), stress: symbols.map(() => 0) };
};

/** A fake model: each token lasts 2 frames of 256 samples, except the start token (10). Its
 * audio is the voice's index plus one. */
const durations = (ids: readonly number[]): number[] => ids.map((_, i) => (i === 0 ? 10 : 2));
const model: TinyVocaModel = {
  speak: (ids, _stress, voice) => {
    const frames = durations(ids).reduce((a, b) => a + b, 0);
    return { audio: new Float32Array(frames * 256).fill((voice + 1) / 4), durations: durations(ids) };
  },
  durations,
};

describe("tiny-voca", () => {
  test("text is cut into sentences, not after a title or inside a number", () => {
    expect(sentences("Dr. Smith drew 6.1 frames. Then he left!  Next? :)")).toEqual([
      "Dr. Smith drew 6.1 frames.",
      "Then he left!",
      "Next? :)",
    ]);
  });

  test("a text without a final mark gets a full stop", () => {
    expect(["Go", "Go.", "Go, ", 'He said "go!"'].map(finished)).toEqual(["Go.", "Go.", "Go, ", 'He said "go!"']);
  });

  test("a sentence that is too long is cut at its clauses, then its words", () => {
    const clause = "a".repeat(300);
    const cut = utterances(phonemize, `${clause}, ${clause}. Then ${"b ".repeat(300)}end.`);
    expect(cut.map((u: TinyVocaPhonemes) => u.ids.length)).toEqual([303, 303, 306, 306]);
  });

  test("speech has no silence before its first word, and each word has its time", () => {
    const speech = speakTinyVoca({ model, phonemize }, "Hi you. Go.", 1);
    // "Hi you." is 9 tokens, "Go." is 5: 26 frames less the first start token, and 18 + 10 less
    // the last end token.
    expect(speech.samples.length).toBe((26 - 10 + 18 - 2) * 256);
    expect(speech.samples[0]).toBe(0.5);
    expect(speech.words).toEqual([
      { text: "Hi", char: 0, start: 0, end: 0.043 },
      { text: "you.", char: 3, start: 0.064, end: 0.128 },
      { text: "Go.", char: 8, start: 0.277, end: 0.32 },
    ]);
  });

  test("the clock is the clock of the speech, from the token lengths alone", () => {
    const speech = speakTinyVoca({ model, phonemize }, "Hi you. Go.", 1);
    const timing = timeTinyVoca(
      { model: { ...model, speak: () => expect.unreachable() }, phonemize },
      "Hi you. Go.",
      1,
    );
    expect(timing).toEqual({ samples: speech.samples.length, sampleRate: speech.sampleRate, words: speech.words });
  });

  test("a text with nothing to pronounce is an error", () => {
    expect(() => speakTinyVoca({ model, phonemize }, ":) !", 1)).toThrow("Nothing to say");
  });
});
