// Writes what the package @beff/aula ships: its types, one .d.ts for each module, with the declarations
// of aula-engine and of aula-contract in dist/engine/, so the types do not import a private package. The code of the
// engine is in the aula program, not in this package.
import { execFileSync } from "node:child_process";
import { appendFileSync, cpSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getCombinedModifierFlags,
  isClassDeclaration,
  isExportDeclaration,
  isIdentifier,
  isInterfaceDeclaration,
  isNamedExports,
  isTypeAliasDeclaration,
  isVariableStatement,
  type SourceFile,
} from "typescript/ast";
import { API, ModifierFlags, ModuleKind, ModuleResolutionKind, ScriptTarget } from "typescript/sync";

function stringProp(obj: object, key: string): string {
  const v = Reflect.get(obj, key);
  if (typeof v !== "string") throw new Error(`${key} is not a string`);
  return v;
}

/** The names of the types, the classes and the constants at the top of `file` that it does not export. */
function hiddenNames(file: SourceFile): string[] {
  const hidden: string[] = [];
  // The names here of `export { here as there }`: they are exports, with or without another name.
  const listed = new Set<string>();
  for (const statement of file.statements) {
    if (isExportDeclaration(statement)) {
      const { exportClause, moduleSpecifier } = statement;
      if (moduleSpecifier == null && exportClause != null && isNamedExports(exportClause))
        for (const one of exportClause.elements) listed.add((one.propertyName ?? one.name).text);
    } else if (isVariableStatement(statement)) {
      for (const one of statement.declarationList.declarations)
        if (isIdentifier(one.name) && (getCombinedModifierFlags(one) & ModifierFlags.Export) === 0)
          hidden.push(one.name.text);
    } else if (
      isInterfaceDeclaration(statement) ||
      isTypeAliasDeclaration(statement) ||
      isClassDeclaration(statement)
    ) {
      if (statement.name != null && (getCombinedModifierFlags(statement) & ModifierFlags.Export) === 0)
        hidden.push(statement.name.text);
    }
  }
  return hidden.filter((name) => !listed.has(name));
}

/** Leaves in `file`, the declarations of the records of aula-contract, only the types that the declarations of `bodies` import from
 * there, and the types that those use. The others are for a page or a host, and no video uses them. */
function keepUsedRecords(file: string, bodies: readonly string[]): void {
  using compiler = new API();
  using program = compiler.createProgram([file], { types: [], noEmit: true });
  const source = program.getProject().program.getSourceFile(file);
  if (source == null) throw new Error(`the compiler did not read ${file}`);
  const types = source.statements.filter(isTypeAliasDeclaration);
  const wordsOf = (code: string): readonly string[] => code.replace(/\/\*.*?\*\//gs, "").match(/\w+/g) ?? [];
  const used = new Set(
    bodies.flatMap((body) =>
      [...body.matchAll(/\{([^{}]*)\} from "aula-contract"/g)].flatMap(([, names]) => wordsOf(names ?? "")),
    ),
  );
  // A set gives also the names that the loop adds.
  for (const name of used)
    for (const type of types) if (type.name.text === name) for (const word of wordsOf(type.getText())) used.add(word);
  const kept = types.filter((type) => used.has(type.name.text));
  writeFileSync(file, kept.map((type) => type.getFullText()).join("") + "\n");
}

/** The modules of `dist/` that are no source of types for the index. */
const NOT_IN_INDEX = [
  // The index, and `m`, which the index exports as a namespace.
  /^(engine\/)?index\.d\.ts$/,
  /^manim\.d\.ts$/,
  // The declarations with no import and no export: the globals and the modules of the imported files.
  /^(files|globals)\.d\.ts$/,
  // component-types.d.ts gives the types of the interfaces.
  /^engine\/generated\/interfaces\//,
  // Only values, which are in engine.d.ts and utils.d.ts too.
  /^(engine\/generated\/constants|generated\/colors-palette)\.d\.ts$/,
  // They need the types of Node, of the browser or of @beff/client, which a project does not have.
  /^engine\/(capability|core-files|parsers)\.d\.ts$/,
];

/** Makes the index of `dist/` export all the types of all the modules, so that a kit can name each type in its own
 * declarations. The source exports only what our code uses: knip finds the other exports. A name that the index
 * has already stays as it is. */
function exportAllTypes(index: string): void {
  const files = readdirSync(DIST, { recursive: true, encoding: "utf8" })
    .map((file) => file.split(sep).join("/"))
    .filter((file) => file.endsWith(".d.ts") && !NOT_IN_INDEX.some((other) => other.test(file)))
    .toSorted();
  using compiler = new API();
  using program = compiler.createProgram([index, ...files.map((file) => join(DIST, file))], {
    module: ModuleKind.NodeNext,
    moduleResolution: ModuleResolutionKind.NodeNext,
    target: ScriptTarget.ES2022,
    types: [],
    noEmit: true,
  });
  const project = program.getProject();
  const exportsOf = (at: string): string[] => {
    const symbol = project.checker.getSymbolOfSourceFile(at);
    if (symbol == null) throw new Error(`${at} is not a module`);
    return project.checker.getExportsOfModule(symbol).map((one) => one.name);
  };
  const named = new Set(exportsOf(index));
  const from = new Map<string, string>();
  for (const file of files) {
    const at = join(DIST, file);
    const source = project.program.getSourceFile(at);
    if (source == null) throw new Error(`the compiler did not read ${at}`);
    const hidden = hiddenNames(source);
    for (const name of [...exportsOf(at), ...hidden]) {
      const other = from.get(name);
      // `export *` leaves out a name that two modules have, with no error.
      if (other != null && !named.has(name))
        throw new Error(
          `${other} and ${file} both have the name ${name}: change one, or export one of them by its name in src/index.ts`,
        );
      from.set(name, file);
    }
    if (hidden.length > 0) appendFileSync(at, `export type { ${hidden.join(", ")} };\n`);
  }
  const lines = files.map((file) => `export type * from "./${file.replace(/\.d\.ts$/, ".js")}";\n`);
  appendFileSync(index, lines.join(""));
}

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));
const DIST = join(PACKAGE, "dist");

rmSync(DIST, { recursive: true, force: true });

execFileSync("pnpm", ["--filter", "aula-engine", "--filter", "aula-contract", "build:types"], {
  cwd: PACKAGE,
  stdio: "inherit",
});
/** The folder of the declarations of aula-engine. */
const ENGINE_TYPES = dirname(fileURLToPath(import.meta.resolve("aula-engine/types")));
/** The declaration file of the failures (`Either`) of aula-contract, and that of its records. */
const EITHER_TYPES = fileURLToPath(import.meta.resolve("aula-contract/either/types"));
const CONTRACT_TYPES = fileURLToPath(import.meta.resolve("aula-contract/types"));

// One .d.ts for each module of src/ (tsc), and the declarations of aula-engine
// in dist/engine/, which the "aula-engine" imports name, with those of aula-contract next to them.
execFileSync("pnpm", ["exec", "tsc", "-p", "tsconfig.build.json"], { cwd: PACKAGE, stdio: "inherit" });
cpSync(ENGINE_TYPES, join(DIST, "engine"), { recursive: true });
cpSync(EITHER_TYPES, join(DIST, "engine/either.d.ts"));
cpSync(CONTRACT_TYPES, join(DIST, "engine/contract.d.ts"));
keepUsedRecords(
  join(DIST, "engine/contract.d.ts"),
  readdirSync(DIST, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".d.ts"))
    .map((file) => readFileSync(join(DIST, file), "utf8")),
);
for (const file of readdirSync(DIST, { recursive: true, encoding: "utf8" })) {
  if (!file.endsWith(".d.ts")) continue;
  const at = join(DIST, file);
  const body = readFileSync(at, "utf8");
  const engine = relative(dirname(at), join(DIST, "engine")).split(sep).join("/");
  const specifier = engine === "" ? "." : engine.startsWith(".") ? engine : `./${engine}`;
  writeFileSync(
    at,
    body
      .replaceAll('from "aula-engine"', `from "${specifier}/index.js"`)
      .replaceAll('from "aula-contract/either"', `from "${specifier}/either.js"`)
      .replaceAll('from "aula-contract"', `from "${specifier}/contract.js"`)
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
exportAllTypes(index);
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
  if (/"aula-(engine|contract)["/]/.test(body)) throw new Error(`${file} still imports a private package`);
}

console.log("built @beff/aula into dist/");
