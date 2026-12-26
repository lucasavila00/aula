// `node packages/dev-scripts/types-pack-check.ts`: packs @beff/aula and @beff/aula-method (or
// reuses AULA_TGZ / METHOD_TGZ) and checks their types as a user gets them (#1070). pack-check.sh
// runs it in CI and before a publish.
// - The names that `dist/index.d.ts` exports are the names that `src/index.ts` exports, values
//   and types.
// - `dist/index.d.ts` documents as many of its names (the names of the index and of `m`) as
//   `src/index.ts` does.
// - Each name that a declaration of the package shows (a type, a class, a key) can be imported:
//   it is an export, or it has the name and the type of an export (#1585).
// - No comment of a declaration of @beff/aula has an issue number or names a private package.
// - `tsc --noEmit` passes on fixtures/kit-logo (a `AulaPlaylist` index, a kit that imports
//   `type FontFile`) and on example-kit, with `@beff/aula` and `@beff/aula-method` from the
//   tarballs, not the sources (the theme of the fixtures is from `@beff/aula-method`).
// - `tsc --noEmit` passes on a chapter with the `lib` of es2022, no `@types/node` and no
//   `skipLibCheck`: the types of @beff/aula bring `Disposable` themselves. In it, `new` of a
//   Mobject or of a scene is a type error.
// It needs no network: the tarballs are unpacked into a temporary node_modules.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import {
  canHaveModifiers,
  createScanner,
  type Declaration,
  isExportDeclaration,
  isExportSpecifier,
  isIdentifier,
  isSourceFile,
  isVariableDeclaration,
  type Node,
  SyntaxKind,
} from "typescript/ast";
import {
  API,
  ModuleKind,
  ModuleResolutionKind,
  type RawCompilerOptions,
  ScriptTarget,
  type Symbol,
  SymbolFlags,
} from "typescript/sync";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const AULA = join(ROOT, "packages/aula");
const METHOD = join(ROOT, "packages/aula-method");
using tempFolder = mkdtempDisposableSync(join(tmpdir(), "aula-types-"));
const temp = tempFolder.path;

const tgz = process.env.AULA_TGZ ?? join(temp, "aula.tgz");
if (process.env.AULA_TGZ == null) {
  execFileSync("pnpm", ["--filter", "@beff/aula", "build"], { cwd: ROOT, stdio: "inherit" });
  execFileSync("pnpm", ["pack", "--out", tgz], { cwd: AULA, stdio: ["ignore", "ignore", "inherit"] });
}
const methodTgz = process.env.METHOD_TGZ ?? join(temp, "aula-method.tgz");
if (process.env.METHOD_TGZ == null) {
  execFileSync("pnpm", ["--filter", "@beff/aula-method", "build"], { cwd: ROOT, stdio: "inherit" });
  execFileSync("pnpm", ["pack", "--out", methodTgz], { cwd: METHOD, stdio: ["ignore", "ignore", "inherit"] });
}

// A user project: the packed @beff/aula and @beff/aula-method in node_modules, and the example kits.
const app = join(temp, "app");
const modules = join(app, "node_modules");
mkdirSync(join(modules, "@beff"), { recursive: true });
execFileSync("tar", ["-xzf", tgz, "-C", temp]);
cpSync(join(temp, "package"), join(modules, "@beff/aula"), { recursive: true });
// The one dependency of @beff/aula, as npm installs it next to the package.
cpSync(realpathSync(join(AULA, "node_modules/@beff/diy")), join(modules, "@beff/diy"), { recursive: true });
const methodFolder = join(temp, "method");
mkdirSync(methodFolder, { recursive: true });
execFileSync("tar", ["-xzf", methodTgz, "-C", methodFolder]);
cpSync(join(methodFolder, "package"), join(modules, "@beff/aula-method"), { recursive: true });
const noModules = (from: string): boolean => !from.includes("node_modules");
cpSync(join(ROOT, "fixtures/kit-logo"), join(app, "fixtures/kit-logo"), { recursive: true, filter: noModules });
cpSync(join(ROOT, "fixtures/shared"), join(app, "fixtures/shared"), { recursive: true, filter: noModules });
cpSync(join(ROOT, "fixtures/theme.ts"), join(app, "fixtures/theme.ts"));
cpSync(join(ROOT, "examples/package.json"), join(app, "examples/package.json"));
cpSync(join(ROOT, "examples/example-kit"), join(app, "examples/example-kit"), { recursive: true, filter: noModules });
symlinkSync(join(app, "examples"), join(modules, "example-kit"));

const problems: string[] = [];
using compiler = new API();

/** The nodes that declare `symbol`. */
function declarationsOf(symbol: Symbol): Declaration[] {
  return symbol.declarations.flatMap((d) => d.resolve() ?? []);
}

/** True for a declaration at the top of its file. A module (the target of `typeof x` after
 * `import * as x`) is its file, with no parent: an import names it. */
function topLevel(d: Declaration): boolean {
  if (isSourceFile(d)) return false;
  return isSourceFile(d.parent) || (isVariableDeclaration(d) && isSourceFile(d.parent.parent.parent));
}

/** True for `export type { name }`: the name is only a type, even when it names a value. */
function typeOnly(name: Symbol): boolean {
  return declarationsOf(name).some((d) => {
    if (!isExportSpecifier(d)) return false;
    const statement = d.parent.parent;
    return d.isTypeOnly || (isExportDeclaration(statement) && statement.isTypeOnly);
  });
}

/** The exported names of `file` and whether each is a value, as the compiler sees them; the
 * count of its public names (those of the index and of `m`) with documentation; and, with a
 * `folder`, the names that the declarations of the folder show and that no import can name. */
function exportsOf(
  file: string,
  options: RawCompilerOptions,
  folder?: string | null | undefined,
): { names: Map<string, boolean>; documented: number; hidden: string[] } {
  using program = compiler.createProgram([file], { ...options, noEmit: true });
  const { checker } = program.getProject();
  const symbol = checker.getSymbolOfSourceFile(file);
  if (symbol == null) throw new Error(`${file} is not a module`);
  const resolve = (s: Symbol): Symbol => (s.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s);
  const names = new Map<string, boolean>();
  // Each public declaration, by the name it is exported as (`m.` for the names of `m`).
  const exported = new Map<Symbol, string>();
  let documented = 0;
  const walk = (module: Symbol, prefix: string): void => {
    for (const name of checker.getExportsOfModule(module)) {
      const target = resolve(name);
      if (prefix === "") names.set(name.name, !typeOnly(name) && (target.flags & SymbolFlags.Value) !== 0);
      if (prefix === "" && name.name === "m") {
        walk(target, "m.");
        continue;
      }
      exported.set(target, prefix + name.name);
      if (target.getDocumentationComment(checker).trim() !== "") documented++;
    }
  };
  walk(symbol, "");
  if (folder == null) return { names, documented, hidden: [] };
  // A declaration that has the name and the type of an export is that export to the user
  // (`type Mobject` of `m` is the class `Mobject`).
  const byName = new Map<string, Symbol[]>();
  for (const [target, name] of exported) {
    const key = name.replace(/^m\./, "");
    byName.set(key, [...(byName.get(key) ?? []), target]);
  }
  const sameAsExport = (s: Symbol): boolean =>
    (s.flags & SymbolFlags.Type) !== 0 &&
    (byName.get(s.name) ?? []).some(
      (e) =>
        (e.flags & SymbolFlags.Type) !== 0 && checker.getDeclaredTypeOfSymbol(e) === checker.getDeclaredTypeOfSymbol(s),
    );
  const inPackage = (d: Node): boolean => d.getSourceFile().fileName.startsWith(folder);
  // Follow each name in the declarations of the exports, and of each declaration they name. A
  // private member is not shown.
  const seen = new Set<Symbol>(exported.keys());
  const queue = [...exported.keys()];
  const hidden = new Map<Symbol, string>();
  const visit = (node: Node, from: string): void => {
    if (canHaveModifiers(node) && node.modifiers?.some((m) => m.kind === SyntaxKind.PrivateKeyword)) return;
    if (isIdentifier(node)) {
      const found = checker.getSymbolAtLocation(node);
      const s = found == null ? undefined : resolve(found);
      if (
        s != null &&
        (s.flags & SymbolFlags.TypeParameter) === 0 &&
        declarationsOf(s).some((d) => inPackage(d) && topLevel(d))
      ) {
        if (!exported.has(s) && !hidden.has(s) && !sameAsExport(s)) hidden.set(s, from);
        if (!seen.has(s)) {
          seen.add(s);
          queue.push(s);
        }
      }
    }
    node.forEachChild((child) => visit(child, from));
  };
  for (let s = queue.pop(); s != null; s = queue.pop()) {
    for (const d of declarationsOf(s)) if (inPackage(d)) visit(d, exported.get(s) ?? s.name);
  }
  return { names, documented, hidden: [...hidden].map(([s, from]) => `${s.name} (shown by ${from})`) };
}

const config = compiler.parseConfigFile(join(AULA, "tsconfig.json"));
if (config.errors.length > 0) throw new Error(`packages/aula/tsconfig.json: ${JSON.stringify(config.errors)}`);
const sourceTypes = exportsOf(join(AULA, "src/index.ts"), config.options);
const source = sourceTypes.names;
const dtsTypes = exportsOf(
  join(modules, "@beff/aula/dist/index.d.ts"),
  {
    module: ModuleKind.NodeNext,
    moduleResolution: ModuleResolutionKind.NodeNext,
    target: ScriptTarget.ES2022,
    lib: ["lib.es2022.d.ts"],
    types: [],
  },
  join(modules, "@beff/aula/dist"),
);
const dts = dtsTypes.names;
if (dtsTypes.documented !== sourceTypes.documented) {
  problems.push(
    `dist/index.d.ts documents ${String(dtsTypes.documented)} public names, src/index.ts ${String(sourceTypes.documented)}`,
  );
}
for (const name of dtsTypes.hidden) problems.push(`dist/ shows a name that no import of @beff/aula names: ${name}`);
for (const [name, value] of source) {
  if (!dts.has(name)) problems.push(`dist/index.d.ts does not export ${name}`);
  else if (dts.get(name) !== value) problems.push(`dist/index.d.ts exports ${name} as a ${value ? "type" : "value"}`);
}
for (const name of dts.keys()) {
  if (!source.has(name)) problems.push(`dist/index.d.ts exports ${name}, src/index.ts does not`);
}
// The comments of the declarations are the hover texts of the user: no issue number (`#1409`) and
// no name of a private package of the workspace.
const privateNames = readdirSync(join(ROOT, "packages"))
  .map((folder) => join(ROOT, "packages", folder, "package.json"))
  .filter((file) => existsSync(file))
  .map((file) => Object(JSON.parse(readFileSync(file, "utf8"))))
  .filter((p) => Reflect.get(p, "private") === true)
  .map((p) => String(Reflect.get(p, "name")));
const privateName = new RegExp(`(?<![\\w-])(${privateNames.join("|")})(?![\\w-])`);
const dist = join(modules, "@beff/aula/dist");
for (const file of readdirSync(dist, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".d.ts")) continue;
  const scanner = createScanner(false);
  scanner.setText(readFileSync(join(dist, file), "utf8"));
  for (let token = scanner.scan(); token !== SyntaxKind.EndOfFile; token = scanner.scan()) {
    if (token !== SyntaxKind.SingleLineCommentTrivia && token !== SyntaxKind.MultiLineCommentTrivia) continue;
    const comment = scanner.getTokenText();
    const issue = /#\d+\b/.exec(comment)?.[0];
    if (issue != null) problems.push(`dist/${file} has an issue number in a comment: ${issue}`);
    const name = privateName.exec(comment)?.[0];
    if (name != null) problems.push(`dist/${file} names the private package ${name} in a comment`);
  }
}

writeFileSync(
  join(app, "tsconfig.json"),
  JSON.stringify(
    {
      compilerOptions: {
        target: "es2024",
        module: "nodenext",
        moduleResolution: "nodenext",
        lib: ["es2024"],
        types: [],
        strict: true,
        exactOptionalPropertyTypes: true,
        verbatimModuleSyntax: true,
        allowImportingTsExtensions: true,
        noEmit: true,
      },
      include: ["fixtures/**/*.ts", "examples/**/*.ts"],
    },
    null,
    2,
  ) + "\n",
);
writeFileSync(join(app, "package.json"), JSON.stringify({ private: true, type: "module" }) + "\n");
const tsc = spawnSync("pnpm", ["exec", "tsc", "-p", app], { cwd: ROOT, encoding: "utf8" });
if (tsc.status !== 0)
  problems.push(`tsc --noEmit on fixtures/kit-logo and example-kit failed:\n${tsc.stdout}${tsc.stderr}`);

const oldest = join(app, "oldest");
mkdirSync(oldest);
writeFileSync(
  join(oldest, "chapter.ts"),
  `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "oldest",
  heading: say\`Oldest\`,
  metaphor: "a square.",
  camera: "breathe",
  timeline: () => {
    const square = m.Square({ sideLength: 1 });
    return [paragraph(), say\`A square.\`, show\`a square\`\`25%\`((s) => s.play(m.FadeIn(square)))];
  },
});

// Only aula makes a Mobject or a scene: \`new\` fails when the code runs, so it is a type error.
// @ts-expect-error
new m.Mobject();
// @ts-expect-error
new m.NumberLineMobject();
// @ts-expect-error
new m.Scene();
`,
);
writeFileSync(
  join(oldest, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      target: "es2022",
      module: "nodenext",
      moduleResolution: "nodenext",
      lib: ["es2022"],
      types: [],
      strict: true,
      skipLibCheck: false,
      noEmit: true,
    },
    include: ["chapter.ts"],
  }) + "\n",
);
const old = spawnSync("pnpm", ["exec", "tsc", "-p", oldest], { cwd: ROOT, encoding: "utf8" });
if (old.status !== 0) problems.push(`tsc --noEmit with the lib of es2022 failed:\n${old.stdout}${old.stderr}`);

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`types pack check ok: ${String(dts.size)} names, ${String(dtsTypes.documented)} documented public names`);
