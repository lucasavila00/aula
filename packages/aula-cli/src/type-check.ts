// The check of the types of a repository (ADR 51): the TypeScript compiler on the entry and the theme of
// `aula.json` and each file that they import. Its options are fixed (`tsconfig.json` in the folder `types`), and
// `@beff/aula` and `@beff/aula-method` have the types of this aula, the one that runs the videos. It runs none of
// the code of the videos.
//
// It is an entry of its own (scripts/build-bare.ts), with the compiler in it: the host runs it in another V8 isolate,
// on another thread, while the commands bundle the videos and run their code (`guard` of `Host`).

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { CompilerHost } from "typescript";
import ts from "typescript";

import { type Diagnostic, error, parseJson } from "aula-engine";
import { PROVIDED_IMPORTS } from "aula-project";
import type { Capabilities } from "@beff/diy";
import type { FsCapability } from "aula-voice/program";

import type { TypeCheckInput, TypeCheckMore } from "./capabilities.ts";
import { hostFs } from "./bare/host-fs.ts";
import type { GuardHost } from "./bare/host.ts";
import { ownJson } from "./bare/own-json.ts";

/** The folder of the declarations that the check reads (scripts/build-bare.ts). */
const TYPES = fileURLToPath(new URL("types/", import.meta.url));

/** The codes of TypeScript for an import with no file, and for one with no types. */
const NO_MODULE = 2307;
const NO_TYPES = 7016;

/** The compiler host on the files of the run, with the text `entry` as the file `entryFile`. */
function compilerHost(
  capabilities: Capabilities<FsCapability>,
  root: string,
  entryFile: string,
  entry: string,
): CompilerHost {
  const lib = path.join(TYPES, "lib");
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
          PROVIDED_IMPORTS[text] == null ? from : path.join(TYPES, "index.ts"),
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

/** The type errors of the author's files in the folder `folder` of `aula.json` that the module `entry` imports, with
 * the errors of the modules that do not build (`broken`). None when there is no type error. `entry` is the text of the
 * module `entryName` at `root`. Each path is from `root`. The errors also have each import of these files that leaves
 * `folder` (ADR 58), also one for the types only, which the bundler does not see. A file out of the folder has no errors
 * of its own. `answer` waits for the end of the bundler: the check does all that it can before it. */
function typeErrors(
  capabilities: Capabilities<FsCapability>,
  { root, folder, entryName, entry }: TypeCheckInput,
  { answer, outsideImports }: Pick<GuardHost, "answer" | "outsideImports">,
): Diagnostic[] {
  const config = parseJson(capabilities.fs.readFileSync(path.join(TYPES, "tsconfig.json"), "utf8"));
  if (config._tag === "Left") throw config.left;
  const { options } = ts.parseJsonConfigFileContent(
    config.right,
    { fileExists: () => false, readFile: () => undefined, readDirectory: () => [], useCaseSensitiveFileNames: true },
    root,
  );
  const real = capabilities.fs.realpathSync(root);
  const entryFile = path.join(real, entryName);
  const program = ts.createProgram([entryFile], options, compilerHost(capabilities, real, entryFile, entry));

  const packages = path.join(TYPES, "node_modules/");
  // A package is not the author's.
  const sources = program.getSourceFiles().flatMap((source) => {
    if (source.fileName === entryFile || program.isSourceFileFromExternalLibrary(source)) return [];
    const named = path.relative(real, source.fileName).split(path.sep).join("/");
    if (named.startsWith("../") || (folder !== "" && !named.startsWith(`${folder}/`))) return [];
    const file = path.relative(real, capabilities.fs.realpathSync(source.fileName));
    const checked = !source.isDeclarationFile && /\.[cm]?ts$/.test(source.fileName);
    const syntax = checked ? program.getSyntacticDiagnostics(source) : [];
    const types = checked ? program.getSemanticDiagnostics(source) : [];
    return [{ source, named, file, checked, syntax, types }];
  });
  const { broken, imports } = ownJson<TypeCheckMore>(answer());
  const known = new Set(broken.map(placeOf));
  const found: Diagnostic[] = [];
  for (const { source, named, file, checked, syntax, types } of sources) {
    const { importedFiles, referencedFiles } = ts.preProcessFile(source.text);
    const written = [...importedFiles, ...referencedFiles];
    const problems = outsideImports(
      folder,
      named,
      written.map(({ fileName }) => fileName),
    );
    for (const [index, { pos }] of written.entries()) {
      const problem = problems[index];
      if (problem == null) continue;
      const { line, character } = source.getLineAndCharacterOfPosition(pos);
      const one = { ...problem, location: { file, line: line + 1, col: character + 1 } };
      // TypeScript has an error at the same place when the file is not there.
      known.add(placeOf(one));
      found.push(one);
    }
    if (!checked) continue;
    // The bundler has the syntax error already, and the types of such a file mean nothing.
    if (syntax.length > 0 && broken.some((one) => one.location?.file === file)) continue;
    const imported = new Set(imports[file]);
    for (const { code, start = 0, length = 0, messageText } of [...syntax, ...types]) {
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

/** The check as the guard of a run (`guard` of `Host`): `input` is a `TypeCheckInput` and the answer of the run a
 * `TypeCheckMore`, as JSON. Gives the type errors as JSON, or null. */
export function guard(input: string, host: GuardHost): string | null | undefined {
  const capabilities = { fs: hostFs(host.fs, () => "") };
  const wrong = typeErrors(capabilities, ownJson<TypeCheckInput>(input), host);
  return wrong.length === 0 ? null : JSON.stringify(wrong);
}
