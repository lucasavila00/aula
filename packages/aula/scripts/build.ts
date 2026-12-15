// Bundles the public entries of @beff/aula (`.` and `./node`) with aula-engine inlined (Rolldown),
// and emits one .d.ts for each module, with the declarations of aula-engine in dist/engine/, so
// the types do not import the private package. Copies the engine wasm and G2P data.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { rolldown } from "rolldown";

function stringProp(obj: object, key: string): string {
  const v = Reflect.get(obj, key);
  if (typeof v !== "string") throw new Error(`${key} is not a string`);
  return v;
}

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const ROOT = join(PACKAGE, "../..");
const ENGINE = join(PACKAGE, "../aula-engine");
const DIST = join(PACKAGE, "dist");
const require = createRequire(import.meta.url);

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: ENGINE, stdio: "inherit" });
cpSync(join(ENGINE, "src/generated"), join(ENGINE, "dist/generated"), { recursive: true });

const entries = {
  index: join(PACKAGE, "src/index.ts"),
  node: join(PACKAGE, "src/node.ts"),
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

// One .d.ts for each module of src/ (tsc, with the `@internal` declarations stripped), and the
// declarations of aula-engine in dist/engine/, which the "aula-engine" imports name.
execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: PACKAGE, stdio: "inherit" });
cpSync(join(ENGINE, "dist"), join(DIST, "engine"), {
  recursive: true,
  filter: (from) => statSync(from).isDirectory() || from.endsWith(".d.ts"),
});
for (const file of readdirSync(DIST)) {
  if (!file.endsWith(".d.ts")) continue;
  const body = readFileSync(join(DIST, file), "utf8");
  writeFileSync(
    join(DIST, file),
    body
      .replaceAll('from "aula-engine"', 'from "./engine/index.js"')
      // tsc names the reference of src/index.ts from dist/: the copy is next to it.
      .replace('/// <reference path="../src/files.d.ts"', '/// <reference path="./files.d.ts"'),
  );
}
// The modules of the imported files (`import logo from "./logo.svg"`), which src/index.ts references.
cpSync(join(PACKAGE, "src/files.d.ts"), join(DIST, "files.d.ts"));

cpSync(join(ENGINE, "src/generated"), join(DIST, "generated"), {
  recursive: true,
  filter: (from) => !from.endsWith(".d.ts"),
});

const LICENSES: Record<string, string> = {
  "aula-voice-g2p-NOTICE.txt": "crates/aula-voice-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-voice-g2p/espeak/COPYING",
  "skia-pathops-NOTICE.txt": "crates/aula-mobject/NOTICE-skia",
  "fonts-OFL-NunitoSans.txt": "crates/aula-mobject/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-mobject/fonts/OFL-JetBrainsMono.txt",
  "fonts-OFL-NotoSans.txt": "crates/aula-mobject/fonts/OFL-NotoSans.txt",
};
for (const [name, from] of Object.entries(LICENSES)) {
  cpSync(join(ROOT, from), join(DIST, "licenses", name));
}

const pkgRaw: unknown = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
if (typeof pkgRaw !== "object" || pkgRaw == null) throw new Error("package.json is not an object");
const pkg = {
  name: stringProp(pkgRaw, "name"),
  version: stringProp(pkgRaw, "version"),
  type: stringProp(pkgRaw, "type"),
  description: stringProp(pkgRaw, "description"),
  license: stringProp(pkgRaw, "license"),
  repository: Reflect.get(pkgRaw, "repository"),
  engines: Reflect.get(pkgRaw, "engines"),
};
/** The version of `mathjax-full` that aula-engine depends on. */
function coreMathjaxVersion(): string {
  const corePkg: unknown = require(join(ENGINE, "package.json"));
  if (typeof corePkg !== "object" || corePkg == null) throw new Error("aula-engine package.json missing");
  const deps = Reflect.get(corePkg, "dependencies");
  if (typeof deps !== "object" || deps == null) throw new Error("aula-engine has no dependencies");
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
    "./node": { types: "./dist/node.d.ts", default: "./dist/node.js" },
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
  if (body.includes('"aula-engine"')) throw new Error(`${file} still imports aula-engine`);
}

console.log("built @beff/aula into dist/");
