// Makes the commands of aula with no Node (`run(args, host)`, src/bare/run.ts):
// `pnpm build:bare` writes one self-contained ES module and the files that it reads at run time into
// crates/aula-cli/dist, for the `aula` program. It is a package folder as npm has it (its dist/ mirrors
// this package):
// - `dist/src/run.js`: the entry, with no import;
// - `dist/src/typescript.js`: the TypeScript compiler, which only the check of the types loads;
// - `dist/src/types/`: what that check reads: the options (`tsconfig.json`), the declarations of the language
//   (`lib/`) and those of the packages that aula gives to the videos (`node_modules/`);
// - `dist/src/*.wasm`: the Phonon runtime; `dist/src/generated/`: the engine and the G2P data;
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
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { build, type InputOptions, type Plugin } from "rolldown";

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

/** Writes the module with the source `entry` to `outfile`, with all that it imports in one file. Gives the
 * absolute paths of the files that it inlines. */
async function writeModule(
  outfile: string,
  entry: string,
  plugin: Plugin,
  minify: boolean,
  options: InputOptions,
): Promise<string[]> {
  const input = join(PACKAGE, "entry.ts");
  const { output } = await build({
    ...options,
    input,
    platform: "neutral",
    transform: { target: "es2024" },
    plugins: [
      { name: "entry", resolveId: (id) => (id === input ? id : null), load: (id) => (id === input ? entry : null) },
      plugin,
    ],
    output: { file: outfile, format: "esm", minify, codeSplitting: false },
  });
  const [{ imports, dynamicImports, moduleIds }] = output;
  const kept = [...imports, ...dynamicImports];
  if (kept.length > 0) throw new Error(`the commands with no Node import ${kept.join(", ")}`);
  return moduleIds;
}

/** Writes the module of the commands to `outfile`. Gives the files that it inlines. */
export const bundleBare = (outfile: string): Promise<string[]> =>
  writeModule(
    outfile,
    ENTRY,
    {
      name: "no-node",
      resolveId: (source) =>
        source.startsWith("node:") ? (NODE[source] ?? { id: source, external: true, moduleSideEffects: false }) : null,
      // The Phonon runtime writes a line about its model with `console.log`: it goes to stderr.
      transform: (code, id) =>
        id.endsWith("/phonon_tts.js")
          ? `const console = Object.create(globalThis.console, { log: { value: globalThis.console.error } });\n${code}`
          : null,
    },
    false,
    { resolve: { mainFields: ["module", "main"] } },
  );

/** Writes the module of the TypeScript compiler to `outfile`: its default export is the compiler. Gives the
 * files that it inlines. */
export const bundleTypeScript = (outfile: string): Promise<string[]> =>
  writeModule(
    outfile,
    `export { default } from "typescript";`,
    {
      name: "no-node",
      // The compiler loads these only when it finds Node, for the parts that aula does not use.
      resolveId: (source, _importer, { kind }) =>
        kind === "require-call" && /^[^./]/.test(source) ? `\0none:${source}` : null,
      load: (id) => (id.startsWith("\0none:") ? "module.exports = {};" : null),
    },
    true,
    { resolve: { mainFields: ["main"] } },
  );

/** Writes the folder that the check of the types reads into `out`. */
function writeTypes(out: string): void {
  cpSync(join(PACKAGE, "../../crates/aula-install/src/video-tsconfig.json"), join(out, "tsconfig.json"));
  const lib = dirname(fileURLToPath(import.meta.resolve("typescript")));
  const add = (name: string): void => {
    const file = `lib.${name}.d.ts`;
    if (existsSync(join(out, "lib", file))) return;
    cpSync(join(lib, file), join(out, "lib", file));
    const text = readFileSync(join(lib, file), "utf8");
    for (const [, more] of text.matchAll(/^\/\/\/ <reference lib="(.+)"/gm)) if (more != null) add(more);
  };
  // The language of the options, and what the declarations of @beff/aula add.
  for (const name of ["es2024", "esnext.disposable"]) add(name);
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
  await bundleTypeScript(join(src, "typescript.js"));
  writeTypes(join(src, "types"));
  const copy = (from: string, to: string): void => cpSync(from, join(out, to), { recursive: true });
  mkdirSync(join(src, "generated"), { recursive: true });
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
}
