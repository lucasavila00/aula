// Bundles the public entries of @beff/aula (`.`, `./vitest` and `./vite`) with @beff/aula-core inlined
// (Rolldown), and emits rolled-up types that do not import the private package. Copies the
// engine wasm and G2P data.
import { execFileSync } from "node:child_process";
import process from "node:process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { rolldown } from "rolldown";

function prop(obj: object, key: string): unknown {
  return Reflect.get(obj, key);
}
function stringProp(obj: object, key: string): string {
  const v = prop(obj, key);
  if (typeof v !== "string") throw new Error(`${key} is not a string`);
  return v;
}

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(PACKAGE, "../..");
const CORE = join(PACKAGE, "../aula-core");
const DIST = join(PACKAGE, "dist");
const require = createRequire(import.meta.url);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: CORE, stdio: "inherit" });
cpSync(join(CORE, "src/generated"), join(CORE, "dist/generated"), { recursive: true });

const entries = {
  index: join(PACKAGE, "src/index.ts"),
  vitest: join(PACKAGE, "src/vitest.ts"),
  vite: join(PACKAGE, "src/vite.ts"),
};

{
  await using bundle = await rolldown({
    input: entries,
    platform: "node",
    external: ["mathjax-full", /^mathjax-full\//],
  });
  await bundle.write({
    dir: DIST,
    format: "esm",
    entryFileNames: "[name].js",
    chunkFileNames: "[name]-[hash].js",
    sourcemap: true,
  });
}

const dtsBin = require.resolve("dts-bundle-generator/dist/bin/dts-bundle-generator.js");
// The plugin of the imported files: its types are its own (no type of the engine).
execFileSync(
  process.execPath,
  [
    dtsBin,
    join(PACKAGE, "src/vite.ts"),
    "-o",
    join(DIST, "vite.d.ts"),
    "--no-check",
    "--project",
    join(PACKAGE, "tsconfig.types.json"),
  ],
  { cwd: PACKAGE, stdio: "inherit" },
);
execFileSync(
  process.execPath,
  [
    dtsBin,
    // The same entry as the JS bundle, so the two export the same names. tsconfig.types.json
    // maps @beff/aula-core to its built .d.ts files, so the types inline it.
    join(PACKAGE, "src/index.ts"),
    "-o",
    join(DIST, "index.d.ts"),
    "--no-check",
    // Several core .d.ts files declare the same type names (Point in the WIT
    // files and in pointcloud, PathFunc in engine and utils, Mobject as both the
    // WIT class and the Manim type, …). With this on, dts-bundle-generator
    // renames the colliding nodes and warns that they will not be exported.
    // Public names users need are already on `m` and in src/index.ts.
    "--export-referenced-types",
    "false",
    "--project",
    join(PACKAGE, "tsconfig.types.json"),
  ],
  { cwd: PACKAGE, stdio: "inherit" },
);
// Side-effect Vitest setup: no value exports (oxlint forbids an empty `export {}` in sources).
writeFileSync(join(DIST, "vitest.d.ts"), "export {};\n");
// The modules of the imported files (`import logo from "./logo.svg"`): the rolled-up types do not
// keep the reference of src/index.ts, so the index of dist references its copy.
cpSync(join(PACKAGE, "src/files.d.ts"), join(DIST, "files.d.ts"));
const reference = '/// <reference path="./files.d.ts" />\n';
const types = readFileSync(join(DIST, "index.d.ts"), "utf8");
if (!types.startsWith(reference)) writeFileSync(join(DIST, "index.d.ts"), reference + types);

cpSync(join(CORE, "src/generated"), join(DIST, "generated"), { recursive: true });

const LICENSES: Record<string, string> = {
  "aula-g2p-NOTICE.txt": "crates/aula-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-g2p/espeak/COPYING",
  "skia-pathops-NOTICE.txt": "crates/aula-core/NOTICE-skia",
  "fonts-OFL-NunitoSans.txt": "crates/aula-core/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-core/fonts/OFL-JetBrainsMono.txt",
  "fonts-OFL-NotoSans.txt": "crates/aula-core/fonts/OFL-NotoSans.txt",
};
for (const [name, from] of Object.entries(LICENSES)) {
  cpSync(join(ROOT, from), join(DIST, "licenses", name));
}

const pkgRaw: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof pkgRaw !== "object" || pkgRaw === null) throw new Error("package.json is not an object");
const pkg = {
  name: stringProp(pkgRaw, "name"),
  version: stringProp(pkgRaw, "version"),
  type: stringProp(pkgRaw, "type"),
  description: stringProp(pkgRaw, "description"),
  license: stringProp(pkgRaw, "license"),
  repository: prop(pkgRaw, "repository"),
  engines: prop(pkgRaw, "engines"),
};
/** The version of `mathjax-full` that aula-core depends on. */
function coreMathjaxVersion(): string {
  const corePkg: unknown = require(join(CORE, "package.json"));
  if (typeof corePkg !== "object" || corePkg === null) throw new Error("aula-core package.json missing");
  const deps = prop(corePkg, "dependencies");
  if (typeof deps !== "object" || deps === null) throw new Error("aula-core has no dependencies");
  return stringProp(deps, "mathjax-full");
}
const published = {
  name: pkg.name,
  version: pkg.version,
  type: pkg.type,
  description: pkg.description,
  license: pkg.license,
  repository: pkg.repository,
  files: ["dist", "README.md", "CHANGELOG.md"],
  exports: {
    ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    "./vitest": { types: "./dist/vitest.d.ts", default: "./dist/vitest.js" },
    "./vite": { types: "./dist/vite.d.ts", default: "./dist/vite.js" },
  },
  engines: pkg.engines,
  dependencies: {
    "mathjax-full": coreMathjaxVersion(),
  },
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");

for (const file of readdirSync(DIST)) {
  if (!file.endsWith(".js") && !file.endsWith(".d.ts") && file !== "package.publish.json") continue;
  const body = readFileSync(join(DIST, file), "utf8");
  if (body.includes("@beff/aula-core")) throw new Error(`${file} still names @beff/aula-core`);
}

console.log("built @beff/aula into dist/");
