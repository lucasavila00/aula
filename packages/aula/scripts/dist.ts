// Completes dist/ after `tsc -p tsconfig.build.json` (`pnpm build`, run before packing):
// - tsc compiles src/ and the standard library (packages/aula-std/src) into dist/aula/src/ and
//   dist/aula-std/src/. This moves them to dist/ and dist/std/, and points their imports of
//   each other at the new places: `@beff/aula` ships the standard library as a built part.
// - the engine component (jco output), which tsc does not emit.
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

/** Moves the files of `from` into `to`, then deletes the folder `top`. */
function move(from: string, to: string, top: string): void {
  cpSync(from, to, { recursive: true });
  rmSync(top, { recursive: true });
}
move(join(DIST, "aula/src"), DIST, join(DIST, "aula"));
move(join(DIST, "aula-std/src"), join(DIST, "std"), join(DIST, "aula-std"));

/** Replaces `from` with `to` in the module `file`. */
function point(file: string, from: string, to: string): void {
  const text = readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`${file} has no import of ${from}`);
  writeFileSync(file, text.replaceAll(from, to));
}
// tsc keeps the `.ts` of a relative import in a declaration file.
point(join(DIST, "std.js"), '"../../aula-std/src/index.js"', '"./std/index.js"');
point(join(DIST, "std.d.ts"), '"../../aula-std/src/index.ts"', '"./std/index.ts"');
for (const file of readdirSync(join(DIST, "std"))) {
  const text = readFileSync(join(DIST, "std", file), "utf8");
  if (text.includes('"@beff/aula"')) point(join(DIST, "std", file), '"@beff/aula"', '"../index.js"');
}

cpSync(join(PACKAGE, "src/generated"), join(DIST, "generated"), { recursive: true });
// The jco output imports the host module by its source name.
const engine = join(DIST, "generated/aula.js");
writeFileSync(engine, readFileSync(engine, "utf8").replace('from "../host.ts"', 'from "../host.js"'));
