// The `assets` of the tests: the files of this package. Each read goes into `reads`, by its
// file name.
import type { Assets } from "../../src/files.ts";
import { diskFiles } from "../page-engine.ts";

/** The file name at the end of `path`. */
const nameOf = (path: string): string => path.split("/").at(-1) ?? path;

/** The assets of the fixture files, and the name of each file that was read, in the order of the
 * reads. */
export function countingAssets(): Assets & { readonly reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    packaged: (url) => {
      reads.push(nameOf(url.href));
      return diskFiles.packaged(url);
    },
    wasm: (url) => {
      reads.push(nameOf(url.href));
      return diskFiles.wasm(url);
    },
    hosted: async (file) => {
      reads.push(file.name);
      return { _tag: "Left", left: `the tests have no hosted file ${file.name}` };
    },
  };
}
