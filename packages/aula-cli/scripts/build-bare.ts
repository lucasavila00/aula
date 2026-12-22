// Makes the commands of aula with no Node (`run(args, host)`, src/bare/run.ts):
// `pnpm build:bare` writes one self-contained ES module and the files that it reads at run time into
// crates/aula-cli/dist, for the `aula` program. It is a package folder as npm has it (its dist/ mirrors
// this package):
// - `dist/src/run.js`: the entry, with no import;
// - `dist/src/*.wasm`: esbuild and the Phonon runtime; `dist/src/generated/`: the engine and the G2P data;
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
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
/** The module in place of each module of Node that the bundle needs. */
const NODE: Readonly<Record<string, string>> = {
  "node:path": fileURLToPath(import.meta.resolve("path-browserify")),
  "node:url": join(PACKAGE, "src/bare/node-url.ts"),
};
const ENGINE = join(PACKAGE, "../aula-engine/src/generated");

/** The entry of the bundle: the videos get the `@beff/aula` and the `@beff/aula-method` of the commands. */
const ENTRY = `
import * as aula from "@beff/aula";
import * as method from "../aula-method/src/index.ts";
import * as entry from "./src/bare/run.ts";
export const provided = { "@beff/aula": aula, "@beff/aula-method": method };
export const run = (args, host) => entry.run(args, host, provided);
`;

/** Writes the module of the commands to `outfile`. Gives the files that it inlines, from the folder of
 * this package. */
export async function bundleBare(outfile: string): Promise<string[]> {
  const { metafile } = await esbuild.build({
    absWorkingDir: PACKAGE,
    stdin: { contents: ENTRY, resolveDir: PACKAGE, loader: "ts" },
    outfile,
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    target: "es2024",
    inject: [join(PACKAGE, "src/bare/globals.ts")],
    metafile: true,
    logLevel: "warning",
    plugins: [
      {
        name: "no-node",
        setup(build) {
          build.onResolve({ filter: /^node:/ }, ({ path }) => {
            const instead = NODE[path];
            if (instead != null) return { path: instead };
            return { path, external: true, sideEffects: false };
          });
          // The Phonon runtime writes a line about its model with `console.log`: it goes to stderr.
          build.onLoad({ filter: /phonon_tts\.js$/ }, ({ path }) => ({
            contents: `const console = Object.create(globalThis.console, { log: { value: globalThis.console.error } });\n${readFileSync(path, "utf8")}`,
          }));
        },
      },
    ],
  });
  const kept = Object.values(metafile.outputs).flatMap((output) => output.imports.map((one) => one.path));
  if (kept.length > 0) throw new Error(`the commands with no Node import ${kept.join(", ")}`);
  return Object.keys(metafile.inputs);
}

/** Writes the package folder of the commands with no Node into `out`. */
async function writeBare(out: string): Promise<void> {
  const src = join(out, "dist/src");
  await bundleBare(join(src, "run.js"));
  const copy = (from: string, to: string): void => cpSync(from, join(out, to), { recursive: true });
  mkdirSync(join(src, "generated"), { recursive: true });
  copy(fileURLToPath(import.meta.resolve("esbuild-wasm/esbuild.wasm")), "dist/src/esbuild.wasm");
  const phonon = "phonon_tts_simd_bg.wasm";
  copy(fileURLToPath(import.meta.resolve(`phonon-tts/wasm/${phonon}`)), `dist/src/${phonon}`);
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
  await esbuild.stop();
}
