// The files of src/generated/ that another package copies or reads: `aula-engine/built-files`. The engine build
// (engine-build.ts) writes them. Some come from a crate: a package has no path to a crate, so the build copies the file, and
// cargo tells it the folder of the crate.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { RUST_LICENSES_FILE } from "./rust-licenses.ts";

const GENERATED = fileURLToPath(new URL("../src/generated", import.meta.url));

/** The notices of the third-party code and data in the wasm files: the name of each file, its crate, and its path there. */
const CRATE_NOTICES = [
  ["aula-spoken-NOTICE.txt", "aula-spoken", "NOTICE"],
  ["aula-voice-g2p-NOTICE.txt", "aula-voice-g2p", "NOTICE"],
  ["skia-pathops-NOTICE.txt", "aula-mobject", "NOTICE-skia"],
  ["fonts-OFL-NunitoSans.txt", "aula-mobject", "fonts/OFL.txt"],
  ["fonts-OFL-JetBrainsMono.txt", "aula-mobject", "fonts/OFL-JetBrainsMono.txt"],
  ["fonts-OFL-NotoSans.txt", "aula-mobject", "fonts/OFL-NotoSans.txt"],
] as const;

const notice = (name: string): string => join(GENERATED, "notices", name);

/** The path of each license text of the wasm files, by its name: the notices, and the licenses of the Rust crates. */
export const NOTICE_FILES: Readonly<Record<string, string>> = Object.fromEntries([
  ...CRATE_NOTICES.map(([name]) => [name, notice(name)]),
  [RUST_LICENSES_FILE, join(GENERATED, RUST_LICENSES_FILE)],
]);

/** The path of the manifest of aula's host of files (crates/aula-cdn). */
export const HOSTED_LIST = join(GENERATED, "hosted.tsv");

/** The path of the interface of the engine component (crates/aula-engine). */
export const ENGINE_WIT = join(GENERATED, "engine.wit");

/** The paths of the wasm files. */
export const wasmFiles = (): string[] =>
  readdirSync(GENERATED)
    .filter((name) => name.endsWith(".wasm"))
    .map((name) => join(GENERATED, name));

/** Copies the files of the crates of the checkout `root`. */
export function copyCrateFiles(root: string): void {
  const args = ["metadata", "--format-version", "1", "--locked", "--no-deps"];
  const { packages }: { packages: { name: string; manifest_path: string }[] } = JSON.parse(
    execFileSync("cargo", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 }),
  );
  const folders = new Map(packages.map((crate) => [crate.name, dirname(crate.manifest_path)]));
  const copy = (crate: string, file: string, to: string): void => {
    const folder = folders.get(crate);
    if (folder == null) throw new Error(`the workspace has no crate ${crate}`);
    copyFileSync(join(folder, file), to);
  };
  mkdirSync(join(GENERATED, "notices"), { recursive: true });
  for (const [name, crate, file] of CRATE_NOTICES) copy(crate, file, notice(name));
  copy("aula-cdn", "hosted.tsv", HOSTED_LIST);
  copy("aula-engine", "wit/engine.wit", ENGINE_WIT);
}
