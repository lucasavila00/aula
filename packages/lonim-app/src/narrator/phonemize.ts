// English text to Kokoro phonemes, the way the CLI's narration does it (kokoro-onnx's
// `Tokenizer.phonemize(text, "en-gb")`): eSpeak NG with stress marks, the punctuation kept in
// place, and only the phonemes in the model's vocabulary. eSpeak NG comes from the
// `phonemizer` package (WebAssembly), which the worker passes in.

import type { Phonemize } from "./kokoro.ts";

/** eSpeak NG: the phonemes of each clause of `text`, without its punctuation. */
export type Espeak = (text: string, language: string) => Promise<string[]>;

const MARKS = ';:,.!?¡¿—…"«»“”(){}[]';
const PUNCTUATION = new RegExp(`(?:\\s*[${MARKS.replace(/[\]\\[]/g, "\\$&")}]+\\s*)+`, "g");

/** The phonemizer of Kokoro's British voices over `espeak`, keeping only `vocab`. */
export function britishPhonemizer(espeak: Espeak, vocab: ReadonlySet<string>): Phonemize {
  return async (text) => {
    const pieces: string[] = [];
    let at = 0;
    const trimmed = text.trim();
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
