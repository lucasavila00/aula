// Makes the commands of aula with no Node (`run(command, host)` and `serve(start, host)`, src/bare/run.ts):
// `pnpm build:bare` writes one self-contained ES module and the files that it reads at run time into
// crates/aula-cli/dist, for the `aula` program. It is a package folder as npm has it (its dist/ mirrors
// this package):
// - `dist/src/run.js`: the entry, with no import;
// - `dist/src/types/node_modules/`: the declarations of the packages that aula gives to the videos, for the check of
//   the types;
// - `dist/src/generated/`: the engine and the G2P data;
// - `dist/web/site/`: the player, for the site;
// - `package.json`: the version.
//
// The module needs these globals of its host, next to JavaScript and WebAssembly: `TextEncoder`,
// `TextDecoder` (UTF-8 and UTF-16), `URL`, `performance.now`, `setTimeout`, `clearTimeout`,
// `crypto.getRandomValues`, `crypto.subtle.digest` (SHA-256) and `console`.
//
// A bare V8 context has no Node. So the build puts path-browserify in place of `node:path`, and
// src/bare/node-url.ts in place of `node:url`. A module of the CLI may
// import another part of Node for a function that the entry does not use: the bundler drops the function
// and the import. An import of Node that stays stops this script.
import { execFileSync } from "node:child_process";
import { isAscii } from "node:buffer";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { build, type Plugin } from "rolldown";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
/** The module in place of each module of Node that the bundle needs. */
const NODE: Readonly<Record<string, string>> = {
  "node:path": fileURLToPath(import.meta.resolve("path-browserify")),
  "node:url": join(PACKAGE, "src/bare/node-url.ts"),
};
const ENGINE = join(PACKAGE, "../aula-engine/src/generated");

/** The name of the WebAssembly of the program. */
const OWN = "aulaWebAssembly";

/** The entry of the bundle: the videos get the `@beff/aula` and the `@beff/aula-method` of the commands (`provided`). */
const ENTRY = `
import * as aula from "@beff/aula";
import * as method from "../aula-method/src/index.ts";
export const provided = { "@beff/aula": aula, "@beff/aula-method": method };
export { drawing } from "./src/bare/drawing.ts";
export { run, serve } from "./src/bare/run.ts";
`;

/** No module of Node: the ones of `NODE` in place of those that the code uses. */
const NO_NODE: Plugin = {
  name: "no-node",
  resolveId: (source) =>
    source.startsWith("node:") ? (NODE[source] ?? { id: source, external: true, moduleSideEffects: false }) : null,
};

/** Writes the module of the commands to `outfile`, with all that it imports in one file. Gives the absolute paths of the
 * files that it inlines. The file has only ASCII characters, and the others are escapes: V8 then reads its text in the
 * memory of the program, with no copy (crates/aula-runtime/src/modules.rs). */
export async function bundleBare(outfile: string): Promise<string[]> {
  const input = join(PACKAGE, "entry.ts");
  const entry: Plugin = {
    name: "entry",
    resolveId: (id) => (id === input ? id : null),
    load: (id) => (id === input ? ENTRY : null),
  };
  const { output } = await build({
    input,
    platform: "neutral",
    resolve: { mainFields: ["module", "main"] },
    // The program removes the global WebAssembly before the code of a project runs: aula keeps it in the constant `OWN`.
    transform: { target: "es2024", define: { "globalThis.WebAssembly": OWN, WebAssembly: OWN } },
    plugins: [NO_NODE, entry],
    output: {
      file: outfile,
      format: "esm",
      codeSplitting: false,
      charset: "ascii",
      intro: `const ${OWN} = globalThis.WebAssembly;`,
      // A comment has no escape.
      comments: { jsdoc: false },
    },
  });
  const [{ imports, dynamicImports, moduleIds }] = output;
  const kept = [...imports, ...dynamicImports];
  if (kept.length > 0) throw new Error(`the commands import ${kept.join(", ")}`);
  if (!isAscii(readFileSync(outfile))) throw new Error(`${outfile} has a character that is not ASCII`);
  return moduleIds;
}

/** Writes the declarations of the packages that aula gives to the videos into `out`. */
function writeTypes(out: string): void {
  for (const name of ["aula", "aula-method"]) {
    execFileSync("pnpm", ["--silent", "build"], { cwd: join(PACKAGE, "..", name), stdio: "inherit" });
    const to = join(out, "node_modules/@beff", name);
    cpSync(join(PACKAGE, "..", name, "dist"), join(to, "dist"), { recursive: true });
    cpSync(join(PACKAGE, "..", name, "package.publish.json"), join(to, "package.json"));
  }
  const diy = fileURLToPath(new URL("../..", import.meta.resolve("@beff/diy")));
  const to = join(out, "node_modules/@beff/diy");
  cpSync(join(diy, "package.json"), join(to, "package.json"));
  cpSync(join(diy, "dist/types"), join(to, "dist/types"), {
    recursive: true,
    filter: (from) => !from.endsWith(".map"),
  });
}

/** Writes the package folder of the commands with no Node into `out`. */
async function writeBare(out: string): Promise<void> {
  const src = join(out, "dist/src");
  await bundleBare(join(src, "run.js"));
  writeTypes(join(src, "types"));
  const copy = (from: string, to: string): void => cpSync(from, join(out, to), { recursive: true });
  mkdirSync(join(src, "generated"), { recursive: true });
  for (const name of readdirSync(ENGINE)) {
    if (/\.(wasm|bin)$/.test(name)) copy(join(ENGINE, name), join("dist/src/generated", name));
  }
  cpSync(join(PACKAGE, "web/site"), join(out, "dist/web/site"), {
    recursive: true,
    filter: (from) => !from.split(sep).includes(".vite"),
  });
  // Last: a folder that has it is complete (crates/aula-cli/build.rs).
  copy(join(PACKAGE, "package.json"), "package.json");
}

if (import.meta.main) {
  const out = join(PACKAGE, "../../crates/aula-cli/dist");
  rmSync(out, { recursive: true, force: true });
  await writeBare(out);
}
