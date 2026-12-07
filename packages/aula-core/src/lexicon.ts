// The project lexicon (`defineProject({ music: false, lexicon })`, issue #483) in the engine's form. The
// engine (crates/aula-wasm/src/lexicon.rs) finds its words in each `say`.
import type { Reading } from "./engine.ts";
import type { LexiconEntry, Pronunciation as RawReading } from "./generated/interfaces/aula-engine-engine.js";

/** The project lexicon: each key is a written word, and each value is its reading, the same
 * object that `pronounce` takes. A kit exports one, and a project spreads it into its own. */
export type Lexicon = Readonly<Record<string, Reading>>;

/** A reading in the engine's form, or undefined when it is not `{ say: string }` or
 * `{ phonemes: string }` (a value from JavaScript with no types). */
function rawReading(reading: unknown): RawReading | undefined {
  if (typeof reading !== "object" || reading === null || Object.keys(reading).length !== 1) return undefined;
  if ("say" in reading && typeof reading.say === "string") return { tag: "words", val: reading.say };
  if ("phonemes" in reading && typeof reading.phonemes === "string") return { tag: "phonemes", val: reading.phonemes };
  return undefined;
}

/** The entries of `lexicon` in the engine's form, in the order of the object. An entry whose
 * reading has the wrong form is left out: `badReadings` gives its key. */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  return Object.entries(lexicon).flatMap(([word, reading]) => {
    const raw = rawReading(reading);
    return raw === undefined ? [] : [{ word, reading: raw }];
  });
}

/** The keys of `lexicon` whose reading is not `{ say: string }` or `{ phonemes: string }`. */
export function badReadings(lexicon: Lexicon): string[] {
  return Object.entries(lexicon).flatMap(([word, reading]) => (rawReading(reading) === undefined ? [word] : []));
}
