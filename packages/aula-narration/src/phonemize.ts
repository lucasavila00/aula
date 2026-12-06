// English text to Kokoro phonemes, as Kokoro's own pipeline reads it (`KPipeline(lang_code="b")`):
// misaki 0.9.4's British G2P, in the aula engine (crates/aula-g2p), with eSpeak NG for the words
// that misaki's dictionaries do not have. Only the phonemes in the model's vocabulary are kept,
// as Kokoro's tokenizer keeps only those.

import { loadEngine, initG2p } from "@beff/aula-core/run";
import { phonemize } from "@beff/aula-core/text";

import type { Phonemize } from "./tokens.ts";

/** The phonemizer of Kokoro's British voices, keeping only `vocab`. */
export function britishPhonemizer(vocab: ReadonlySet<string>): Phonemize {
  return async (text) => {
    await loadEngine();
    await initG2p();
    return Array.from(phonemize(text))
      .filter((phoneme) => vocab.has(phoneme))
      .join("")
      .trim();
  };
}
