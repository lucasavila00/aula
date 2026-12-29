// The readings of words (#1132): of `pronounce`, and of the project lexicon
// (`theme.narration.lexicon`, issue #483), in the form of the narrator. The narrator
// (crates/aula-narration/src/lexicon.rs) finds the words of the lexicon in each `say`.
import type { LexiconEntry } from "./generated/narration.ts";

/** How the voices say a word: `ipa` is all its sounds in the International Phonetic Alphabet, with a stress mark before
 * its syllable and a space between two spoken words. */
export interface Reading {
  readonly ipa: string;
}

/** The project lexicon: each key is a written word, and each value is its reading. A kit
 * exports one, and a project spreads it into its own:
 * `lexicon: { ...lexicon, GB: { ipa: "ˈɡɹeɪt ˈbɹɪtən" } }`. */
export type Lexicon = Readonly<Record<string, Reading>>;

/** The form of a reading, for the hints. */
export const READING_FORM = '{ ipa: "its sounds" }';

/** True for an object that is not an array. */
const isObject = (v: unknown): v is object => typeof v === "object" && v != null && !Array.isArray(v);

/** The problem of the shape of `reading` (a value from JavaScript with no types), or undefined
 * when it is a reading: a key that is not `ipa`, and an `ipa` that is not there or not a string. */
export function readingProblem(reading: unknown): string | undefined | null {
  if (!isObject(reading)) return "it is not an object";
  for (const key of Object.keys(reading)) {
    if (key !== "ipa") return `${JSON.stringify(key)} is not a key of a reading (ipa)`;
  }
  const ipa: unknown = "ipa" in reading ? reading.ipa : undefined;
  if (ipa == null) return "it has no ipa";
  return typeof ipa === "string" ? undefined : "its ipa is not a string";
}

const isReading = (reading: unknown): reading is Reading => readingProblem(reading) == null;

/** The entries of `lexicon` in the form of the narrator, in its order. A reading with the wrong shape
 * is left out: `badReadings` gives it. */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  const all: unknown = lexicon;
  if (!isObject(all)) return [];
  return Object.entries(all).flatMap(([word, reading]) => (isReading(reading) ? [{ word, ipa: reading.ipa }] : []));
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
