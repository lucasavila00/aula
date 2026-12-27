// Writes what the package @beff/aula ships: its types, one .d.ts for each module, with the declarations
// of aula-engine in dist/engine/, so the types do not import the private package. The code of the
// engine is in the aula program, not in this package.
import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

function stringProp(obj: object, key: string): string {
  const v = Reflect.get(obj, key);
  if (typeof v !== "string") throw new Error(`${key} is not a string`);
  return v;
}

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const ENGINE = join(PACKAGE, "../aula-engine");
const DIST = join(PACKAGE, "dist");

for (const folder of [DIST, join(ENGINE, "dist")]) rmSync(folder, { recursive: true, force: true });

execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: ENGINE, stdio: "inherit" });
// tsc does not copy the declarations that jco generates.
cpSync(join(ENGINE, "src/generated"), join(ENGINE, "dist/generated"), {
  recursive: true,
  filter: (from) => statSync(from).isDirectory() || from.endsWith(".d.ts"),
});

// One .d.ts for each module of src/ (tsc), and the declarations of aula-engine
// in dist/engine/, which the "aula-engine" imports name.
execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: PACKAGE, stdio: "inherit" });
cpSync(join(ENGINE, "dist"), join(DIST, "engine"), { recursive: true });
for (const file of readdirSync(DIST, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".d.ts")) continue;
  const at = join(DIST, file);
  const body = readFileSync(at, "utf8");
  const engine = relative(dirname(at), join(DIST, "engine")).split(sep).join("/");
  const specifier = engine.startsWith(".") ? engine : `./${engine}`;
  writeFileSync(
    at,
    body
      .replaceAll('from "aula-engine"', `from "${specifier}/index.js"`)
      .replaceAll('from "aula-engine/types"', `from "${specifier}/types.js"`)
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
// The globals of a video.
cpSync(join(PACKAGE, "src/globals.d.ts"), join(DIST, "globals.d.ts"));
const index = join(DIST, "index.d.ts");
writeFileSync(index, `/// <reference path="./globals.d.ts" />\n${readFileSync(index, "utf8")}`);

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
    ".": { types: "./dist/index.d.ts" },
  },
  dependencies: Reflect.get(pkgRaw, "dependencies"),
  publishConfig: { access: "public" },
};
writeFileSync(join(PACKAGE, "package.publish.json"), JSON.stringify(published, null, 2) + "\n");

for (const file of readdirSync(DIST, { recursive: true, encoding: "utf8" })) {
  const at = join(DIST, file);
  if (!statSync(at).isFile()) continue;
  const body = readFileSync(at, "utf8");
  if (/"aula-engine["/]/.test(body)) throw new Error(`${file} still imports aula-engine`);
}

console.log("built @beff/aula into dist/");
