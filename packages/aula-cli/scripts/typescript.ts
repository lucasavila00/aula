// The native TypeScript that the aula program starts for the types of the videos (ADR 51): the program `tsc` and its
// `lib.*.d.ts` files, the types of the language, in the folder `typescript` next to the program. They come from
// the npm package of a system, `@typescript/typescript-<system>`: package.json of this package pins the exact version, because
// the messages of its API can change with each release (crates/aula-runtime/src/types/client.rs).
//
// `node packages/aula-cli/scripts/typescript.ts <system> <folder>` (pack-program.sh) writes it into <folder>.
import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";

/** The npm package of the TypeScript for `system`, for example `linux-x64`. */
export const typescriptPackage = (system: string): string =>
  path.join(import.meta.dirname, "../node_modules/@typescript", `typescript-${system}`);

/** Writes the TypeScript for `system` into the folder `typescript` of `folder`. */
export function writeTypescript(system: string, folder: string): void {
  const from = path.join(typescriptPackage(system), "lib");
  const to = path.join(folder, "typescript");
  // New files: the old program can be running.
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (name === "tsc" || /^lib\..*\.ts$/.test(name)) cpSync(path.join(from, name), path.join(to, name));
  }
}

if (import.meta.main) {
  const [system, folder] = process.argv.slice(2);
  if (system == null || folder == null) throw new Error("usage: typescript.ts <system> <folder>");
  writeTypescript(system, folder);
}
