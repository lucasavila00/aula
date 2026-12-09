// The project lexicon (`defineProject({ lexicon })`, issue #483) in the engine's form. The
// engine (crates/aula-wasm/src/lexicon.rs) finds its words in each `say`. It gives one reading
// for each provider of voices (#1071): `aula` and `phonon`.
import type { Reading, TextReading } from "./engine.ts";
import type {
  LexiconEntry,
  Pronunciation as RawReading,
  WordReadings as RawReadings,
} from "./generated/interfaces/aula-engine-engine.js";

/** The project lexicon: one table for each provider of voices. Each key is a written word, and
 * each value is its reading for the voices of that provider. `aula` takes `{ say }` or
 * `{ phonemes }`; `phonon` reads text, so it takes only `{ say }`. A provider with no reading for
 * a word reads the word as written. A kit exports one, and a project spreads each table into its
 * own: `lexicon: { aula: { ...kit.aula }, phonon: { ...kit.phonon } }`. */
export interface Lexicon {
  readonly aula?: Readonly<Record<string, Reading>>;
  readonly phonon?: Readonly<Record<string, TextReading>>;
}

/** The providers of voices that a lexicon and `pronounce` give readings for. */
const PROVIDERS = ["aula", "phonon"] as const;

/** An `aula` reading in the engine's form, or undefined when it is not `{ say: string }` or
 * `{ phonemes: string }` (a value from JavaScript with no types). */
export function rawReading(reading: unknown): RawReading | undefined {
  if (typeof reading !== "object" || reading === null || Object.keys(reading).length !== 1) return undefined;
  if ("say" in reading && typeof reading.say === "string") return { tag: "words", val: reading.say };
  if ("phonemes" in reading && typeof reading.phonemes === "string") return { tag: "phonemes", val: reading.phonemes };
  return undefined;
}

/** A `phonon` reading (its words), or undefined when it is not `{ say: string }`. */
export function rawText(reading: unknown): string | undefined {
  const raw = rawReading(reading);
  return raw?.tag === "words" ? raw.val : undefined;
}

/** The table of `provider` in `lexicon`, as entries; none when the table is not an object. */
function table(lexicon: unknown, provider: (typeof PROVIDERS)[number]): [string, unknown][] {
  if (typeof lexicon !== "object" || lexicon === null) return [];
  const value: unknown = Object.entries(lexicon).find(([key]) => key === provider)?.[1];
  return typeof value === "object" && value !== null ? Object.entries(value) : [];
}

/** The entries of `lexicon` in the engine's form: each word with its reading for each provider,
 * in the order of the `aula` table, then the words that only `phonon` has. A reading with the
 * wrong form is left out: `badReadings` gives it. */
export function lexiconEntries(lexicon: Lexicon): LexiconEntry[] {
  const readings = new Map<string, RawReadings>();
  const at = (word: string): RawReadings => {
    const found = readings.get(word);
    if (found !== undefined) return found;
    const made: RawReadings = {};
    readings.set(word, made);
    return made;
  };
  for (const [word, reading] of table(lexicon, "aula")) {
    const raw = rawReading(reading);
    if (raw !== undefined) at(word).aula = raw;
  }
  for (const [word, reading] of table(lexicon, "phonon")) {
    const raw = rawText(reading);
    if (raw !== undefined) at(word).phonon = raw;
  }
  return [...readings].map(([word, reading]) => ({ word, reading }));
}

/** The problems of the shape of `lexicon` (a value from JavaScript with no types), each a
 * message and a hint: a key that is not a provider (the old flat lexicon), a table that is not
 * an object, and a reading with the wrong form for its provider. */
export function badReadings(lexicon: unknown): { message: string; hint: string }[] {
  const shape = 'lexicon: { aula: { word: { say: "…" } or { phonemes: "…" } }, phonon: { word: { say: "…" } } }';
  if (typeof lexicon !== "object" || lexicon === null) {
    return [{ message: "lexicon: give an object with a table for each provider", hint: shape }];
  }
  const out: { message: string; hint: string }[] = [];
  for (const [key, value] of Object.entries(lexicon)) {
    if (!(PROVIDERS as readonly string[]).includes(key)) {
      out.push({
        message: `lexicon: ${JSON.stringify(key)} is not a provider of voices (aula or phonon)`,
        hint: `give one table for each provider: ${shape}`,
      });
    } else if (typeof value !== "object" || value === null) {
      out.push({ message: `lexicon.${key}: give an object of words and their readings`, hint: shape });
    }
  }
  for (const [word, reading] of table(lexicon, "aula")) {
    if (rawReading(reading) === undefined) {
      out.push({
        message: `lexicon.aula: the reading of ${JSON.stringify(word)} is not { say: string } or { phonemes: string }`,
        hint: 'give the reading as { say: "words" } or { phonemes: "fˈQnimz" }, as for pronounce',
      });
    }
  }
  for (const [word, reading] of table(lexicon, "phonon")) {
    if (rawText(reading) === undefined) {
      out.push({
        message: `lexicon.phonon: the reading of ${JSON.stringify(word)} is not { say: string }`,
        hint: 'the voices of Phonon read text: give the reading as { say: "words" }',
      });
    }
  }
  return out;
}
