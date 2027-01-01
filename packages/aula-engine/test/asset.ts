// The files that a scene imports, for the tests: no module loader of the program makes them.
import type { Asset } from "../src/asset.ts";
import { FILE_USES } from "../src/generated/constants.ts";

/** The extensions of the files that a scene can load: the pictures, the clips and the fonts. An
 * import of a file with one of them gives an asset. */
export const ASSET_EXTENSIONS: readonly string[] = [...new Set(FILE_USES.flatMap((one) => one.extensions))];

/** The asset of `file`, as a module loader names it: the same value as the loader of the aula program
 * (crates/aula-runtime/src/load.rs) makes in the module of the file. */
export function fileAsset(file: string): Asset {
  return Object.freeze({ file, [Symbol.for("aula.asset")]: true });
}
