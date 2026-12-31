// The paths of the files of src/generated/ that another package copies or reads: `aula-engine/built-files`. The engine
// build (engine-build.ts) writes the files. Some come from a crate: a package has no path to a crate, so the build copies
// the file.
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The folder of the files. It has each wasm file. */
export const GENERATED = fileURLToPath(new URL("../src/generated", import.meta.url));

/** The notices of the third-party code and data in the wasm files: the name of each file, its crate, and its path there. */
export const CRATE_NOTICES = [
  ["aula-text-to-words-NOTICE.txt", "aula-text-to-words", "NOTICE"],
  ["aula-voice-g2p-NOTICE.txt", "aula-voice-g2p", "NOTICE"],
  ["skia-pathops-NOTICE.txt", "aula-mobject", "NOTICE-skia"],
  ["fonts-OFL-NunitoSans.txt", "aula-mobject", "fonts/OFL.txt"],
  ["fonts-OFL-JetBrainsMono.txt", "aula-mobject", "fonts/OFL-JetBrainsMono.txt"],
  ["fonts-OFL-NotoSans.txt", "aula-mobject", "fonts/OFL-NotoSans.txt"],
] as const;

/** The name of the file with the licenses of the Rust crates in the wasm files. */
const RUST_LICENSES_FILE = "rust-crates-LICENSES.txt";

/** The path of that file. */
export const RUST_LICENSES = join(GENERATED, RUST_LICENSES_FILE);

/** The path of each license text of the wasm files, by its name: the notices, and the licenses of the Rust crates. */
export const NOTICE_FILES: Readonly<Record<string, string>> = Object.fromEntries([
  ...CRATE_NOTICES.map(([name]) => [name, join(GENERATED, "notices", name)]),
  [RUST_LICENSES_FILE, RUST_LICENSES],
]);

/** The path of the manifest of aula's host of files (crates/aula-cdn). */
export const HOSTED_LIST = join(GENERATED, "hosted.tsv");

/** The path of the interface of the engine component (crates/aula-engine). */
export const ENGINE_WIT = join(GENERATED, "engine.wit");
