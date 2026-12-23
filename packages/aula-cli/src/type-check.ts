// The check of the types of a repository (ADR 51): the TypeScript compiler on the entry and the theme of
// `aula.json` and each file that they import. Its options are fixed (`tsconfig.json` in the folder `types`), and
// `@beff/aula` and `@beff/aula-method` have the types of this aula, the one that runs the videos. It runs none of
// the code of the videos.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import { type Diagnostic, error, parseJson } from "aula-engine";
import { type BundledWorkspace, PROVIDED_IMPORTS, SOURCE_PREFIX } from "aula-project";
import type { FsCapability } from "aula-voice/program";

import type { RepositoryModulesCapability, TypeScript } from "./capabilities.ts";

/** The codes of TypeScript for an import with no file, and for one with no types. */
const NO_MODULE = 2307;
const NO_TYPES = 7016;

/** The compiler host on the files of the run, with the text `entry` as the file `entryFile`. */
function compilerHost(
  { fs, repositoryModules: { types } }: Capabilities<FsCapability | RepositoryModulesCapability>,
  ts: TypeScript,
  root: string,
  entryFile: string,
  entry: string,
): import("typescript").CompilerHost {
  const isFile = (file: string): boolean => fs.existsSync(file) && fs.statSync(file).isFile();
  const readFile = (file: string): string | undefined => {
    if (file === entryFile) return entry;
    return isFile(file) ? fs.readFileSync(file, "utf8") : undefined;
  };
  const host: import("typescript").CompilerHost = {
    fileExists: (file) => file === entryFile || isFile(file),
    readFile,
    directoryExists: (folder) => fs.existsSync(folder) && fs.statSync(folder).isDirectory(),
    realpath: (file) => (fs.existsSync(file) ? fs.realpathSync(file) : file),
    getSourceFile: (file, options) => {
      const text = readFile(file);
      return text == null ? undefined : ts.createSourceFile(file, text, options);
    },
    getDefaultLibLocation: () => path.join(types, "lib"),
    getDefaultLibFileName: (options) => path.join(types, "lib", ts.getDefaultLibFileName(options)),
    getCurrentDirectory: () => root,
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    writeFile: () => undefined,
    resolveModuleNameLiterals: (literals, from, redirected, options) =>
      literals.map(({ text }) =>
        ts.resolveModuleName(
          text,
          PROVIDED_IMPORTS[text] == null ? from : path.join(types, "index.ts"),
          options,
          host,
          cache,
          redirected,
        ),
      ),
  };
  const cache = ts.createModuleResolutionCache(root, host.getCanonicalFileName);
  return host;
}

/** The type errors of the author's files in the folder `root` that the module `entry` imports, with the errors of
 * the modules of `bundled` that do not build. None when there is no type error. `entry` is the text of the module
 * `entryName` at the root. Each path is from `root`. */
export async function typeErrors(
  capabilities: Capabilities<FsCapability | RepositoryModulesCapability>,
  root: string,
  entryName: string,
  entry: string,
  { bundle, broken }: BundledWorkspace,
): Promise<Diagnostic[]> {
  const { fs, repositoryModules } = capabilities;
  const ts = await repositoryModules.typescript();
  const config = parseJson(await fs.readFile(path.join(repositoryModules.types, "tsconfig.json"), "utf8"));
  if (config._tag === "Left") throw config.left;
  const { options } = ts.parseJsonConfigFileContent(
    config.right,
    { fileExists: () => false, readFile: () => undefined, readDirectory: () => [], useCaseSensitiveFileNames: true },
    root,
  );
  const real = fs.realpathSync(root);
  const entryFile = path.join(real, entryName);
  const program = ts.createProgram([entryFile], options, compilerHost(capabilities, ts, real, entryFile, entry));

  const placeOf = ({ location: at }: Diagnostic): string => `${at?.file}:${at?.line}:${at?.col}`;
  const packages = path.join(repositoryModules.types, "node_modules/");
  const known = new Set(broken.map(placeOf));
  const found: Diagnostic[] = [];
  for (const source of program.getSourceFiles()) {
    if (source.fileName === entryFile || source.isDeclarationFile || !/\.[cm]?ts$/.test(source.fileName)) continue;
    const file = path.relative(real, fs.realpathSync(source.fileName));
    const folders = file.split(path.sep);
    // A package, or a file out of the project: not the author's.
    if (folders[0] === ".." || folders.includes("node_modules")) continue;
    const syntax = program.getSyntacticDiagnostics(source);
    // The bundler has the syntax error already, and the types of such a file mean nothing.
    if (syntax.length > 0 && broken.some((one) => one.location?.file === file)) continue;
    const imported = new Set(bundle.metafile.inputs[`${SOURCE_PREFIX}${file}`]?.imports.map((one) => one.original));
    for (const { code, start = 0, length = 0, messageText } of [...syntax, ...program.getSemanticDiagnostics(source)]) {
      // A package with no types is `any`, and so is a file that only the bundler finds.
      if (code === NO_TYPES) continue;
      if (code === NO_MODULE && imported.has(source.text.slice(start + 1, start + length - 1))) continue;
      const { line, character } = source.getLineAndCharacterOfPosition(start);
      // `typeof import("…")` has the path of a module: from the project, or the name of the package of aula.
      const text = ts.flattenDiagnosticMessageText(messageText, "\n");
      const message = text.replaceAll(packages, "").replaceAll(`${real}/`, "");
      const one = error(message, {
        code: `TS${code}`,
        location: { file, line: line + 1, col: character + 1 },
      });
      if (!known.has(placeOf(one))) found.push(one);
    }
  }
  if (found.length === 0) return [];
  // Each file has its errors together, in the order of its lines.
  return [...broken, ...found].toSorted((a, b) => {
    const [x, y] = [a.location, b.location];
    if (x == null || y == null) return 0;
    if (x.file !== y.file) return x.file < y.file ? -1 : 1;
    return x.line - y.line || x.col - y.col;
  });
}
