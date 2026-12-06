// English text to Kokoro phonemes, as Kokoro's own pipeline reads it (`KPipeline(lang_code="b")`):
// misaki 0.9.4's British G2P, in the aula engine (crates/aula-g2p), with eSpeak NG for the words
// that misaki's dictionaries do not have. Only the phonemes in the model's vocabulary are kept,
// as Kokoro's tokenizer keeps only those.

import { loadEngine, initG2p } from "@beff/aula-core/run";
import { type Lexicon, phonemize } from "@beff/aula-core/text";

import type { Phonemize } from "./tokens.ts";

/** A stable cache key for a project lexicon: word order follows `Object.entries`. */
function lexiconKey(lexicon: Lexicon): string {
  return JSON.stringify(Object.entries(lexicon));
}

/** The phonemizer of Kokoro's British voices, keeping only `vocab`. The same text and lexicon
 * reuse one phoneme string for the life of the process (the POS tagger is the cost). Concurrent
 * calls with the same key share one in-flight read. The map grows with each new string for the
 * life of the process; nothing evicts entries. */
export function britishPhonemizer(vocab: ReadonlySet<string>, lexicon: Lexicon = {}): Phonemize {
  const cache = new Map<string, Promise<string>>();
  const lex = lexiconKey(lexicon);
  return async (text) => {
    const key = `${lex}\0${text}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const pending = (async () => {
      await loadEngine();
      await initG2p();
      return Array.from(phonemize(text, lexicon))
        .filter((phoneme) => vocab.has(phoneme))
        .join("")
        .trim();
    })();
    cache.set(key, pending);
    return pending;
  };
}
