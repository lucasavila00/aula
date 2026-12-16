// The readings of words: of `pronounce`, and of the project lexicon (`theme.narration.lexicon`).
// The engine reads their shape (crates/aula-engine/src/reading.rs) and finds the words of the
// lexicon in each `say` (crates/aula-engine/src/lexicon.rs).
import type { LexiconEntry } from "./generated/interfaces/aula-engine-engine.js";
import { engine } from "./load.ts";

/** The phonemes of a word for each provider of voices that reads phonemes: today only `aula`,
 * with the symbols of Kokoro's token table (misaki's symbols, as `aula tokens` shows them). The
 * voices of Phonon read only text: they say the `say`. */
export interface ProviderPhonemes {
  readonly aula: string;
}

/** How the voices read a word: `say` is text that every provider reads (for the voices
 * of `aula` it goes through aula's lexicon and misaki), and `phonemes` has the phonemes of each
 * provider that reads phonemes. A provider says its phonemes, else the `say`, else the word as
 * written. Give a `say`, `phonemes` or both: `{ say: "M object", phonemes: { aula: "ˈɛm ˈɒbʤɪkt" } }`. */
export type Reading =
  | { readonly say: string; readonly phonemes?: ProviderPhonemes | null | undefined }
  | { readonly say?: string | null | undefined; readonly phonemes: ProviderPhonemes };

/** The project lexicon: each key is a written word, and each value is its reading. A kit
 * exports one, and a project spreads it into its own:
 * `lexicon: { ...lexicon, GB: { say: "Great Britain" } }`. */
export type Lexicon = Readonly<Record<string, Reading>>;

/** `value` (a value from JavaScript with no types) as JSON for the engine: `undefined`, a
 * function, a symbol and a bigint are `null`, so a key with one of them stays in its object. */
export function jsJson(value: unknown): string {
  return JSON.stringify(value, (_, v: unknown) =>
    v == null || typeof v === "function" || typeof v === "symbol" || typeof v === "bigint" ? null : v,
  );
}

/** The entries of `lexicon` in the engine's form, in its order (`lexicon-entries` of the
 * engine). A reading with the wrong shape is left out: `checkLexicon` of `@beff/aula` gives it. */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  return engine.lexiconEntries(jsJson(lexicon));
}
