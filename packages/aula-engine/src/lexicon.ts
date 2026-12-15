// The readings of words (#1132): of `pronounce`, and of the project lexicon
// (`theme.narration.lexicon`, issue #483), in the engine's form. The engine
// (crates/aula-engine/src/lexicon.rs) finds the words of the lexicon in each `say`.
import type { LexiconEntry, WordReading } from "./generated/interfaces/aula-engine-engine.js";

/** The phonemes of a word for each provider of voices that reads phonemes: today only `aula`,
 * with the symbols of Kokoro's token table (misaki's symbols, as `aula tokens` shows them). The
 * voices of Phonon read only text: they say the `say`. */
export interface ProviderPhonemes {
  readonly aula: string;
}

/** How the voices read a word (#1132): `say` is text that every provider reads (for the voices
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

/** The providers of voices that read phonemes: the keys of `phonemes`. */
const PHONEME_READERS: readonly string[] = ["aula"];

/** The providers of voices that read only text: they say the `say`. */
const TEXT_READERS: readonly string[] = ["phonon"];

/** The form of a reading, for the hints. */
export const READING_FORM = '{ say: "words" }, { phonemes: { aula: "fˈQnimz" } } or both';

/** True for an object that is not an array. */
const isObject = (v: unknown): v is object => typeof v === "object" && v != null && !Array.isArray(v);

/** The problem of the shape of `reading` (a value from JavaScript with no types), or undefined
 * when it is a reading: a key that is not `say` or `phonemes`, a `say` that is not a string, a
 * provider in `phonemes` that does not read phonemes, and a reading with no `say` and no
 * phonemes. */
export function readingProblem(reading: unknown): string | undefined | null {
  if (!isObject(reading)) return "it is not an object";
  for (const key of Object.keys(reading)) {
    if (key !== "say" && key !== "phonemes") {
      return `${JSON.stringify(key)} is not a key of a reading (say or phonemes)`;
    }
  }
  const say: unknown = "say" in reading ? reading.say : undefined;
  if ("say" in reading && typeof say !== "string") return "its say is not a string";
  const phonemes: unknown = "phonemes" in reading ? reading.phonemes : undefined;
  if ("phonemes" in reading) {
    if (!isObject(phonemes)) return "its phonemes are not an object of providers, { aula: string }";
    for (const [provider, value] of Object.entries(phonemes)) {
      if (TEXT_READERS.includes(provider)) {
        return `${provider} reads text, not phonemes: its voices say the say of the reading`;
      }
      if (!PHONEME_READERS.includes(provider)) {
        return `${JSON.stringify(provider)} is not a provider of voices that reads phonemes (aula)`;
      }
      if (typeof value !== "string") return `its phonemes for ${provider} are not a string`;
    }
  }
  if (say == null && !(isObject(phonemes) && Object.keys(phonemes).length > 0)) {
    return "it has no say and no phonemes";
  }
  return undefined;
}

/** `reading` in the engine's form, or undefined when its shape has a problem
 * (`readingProblem`). */
export function rawReading(reading: unknown): WordReading | undefined | null {
  if (!isObject(reading) || readingProblem(reading) != null) return undefined;
  const say = "say" in reading && typeof reading.say === "string" ? reading.say : undefined;
  const phonemes = "phonemes" in reading && isObject(reading.phonemes) ? reading.phonemes : {};
  const aula = "aula" in phonemes && typeof phonemes.aula === "string" ? phonemes.aula : undefined;
  return { ...(say != null && { say }), ...(aula != null && { phonemes: aula }) };
}

/** The entries of `lexicon` in the engine's form, in its order. A reading with the wrong shape
 * is left out: `badReadings` gives it. */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  const all: unknown = lexicon;
  if (!isObject(all)) return [];
  return Object.entries(all).flatMap(([word, value]) => {
    const reading = rawReading(value);
    return reading == null ? [] : [{ word, reading }];
  });
}

/** The problems of the shape of `lexicon` (a value from JavaScript with no types), each a
 * message and a hint: a lexicon that is not an object, and a reading with the wrong shape
 * (`readingProblem`). */
export function badReadings(lexicon: unknown): { message: string; hint: string }[] {
  if (!isObject(lexicon)) {
    return [
      { message: "lexicon: give an object of words and their readings", hint: `lexicon: { word: ${READING_FORM} }` },
    ];
  }
  return Object.entries(lexicon).flatMap(([word, reading]) => {
    const problem = readingProblem(reading);
    if (problem == null) return [];
    return [
      {
        message: `lexicon: the reading of ${JSON.stringify(word)}: ${problem}`,
        hint: `give the reading as ${READING_FORM}`,
      },
    ];
  });
}
