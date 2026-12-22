// The `assets` of the tests: the files of this package, and the hosted files of the pt-BR and es
// taggers from the data of their crate. Each read goes into `reads`, by its file name
// (with no hash).
import { readFile } from "node:fs/promises";

import type { Assets } from "../../src/files.ts";
import { packagedFiles } from "../../src/node.ts";

const TAGGERS = new URL("../../../../crates/aula-voice-g2p/data/", import.meta.url);

/** The file name at the end of `path`. */
const nameOf = (path: string): string => path.split("/").at(-1) ?? path;

/** The assets of the fixture files, and the name of each file that was read, in the order of the
 * reads. */
export function countingAssets(): Assets & { readonly reads: string[] } {
  const reads: string[] = [];
  const files = packagedFiles((url) => readFile(url));
  return {
    reads,
    packaged: (url) => {
      reads.push(nameOf(url.href));
      return files.packaged(url);
    },
    wasm: (url) => {
      reads.push(nameOf(url.href));
      return files.wasm(url);
    },
    hosted: (file) => {
      const name = file.name.replace(/-[0-9a-f]{8}(?=\.)/, "");
      reads.push(name);
      return readFile(new URL(name, TAGGERS)).then((bytes) => ({ _tag: "Right" as const, right: bytes }));
    },
  };
}
