// Makes the build of aula with no Node (`build(files)`, src/build-files/build-files.ts):
// `node scripts/build-files.ts <out>` writes one self-contained ES module and the files that it
// reads at run time into `<out>`, a package folder as npm has it (dist/ mirrors this package):
// - `dist/src/build-files.js`: the entry, with no import;
// - `dist/src/*.wasm`: esbuild and the renderer; `dist/src/generated/`: the engine and the G2P data;
// - `dist/web/site/`: the player, for the site;
// - `package.json`: the version.
//
// A bare V8 context has no Node. So the build puts path-browserify in place of `node:path`, and
// src/build-files/node-url.ts in place of `node:url`. A module of the CLI may
// import another part of Node for a function that the entry does not use: the bundler drops the function
// and the import. An import of Node that stays stops this script.
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import * as esbuild from "esbuild-wasm";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const NODE_URL = join(PACKAGE, "src/build-files/node-url.ts");
const ENGINE = join(PACKAGE, "../aula-engine/src/generated");

/** The entry of the bundle: the videos get the same `@beff/aula` and `@beff/aula-method` as the build. */
const ENTRY = `
import * as aula from "@beff/aula";
import * as method from "../aula-method/src/index.ts";
import * as entry from "./src/build-files/build-files.ts";
export const provided = { "@beff/aula": aula, "@beff/aula-method": method };
export const build = (files, host) => entry.build(files, host, provided);
export const cdnFiles = (files, host) => entry.cdnFiles(files, host, provided);
`;

/** Writes the package folder of the build with no Node into `out`. */
export async function writeBuildFiles(out: string): Promise<void> {
  const src = join(out, "dist/src");
  const { metafile } = await esbuild.build({
    absWorkingDir: PACKAGE,
    stdin: { contents: ENTRY, resolveDir: PACKAGE, loader: "ts" },
    outfile: join(src, "build-files.js"),
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    target: "es2024",
    inject: [join(PACKAGE, "src/build-files/globals.ts")],
    metafile: true,
    logLevel: "warning",
    plugins: [
      {
        name: "no-node",
        setup(build) {
          build.onResolve({ filter: /^node:/ }, ({ path }) => {
            if (path === "node:path") return { path: fileURLToPath(import.meta.resolve("path-browserify")) };
            if (path === "node:url") return { path: NODE_URL };
            return { path, external: true, sideEffects: false };
          });
        },
      },
    ],
  });
  const kept = Object.values(metafile.outputs).flatMap((output) => output.imports.map((one) => one.path));
  if (kept.length > 0) throw new Error(`the build with no Node imports ${kept.join(", ")}`);

  const copy = (from: string, to: string): void => cpSync(from, join(out, to), { recursive: true });
  mkdirSync(join(src, "generated"), { recursive: true });
  copy(join(PACKAGE, "package.json"), "package.json");
  copy(fileURLToPath(import.meta.resolve("esbuild-wasm/esbuild.wasm")), "dist/src/esbuild.wasm");
  for (const name of readdirSync(join(PACKAGE, "src/generated"))) {
    if (name.endsWith(".wasm")) copy(join(PACKAGE, "src/generated", name), join("dist/src", name));
  }
  for (const name of readdirSync(ENGINE)) {
    if (/\.(wasm|bin)$/.test(name)) copy(join(ENGINE, name), join("dist/src/generated", name));
  }
  cpSync(join(PACKAGE, "web/site"), join(out, "dist/web/site"), {
    recursive: true,
    filter: (from) => !from.split(sep).includes(".vite"),
  });
}

if (import.meta.main) {
  const [out] = process.argv.slice(2);
  if (out == null) throw new Error("usage: node scripts/build-files.ts <out>");
  await writeBuildFiles(resolve(out));
  await esbuild.stop();
}
