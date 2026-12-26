// The readings of words (#1132): of `pronounce`, and of the project lexicon
// (`theme.narration.lexicon`, issue #483), in the engine's form. The engine
// (crates/aula-narration/src/lexicon.rs) finds the words of the lexicon in each `say`.
import type { LexiconEntry } from "./generated/interfaces/aula-engine-engine.js";

/** How the voices say a word: `say` is the text that each voice says in place of the written word. */
export interface Reading {
  readonly say: string;
}

/** The project lexicon: each key is a written word, and each value is its reading. A kit
 * exports one, and a project spreads it into its own:
 * `lexicon: { ...lexicon, GB: { say: "Great Britain" } }`. */
export type Lexicon = Readonly<Record<string, Reading>>;

/** The form of a reading, for the hints. */
export const READING_FORM = '{ say: "words" }';

/** True for an object that is not an array. */
const isObject = (v: unknown): v is object => typeof v === "object" && v != null && !Array.isArray(v);

/** The problem of the shape of `reading` (a value from JavaScript with no types), or undefined
 * when it is a reading: a key that is not `say`, and a `say` that is not there or not a string. */
export function readingProblem(reading: unknown): string | undefined | null {
  if (!isObject(reading)) return "it is not an object";
  for (const key of Object.keys(reading)) {
    if (key !== "say") return `${JSON.stringify(key)} is not a key of a reading (say)`;
  }
  const say: unknown = "say" in reading ? reading.say : undefined;
  if (say == null) return "it has no say";
  return typeof say === "string" ? undefined : "its say is not a string";
}

const isReading = (reading: unknown): reading is Reading => readingProblem(reading) == null;

/** The entries of `lexicon` in the engine's form, in its order. A reading with the wrong shape
 * is left out: `badReadings` gives it. */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  const all: unknown = lexicon;
  if (!isObject(all)) return [];
  return Object.entries(all).flatMap(([word, reading]) => (isReading(reading) ? [{ word, say: reading.say }] : []));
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
