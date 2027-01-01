// The types that the other packages can import from a package: each `type`, `interface`, `class` and `enum` that a file of
// `exports` in its package.json gives. The boundary test checks with it that two packages do not export one name. The
// compiler of TypeScript finds them in less than a second: it does not check the code. A declaration file (`.d.ts`) in
// `exports` does not count: a build makes it from another file of the package.
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  API,
  JsxEmit,
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  type Symbol,
  SymbolFlags,
} from "typescript/sync";

const TYPE = SymbolFlags.TypeAlias | SymbolFlags.Interface | SymbolFlags.Class | SymbolFlags.Enum;

/** Each text in the value `exports` of a package.json: a path, or an object with conditions. */
function paths(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return typeof value === "object" && value != null ? Object.values(value).flatMap(paths) : [];
}

/** Where each type is that another package can import, by its name, for each package of `folders` below `root`. The place of a
 * type that a package passes along is its `export … from`. A package on npm gives its users the types of aula from one place,
 * so a type that it only passes along does not count. */
export function exportedTypeScriptTypes(root: string, folders: readonly string[]): Map<string, Map<string, string>> {
  const packages = folders.map((folder) => {
    const manifest: unknown = JSON.parse(readFileSync(path.join(root, folder, "package.json"), "utf8"));
    const get = (key: string): unknown =>
      typeof manifest === "object" && manifest != null ? Reflect.get(manifest, key) : null;
    const entries = paths(get("exports"))
      .filter((file) => /\.tsx?$/.test(file) && !file.endsWith(".d.ts"))
      .map((file) => path.join(root, folder, file));
    return { folder, entries, isOnNpm: get("private") !== true };
  });
  using compiler = new API();
  using program = compiler.createProgram(
    packages.flatMap(({ entries }) => entries),
    {
      module: ModuleKind.NodeNext,
      moduleResolution: ModuleResolutionKind.NodeNext,
      target: ScriptTarget.ESNext,
      jsx: JsxEmit.ReactJSX,
      allowImportingTsExtensions: true,
      noEmit: true,
      types: [],
    },
  );
  const { checker } = program.getProject();

  /** `file:line` of the declaration of `symbol`, from `root`. */
  function placeOf(symbol: Symbol): string | null | undefined {
    const node = symbol.declarations[0]?.resolve();
    if (node == null) return null;
    const source = node.getSourceFile();
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    return `${path.relative(root, source.fileName)}:${line}`;
  }

  return new Map(
    packages.map(({ folder, entries, isOnNpm }) => {
      const types = new Map<string, string>();
      for (const entry of entries) {
        const module = checker.getSymbolOfSourceFile(entry);
        for (const symbol of module == null ? [] : checker.getExportsOfModule(module)) {
          const isAlias = (symbol.flags & SymbolFlags.Alias) !== 0;
          const type = isAlias ? checker.getAliasedSymbol(symbol) : symbol;
          if ((type.flags & TYPE) === 0 || types.has(symbol.name)) continue;
          const isOwn = (at: string | null | undefined): boolean => at?.startsWith(`${folder}/`) === true;
          const declared = placeOf(type);
          if (isOwn(declared)) types.set(symbol.name, declared ?? entry);
          else if (!isOnNpm) {
            // `export * from` has no line for the name: the place is then the file of `exports`.
            const passed = placeOf(symbol);
            types.set(symbol.name, (isOwn(passed) ? passed : null) ?? path.relative(root, entry));
          }
        }
      }
      return [folder, types];
    }),
  );
}
