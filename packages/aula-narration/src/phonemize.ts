// English text to Kokoro phonemes, as Kokoro's own pipeline reads it (`KPipeline(lang_code="b")`):
// misaki 0.9.4's British G2P, in the aula engine (crates/aula-g2p), with eSpeak NG for the words
// that misaki's dictionaries do not have. Only the phonemes in the model's vocabulary are kept,
// as Kokoro's tokenizer keeps only those.

import { loadEngine, initG2p } from "@beff/aula-core/run";
import { type Lexicon, phonemize, phonemizeMany } from "@beff/aula-core/text";

import type { Phonemize } from "./tokens.ts";

/** A stable cache key for a project lexicon: word order follows `Object.entries`. */
function lexiconKey(lexicon: Lexicon): string {
  return JSON.stringify(Object.entries(lexicon));
}

/** One code-point pass: keep symbols in `vocab`, then trim. The engine `phonemize` already
 * drops symbols outside Kokoro's reading table; this still applies a caller-given `vocab`. */
function keepVocab(phonemes: string, vocab: ReadonlySet<string>): string {
  let out = "";
  for (const phoneme of phonemes) {
    if (vocab.has(phoneme)) out += phoneme;
  }
  return out.trim();
}

/** The phonemizer of Kokoro's British voices, keeping only `vocab`. The same text and lexicon
 * reuse one phoneme string for the life of the process (the POS tagger is the cost). Concurrent
 * calls with the same key share one in-flight read. The map grows with each new string for the
 * life of the process; nothing evicts entries. `many` batches independent texts so the tagger
 * can run one matrix product across them; cache hits still skip work. */
export function britishPhonemizer(vocab: ReadonlySet<string>, lexicon: Lexicon = {}): Phonemize {
  const cache = new Map<string, Promise<string>>();
  const lex = lexiconKey(lexicon);
  const readOne = async (text: string): Promise<string> => {
    const key = `${lex}\0${text}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const pending = (async () => {
      await loadEngine();
      await initG2p();
      return keepVocab(phonemize(text, lexicon), vocab);
    })();
    cache.set(key, pending);
    return pending;
  };
  const readMany = async (texts: readonly string[]): Promise<string[]> => {
    await loadEngine();
    await initG2p();
    const out: string[] = Array.from({ length: texts.length });
    const missIndex: number[] = [];
    const missTexts: string[] = [];
    for (let i = 0; i < texts.length; i++) {
      const text = texts[i] ?? "";
      const key = `${lex}\0${text}`;
      const hit = cache.get(key);
      if (hit) {
        out[i] = await hit;
      } else {
        missIndex.push(i);
        missTexts.push(text);
      }
    }
    if (missTexts.length > 0) {
      const pending = Promise.resolve().then(() => {
        const raw = phonemizeMany(missTexts, lexicon);
        return raw.map((phonemes) => keepVocab(phonemes, vocab));
      });
      for (let j = 0; j < missTexts.length; j++) {
        const text = missTexts[j] ?? "";
        const key = `${lex}\0${text}`;
        const one = pending.then((all) => all[j] ?? "");
        cache.set(key, one);
        out[missIndex[j]!] = await one;
      }
    }
    return out;
  };
  const phonemizer = readOne as Phonemize;
  phonemizer.many = readMany;
  return phonemizer;
}
