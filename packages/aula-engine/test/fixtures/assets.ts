// The `assets` of the tests: the files of this package, and the English G2P from the asset cache. Each
// read goes into `reads`, by its file name (with no hash).
import type { Assets } from "../../src/files.ts";
import { diskFiles, hostedFile } from "../page-engine.ts";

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
      reads.push(file.name.replace(/-[0-9a-f]{8}(?=\.)/, ""));
      return { _tag: "Right" as const, right: await hostedFile(file) };
    },
  };
}
