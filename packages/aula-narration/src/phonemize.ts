// English text to Kokoro phonemes (the rules of kokoro-onnx's `Tokenizer.phonemize(text,
// "en-gb")`): eSpeak NG with stress marks, the punctuation kept in place, and only the phonemes in the model's vocabulary. eSpeak NG comes from the
// `phonemizer` package (WebAssembly), which the narrator passes in. Numbers are read whole first.

import type { Phonemize } from "./tokens.ts";

/** eSpeak NG: the phonemes of each clause of `text`, without its punctuation. */
export type Espeak = (text: string, language: string) => Promise<string[]>;

const MARKS = ';:,!?¡¿—…"«»“”(){}[]';
// A full stop is punctuation, but not a decimal point between digits.
const PUNCTUATION = new RegExp(`(?:\\s*(?:[${MARKS.replace(/[\]\\[]/g, "\\$&")}]|\\.(?!\\d)|(?<!\\d)\\.)+\\s*)+`, "g");

const CURRENCIES: Readonly<Record<string, [string, string]>> = {
  $: ["dollar", "dollars"],
  "€": ["euro", "euros"],
  "£": ["pound", "pounds"],
};
const AMOUNT = /([$€£])?(\d{1,3}(?:,\d{3})+(?!\d)|\d+)(\.\d+)?(\s+(?:thousand|million|billion|trillion)\b)?/g;

/** `text` with each number read as one: no thousands separators, and the currency after the
 * number ("$250,000" is "250000 dollars"), as eSpeak NG reads it. */
export function readNumbers(text: string): string {
  return text.replace(AMOUNT, (_, sign: string | undefined, whole: string, decimals = "", scale = "") => {
    const number = whole.replaceAll(",", "") + decimals + scale;
    const names = sign ? CURRENCIES[sign] : undefined;
    if (!names) return number;
    return `${number} ${number === "1" ? names[0] : names[1]}`;
  });
}

/** The phonemizer of Kokoro's British voices over `espeak`, keeping only `vocab`. */
export function britishPhonemizer(espeak: Espeak, vocab: ReadonlySet<string>): Phonemize {
  return async (text) => {
    const pieces: string[] = [];
    let at = 0;
    const trimmed = readNumbers(text.trim());
    for (const match of trimmed.matchAll(PUNCTUATION)) {
      if (match.index > at) pieces.push((await espeak(trimmed.slice(at, match.index), "en-gb")).join(" "));
      pieces.push(match[0]);
      at = match.index + match[0].length;
    }
    if (at < trimmed.length) pieces.push((await espeak(trimmed.slice(at), "en-gb")).join(" "));
    return Array.from(pieces.join(""))
      .filter((phoneme) => vocab.has(phoneme))
      .join("")
      .trim();
  };
}
