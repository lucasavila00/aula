// The text files of the engine for the tests: the G2P data files of this package, and the files of
// the pt-BR and es taggers from the data of their crate. Each read goes into `reads`, by its name.
import { readFile } from "node:fs/promises";

import { readG2pFile } from "../../src/capability.ts";
import type { TextFiles } from "../../src/load.ts";

const TAGGERS = new URL("../../../../crates/aula-voice-g2p/data/", import.meta.url);
const CODE = { "pt-BR": "pt", es: "es" } as const;

/** The text files, and the name of each file that was read, in the order of the reads: a G2P data
 * file by its name, a tagger by its language. */
export function countingTextFiles(): TextFiles & { readonly reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    g2pFile: (name) => {
      reads.push(name);
      return readG2pFile((url) => readFile(url), name);
    },
    taggerFiles: async (language) => {
      reads.push(language);
      return {
        weights: await readFile(new URL(`tagger_${CODE[language]}.bin`, TAGGERS)),
        labels: await readFile(new URL(`labels_${CODE[language]}.txt`, TAGGERS)),
      };
    },
  };
}
