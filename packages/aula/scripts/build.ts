// Bundles the public entries of @beff/aula (`.` and `./node`) with aula-engine inlined
// (Rolldown),
// and emits one .d.ts for each module, with the declarations of aula-engine in dist/engine/, so
// the types do not import the private package. Copies the engine wasm and G2P data.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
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

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: ENGINE, stdio: "inherit" });
cpSync(join(ENGINE, "src/generated"), join(ENGINE, "dist/generated"), { recursive: true });

const entries = {
  index: join(PACKAGE, "src/index.ts"),
  node: join(PACKAGE, "src/node.ts"),
  // MathJax, at a fixed name next to the entries: Node loads it with `require` at the first
  // formula (`requireTex` of aula-engine). It is not an entry of the package.
  "tex-mathjax": join(ENGINE, "src/tex-mathjax.ts"),
};

{
  await using bundle = await rolldown({
    input: entries,
    platform: "node",
    // A dependency of the package: the project and aula share one copy of DIY.
    external: ["@beff/diy"],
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
for (const file of readdirSync(DIST, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".d.ts")) continue;
  const at = join(DIST, file);
  const body = readFileSync(at, "utf8");
  const engine = relative(dirname(at), join(DIST, "engine/index.js")).split(sep).join("/");
  const specifier = engine.startsWith(".") ? engine : `./${engine}`;
  writeFileSync(
    at,
    body
      .replaceAll('from "aula-engine"', `from "${specifier}"`)
      // tsc keeps the `.ts` of a relative import in a declaration; NodeNext and the package
      // checks load the `.js` next to it. Only a declaration's `from` lines, not its comments.
      .replace(/^(\s*(?:(?:import|export)\b[^\n]*?|\})\s+from\s+["'])(\.{1,2}\/[^"']+)\.ts(["'])/gm, "$1$2.js$3")
      // tsc names the reference of src/index.ts from dist/: the copy is next to it.
      .replace('/// <reference path="../src/files.d.ts"', '/// <reference path="./files.d.ts"'),
  );
}
// The declarations of the engine's generated glue that no other declaration imports (the glue's
// own, and those of the host imports that only it names): the glue does not ship on its own.
for (let pruned = true; pruned;) {
  pruned = false;
  const declarations = readdirSync(DIST, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith(".d.ts"),
  );
  const bodies = declarations.map((file) => readFileSync(join(DIST, file), "utf8")).join("\n");
  for (const file of declarations) {
    if (!file.startsWith(join("engine", "generated"))) continue;
    const specifier = `/${basename(file, ".d.ts")}.js`;
    if (["'", '"'].some((quote) => bodies.includes(specifier + quote))) continue;
    rmSync(join(DIST, file));
    pruned = true;
  }
}
// The modules of the imported files (`import logo from "./logo.svg"`), which src/index.ts references.
cpSync(join(PACKAGE, "src/files.d.ts"), join(DIST, "files.d.ts"));

// The files that the engine loads next to the bundle (its wasm, the G2P data). The JS glue of the
// engine is inlined in the bundle, so it does not ship on its own.
const LOADED = /\.(wasm|bin)$/;
mkdirSync(join(DIST, "generated"), { recursive: true });
for (const name of readdirSync(join(ENGINE, "src/generated"))) {
  if (LOADED.test(name)) cpSync(join(ENGINE, "src/generated", name), join(DIST, "generated", name));
}
// The source maps keep the code of aula, not the generated glue of the engine (megabytes of
// machine-made JS that no one reads).
for (const file of readdirSync(DIST)) {
  if (!file.endsWith(".js.map")) continue;
  const map: unknown = JSON.parse(readFileSync(join(DIST, file), "utf8"));
  if (typeof map !== "object" || map == null) throw new Error(`${file} is not an object`);
  const sources: unknown = Reflect.get(map, "sources");
  const contents: unknown = Reflect.get(map, "sourcesContent");
  if (!Array.isArray(sources) || !Array.isArray(contents)) continue;
  const kept = contents.map((content: unknown, i) => (/\/generated\//.test(String(sources[i])) ? null : content));
  writeFileSync(join(DIST, file), JSON.stringify({ ...map, sourcesContent: kept }));
}

const LICENSES: Record<string, string> = {
  "aula-voice-g2p-NOTICE.txt": "crates/aula-voice-g2p/NOTICE",
  "espeak-ng-COPYING.txt": "crates/aula-voice-g2p/espeak/COPYING",
  "misaki-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-misaki",
  "spacy-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-spacy",
  "spacy-en_core_web_sm-LICENSE.txt": "crates/aula-voice-g2p/LICENSE-en_core_web_sm",
  "skia-pathops-NOTICE.txt": "crates/aula-mobject/NOTICE-skia",
  "fonts-OFL-NunitoSans.txt": "crates/aula-mobject/fonts/OFL.txt",
  "fonts-OFL-JetBrainsMono.txt": "crates/aula-mobject/fonts/OFL-JetBrainsMono.txt",
  "fonts-OFL-NotoSans.txt": "crates/aula-mobject/fonts/OFL-NotoSans.txt",
  "mathjax-LICENSE.txt": "packages/aula-engine/node_modules/mathjax-full/LICENSE",
  // The Rust crates of the engine wasm (packages/aula-engine/scripts/rust-licenses.ts).
  "rust-crates-LICENSES.txt": "packages/aula-engine/src/generated/rust-crates-LICENSES.txt",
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
  keywords: Reflect.get(pkgRaw, "keywords"),
  repository: Reflect.get(pkgRaw, "repository"),
  engines: Reflect.get(pkgRaw, "engines"),
};
const published = {
  name: pkg.name,
  version: pkg.version,
  type: pkg.type,
  description: pkg.description,
  license: pkg.license,
  keywords: pkg.keywords,
  repository: pkg.repository,
  files: ["dist", "README.md", "CHANGELOG.md"],
  exports: {
    ".": { types: "./dist/index.d.ts", default: "./dist/index.js" },
    "./node": { types: "./dist/node.d.ts", default: "./dist/node.js" },
  },
  dependencies: Reflect.get(pkgRaw, "dependencies"),
  engines: pkg.engines,
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");

for (const file of readdirSync(DIST, { recursive: true, encoding: "utf8" })) {
  const at = join(DIST, file);
  if (!statSync(at).isFile()) continue;
  if (!file.endsWith(".js") && !file.endsWith(".d.ts") && file !== "package.publish.json") continue;
  const body = readFileSync(at, "utf8");
  if (body.includes('"aula-engine"')) throw new Error(`${file} still imports aula-engine`);
}

console.log("built @beff/aula into dist/");
