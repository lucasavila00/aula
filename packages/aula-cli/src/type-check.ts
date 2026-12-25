// The check of the types of a repository (ADR 51): the TypeScript compiler on the entry and the theme of
// `aula.json` and each file that they import. Its options are fixed (`tsconfig.json` in the folder `types`), and
// `@beff/aula` and `@beff/aula-method` have the types of this aula, the one that runs the videos. It runs none of
// the code of the videos.

import path from "node:path";

import type { Capabilities } from "@beff/diy";
import type { CompilerHost } from "typescript";

import { type Diagnostic, error, parseJson } from "aula-engine";
import type { RepositoryBundle } from "aula-engine/site";
import { PROVIDED_IMPORTS, type RepositoryEntry } from "aula-project";
import type { SiteCapability } from "aula-project/program";
import type { FsCapability } from "aula-voice/program";

import type { RepositoryModulesCapability, TypeScript } from "./capabilities.ts";

/** The codes of TypeScript for an import with no file, and for one with no types. */
const NO_MODULE = 2307;
const NO_TYPES = 7016;

/** The compiler host on the files of the run, with the text `entry` as the file `entryFile`. */
function compilerHost(
  capabilities: Capabilities<FsCapability | RepositoryModulesCapability>,
  ts: TypeScript,
  root: string,
  entryFile: string,
  entry: string,
): CompilerHost {
  const lib = path.join(capabilities.repositoryModules.types, "lib");
  const isFile = (file: string): boolean => capabilities.fs.existsSync(file) && capabilities.fs.statSync(file).isFile();
  const readFile = (file: string) => {
    if (file === entryFile) return entry;
    return isFile(file) ? capabilities.fs.readFileSync(file, "utf8") : undefined;
  };
  const host: CompilerHost = {
    fileExists: (file) => file === entryFile || isFile(file),
    readFile,
    directoryExists: (folder) => capabilities.fs.existsSync(folder) && capabilities.fs.statSync(folder).isDirectory(),
    realpath: (file) => (capabilities.fs.existsSync(file) ? capabilities.fs.realpathSync(file) : file),
    getSourceFile: (file, options) => {
      const text = readFile(file);
      return text == null ? undefined : ts.createSourceFile(file, text, options);
    },
    getDefaultLibLocation: () => lib,
    getDefaultLibFileName: (options) => path.join(lib, ts.getDefaultLibFileName(options)),
    getCurrentDirectory: () => root,
    getCanonicalFileName: (file) => file,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    writeFile: () => undefined,
    resolveModuleNameLiterals: (literals, from, redirected, options) =>
      literals.map(({ text }) =>
        ts.resolveModuleName(
          text,
          PROVIDED_IMPORTS[text] == null ? from : path.join(capabilities.repositoryModules.types, "index.ts"),
          options,
          host,
          cache,
          redirected,
        ),
      ),
  };
  const cache = ts.createModuleResolutionCache(root, (file) => file);
  return host;
}

/** The place of `diagnostic` as one text. */
const placeOf = ({ location: at }: Diagnostic): string => `${at?.file}:${at?.line}:${at?.col}`;

/** The type errors of the author's files in the folder `root` that the module `entry` imports, with the errors of
 * the modules of the bundle that do not build. None when there is no type error. Each path is from `root`.
 * `folder` is the folder of `aula.json`: the errors also have each
 * import of these files that leaves it (ADR 58), also one for the types only, which the bundler does not see. A
 * file out of the folder has no errors of its own. */
export async function typeErrors(
  capabilities: Capabilities<FsCapability | RepositoryModulesCapability | SiteCapability>,
  root: string,
  { folder, entry, text: entryText }: RepositoryEntry,
  { found: foundImports, broken }: RepositoryBundle,
): Promise<Diagnostic[]> {
  const ts = await capabilities.repositoryModules.typescript();
  const config = parseJson(
    await capabilities.fs.readFile(path.join(capabilities.repositoryModules.types, "tsconfig.json"), "utf8"),
  );
  if (config._tag === "Left") throw config.left;
  const { options } = ts.parseJsonConfigFileContent(
    config.right,
    { fileExists: () => false, readFile: () => undefined, readDirectory: () => [], useCaseSensitiveFileNames: true },
    root,
  );
  const real = capabilities.fs.realpathSync(root);
  const entryFile = path.join(real, entry);
  const program = ts.createProgram([entryFile], options, compilerHost(capabilities, ts, real, entryFile, entryText));

  const packages = path.join(capabilities.repositoryModules.types, "node_modules/");
  const known = new Set(broken.map(placeOf));
  const bundled = new Map(foundImports);
  const found: Diagnostic[] = [];
  for (const source of program.getSourceFiles()) {
    // A package is not the author's.
    if (source.fileName === entryFile || program.isSourceFileFromExternalLibrary(source)) continue;
    const named = path.relative(real, source.fileName).split(path.sep).join("/");
    if (named.startsWith("../") || (folder !== "" && !named.startsWith(`${folder}/`))) continue;
    const file = path.relative(real, capabilities.fs.realpathSync(source.fileName));
    const { importedFiles, referencedFiles } = ts.preProcessFile(source.text);
    const imports = [...importedFiles, ...referencedFiles];
    const problems = capabilities.site.outsideImports(
      folder,
      named,
      imports.map(({ fileName }) => fileName),
    );
    for (const [index, { pos }] of imports.entries()) {
      const problem = problems[index];
      if (problem == null) continue;
      const { line, character } = source.getLineAndCharacterOfPosition(pos);
      const one = { ...problem, location: { file, line: line + 1, col: character + 1 } };
      // TypeScript has an error at the same place when the file is not there.
      known.add(placeOf(one));
      found.push(one);
    }
    if (source.isDeclarationFile || !/\.[cm]?ts$/.test(source.fileName)) continue;
    const syntax = program.getSyntacticDiagnostics(source);
    // The bundler has the syntax error already, and the types of such a file mean nothing.
    if (syntax.length > 0 && broken.some((one) => one.location?.file === file)) continue;
    const imported = new Set(bundled.get(file));
    for (const { code, start = 0, length = 0, messageText } of [...syntax, ...program.getSemanticDiagnostics(source)]) {
      // A package with no types is `any`, and so is a file that only the bundler finds.
      if (code === NO_TYPES) continue;
      if (code === NO_MODULE && imported.has(source.text.slice(start + 1, start + length - 1))) continue;
      const { line, character } = source.getLineAndCharacterOfPosition(start);
      // `typeof import("…")` has the path of a module: from the project, or the name of the package of aula.
      const text = ts.flattenDiagnosticMessageText(messageText, "\n");
      const message = text
        .replaceAll(packages, "")
        .replaceAll(/import\("(@beff\/[^/"]+)\/[^"]+"\)/g, 'import("$1")')
        .replaceAll(`${real}/`, "");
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
