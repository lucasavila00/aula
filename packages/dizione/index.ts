// dizione, the text front end of tiny-voca: English text to phoneme ids and a stress value for
// each id. The JavaScript in src/ is tiny-voca's own port of dizione, copied as it is (NOTICE).
// This file is aula's typed door to it.

import { fromGGUF } from "./src/engine.js";
import { readGGUF } from "./src/gguf.js";

/** The phonemes of one text: each symbol (`<bos>`, `<sp>` between words, `<eos>`,
 * punctuation and phones), its id in the model's vocabulary and its stress (0 none, 1 primary,
 * 2 secondary). */
export interface Phonemes {
  symbols: string[];
  ids: number[];
  stress: number[];
}

/** The phonemes of `text`, or null when it has nothing to pronounce (only signs, or another
 * script). */
export type Phonemize = (text: string) => Phonemes | null;

/** The message of dizione's error for a text with nothing to pronounce. */
const NOTHING = "the text has nothing to pronounce";

export { PHONEMIZER_BYTES, PHONEMIZER_SHA256 } from "./tables.ts";

/** dizione with the data of `file`: a GGUF file that has the phonemizer tables. That is
 * `phonemizer.gguf` of this package (its SHA-256 is `PHONEMIZER_SHA256`), or the tiny-voca file
 * that it comes from (tables.ts). Each call reads the text alone. */
export async function phonemizerOf(file: ArrayBuffer): Promise<Phonemize> {
  const phonemizer = await fromGGUF(readGGUF(file));
  return (text) => {
    // dizione reports a text with nothing to pronounce only by a throw.
    try {
      const { symbols, ids, stress } = phonemizer.phonemize(text);
      return { symbols, ids, stress };
    } catch (error) {
      if (error instanceof Error && error.message === NOTHING) return null;
      throw error;
    }
  };
}
