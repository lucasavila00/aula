// The readings of words (#1132): of `pronounce`, and of the project lexicon
// (`theme.narration.lexicon`, issue #483), in the form of the narrator. The narrator
// (crates/aula-narration/src/lexicon.rs) finds the words of the lexicon in each `say`.
import { checkKeys, fault, isObject } from "./errors.ts";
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

/** The keys of a reading. */
const READING_FIELDS: { readonly [F in keyof Reading]-?: true } = { ipa: true };

/** Throws when `reading` (a value from JavaScript with no types) is not a reading. `at` names it in the message. */
export function checkReading(at: string, reading: unknown): void {
  const fix = `give the reading as ${READING_FORM}`;
  if (!isObject(reading)) fault(`${at} is not an object`, fix);
  checkKeys(at, reading, READING_FIELDS);
  const { ipa } = reading;
  if (ipa == null) fault(`${at} has no ipa`, fix);
  if (typeof ipa !== "string") fault(`${at}: its ipa is not a string`, fix);
}

/** The entries of `lexicon` in the form of the narrator, in its order. The theme checked each reading (`checkReading`). */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  return Object.entries(lexicon).map(([word, { ipa }]) => ({ word, ipa }));
}
