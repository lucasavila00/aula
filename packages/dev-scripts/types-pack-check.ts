// `node packages/dev-scripts/types-pack-check.ts`: packs @beff/aula and @beff/aula-method (or
// reuses AULA_TGZ / METHOD_TGZ) and checks their types as a user gets them (#1070). pack-check.sh
// runs it in CI and before a publish.
// - The names that `dist/index.d.ts` exports are the names that `src/index.ts` exports, values
//   and types.
// - The value names of `dist/index.d.ts` are the keys of `dist/index.js`.
// - `tsc --noEmit` passes on examples/kit-logo (a `AulaSeries` index, a kit that imports
//   `type FontFile`) and on example-kit, with `@beff/aula` and `@beff/aula-method` from the
//   tarballs, not the sources (example-kit imports `rules` from `@beff/aula-method`).
// It needs no network: the tarballs are unpacked into a temporary node_modules.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempDisposableSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

import ts from "typescript";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const AULA = join(ROOT, "packages/aula");
const METHOD = join(ROOT, "packages/aula-method");
using tempFolder = mkdtempDisposableSync(join(tmpdir(), "aula-types-"));
const temp = tempFolder.path;

const tgz = process.env.AULA_TGZ ?? join(temp, "aula.tgz");
if (process.env.AULA_TGZ === undefined) {
  execFileSync("pnpm", ["--filter", "@beff/aula", "build"], { cwd: ROOT, stdio: "inherit" });
  execFileSync("pnpm", ["pack", "--out", tgz], { cwd: AULA, stdio: ["ignore", "ignore", "inherit"] });
}
const methodTgz = process.env.METHOD_TGZ ?? join(temp, "aula-method.tgz");
if (process.env.METHOD_TGZ === undefined) {
  execFileSync("pnpm", ["--filter", "@beff/aula-method", "build"], { cwd: ROOT, stdio: "inherit" });
  execFileSync("pnpm", ["pack", "--out", methodTgz], { cwd: METHOD, stdio: ["ignore", "ignore", "inherit"] });
}

// A user project: the packed @beff/aula and @beff/aula-method and @beff/aula's one dependency
// in node_modules, the example kits next to it.
const app = join(temp, "app");
const modules = join(app, "node_modules");
mkdirSync(join(modules, "@beff"), { recursive: true });
execFileSync("tar", ["-xzf", tgz, "-C", temp]);
cpSync(join(temp, "package"), join(modules, "@beff/aula"), { recursive: true });
const methodFolder = join(temp, "method");
mkdirSync(methodFolder, { recursive: true });
execFileSync("tar", ["-xzf", methodTgz, "-C", methodFolder]);
cpSync(join(methodFolder, "package"), join(modules, "@beff/aula-method"), { recursive: true });
const mathjax = realpathSync(
  dirname(createRequire(join(ROOT, "packages/aula-core/package.json")).resolve("mathjax-full/package.json")),
);
symlinkSync(mathjax, join(modules, "mathjax-full"));
const noModules = (from: string): boolean => !from.includes("node_modules");
cpSync(join(ROOT, "examples/kit-logo"), join(app, "kit-logo"), { recursive: true, filter: noModules });
cpSync(join(ROOT, "packages/example-kit"), join(app, "example-kit"), { recursive: true, filter: noModules });
symlinkSync(join(app, "kit-logo/logo-kit"), join(modules, "logo-kit"));
symlinkSync(join(app, "example-kit"), join(modules, "example-kit"));

const problems: string[] = [];

/** The exported names of `file` and whether each is a value, as the compiler sees them. */
function exportsOf(file: string, options: ts.CompilerOptions): Map<string, boolean> {
  const program = ts.createProgram([file], { ...options, noEmit: true });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const symbol = source === undefined ? undefined : checker.getSymbolAtLocation(source);
  if (symbol === undefined) throw new Error(`${file} is not a module`);
  const names = new Map<string, boolean>();
  for (const name of checker.getExportsOfModule(symbol)) {
    const target = name.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(name) : name;
    names.set(name.name, (target.flags & ts.SymbolFlags.Value) !== 0);
  }
  return names;
}

const config = ts.getParsedCommandLineOfConfigFile(
  join(AULA, "tsconfig.json"),
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    },
  },
);
if (config === undefined) throw new Error("packages/aula/tsconfig.json does not parse");
const source = exportsOf(join(AULA, "src/index.ts"), config.options);
const dts = exportsOf(join(modules, "@beff/aula/dist/index.d.ts"), {
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  target: ts.ScriptTarget.ES2024,
});
for (const [name, value] of source) {
  if (!dts.has(name)) problems.push(`dist/index.d.ts does not export ${name}`);
  else if (dts.get(name) !== value) problems.push(`dist/index.d.ts exports ${name} as a ${value ? "type" : "value"}`);
}
for (const name of dts.keys()) {
  if (!source.has(name)) problems.push(`dist/index.d.ts exports ${name}, src/index.ts does not`);
}
const js: unknown = await import(pathToFileURL(join(modules, "@beff/aula/dist/index.js")).href);
if (typeof js !== "object" || js === null) throw new Error("dist/index.js is not a module");
const jsNames = new Set(Object.keys(js));
for (const name of jsNames) {
  if (dts.get(name) !== true) problems.push(`dist/index.js exports ${name}, dist/index.d.ts has no value ${name}`);
}
for (const [name, value] of dts) {
  if (value && !jsNames.has(name)) problems.push(`dist/index.d.ts declares the value ${name}, dist/index.js has none`);
}

writeFileSync(
  join(app, "tsconfig.json"),
  JSON.stringify(
    {
      compilerOptions: {
        target: "es2024",
        module: "nodenext",
        moduleResolution: "nodenext",
        // `using` in the engine types: Node 24 users get Disposable from @types/node.
        lib: ["es2024", "esnext.disposable"],
        types: [],
        strict: true,
        exactOptionalPropertyTypes: true,
        verbatimModuleSyntax: true,
        allowImportingTsExtensions: true,
        noEmit: true,
      },
      include: ["kit-logo/**/*.ts", "example-kit/index.ts"],
    },
    null,
    2,
  ) + "\n",
);
writeFileSync(join(app, "package.json"), JSON.stringify({ private: true, type: "module" }) + "\n");
const tscBin = createRequire(import.meta.url).resolve("typescript/bin/tsc");
const tsc = spawnSync(process.execPath, [tscBin, "-p", app], {
  cwd: app,
  encoding: "utf8",
});
if (tsc.status !== 0)
  problems.push(`tsc --noEmit on examples/kit-logo and example-kit failed:\n${tsc.stdout}${tsc.stderr}`);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`types pack check ok: ${dts.size} names, ${jsNames.size} values`);
