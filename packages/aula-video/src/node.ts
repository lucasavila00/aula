// The parts of the project operations that need Node: the host of Node, the load of the `index.ts`
// of a folder and the source lines of diagnostics. The default export of `index.ts` is a video
// (`AulaVideo` in @beff/aula: its id, its title, its theme and its chapters in order) or a
// series (`AulaSeries`: its videos and nested series, in order).

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import {
  isAulaVideo,
  isAulaSeries,
  withRootLanguage,
  withRootTheme,
  type AulaVideo,
  type AulaSeries,
} from "@beff/aula-core";
import { type Host, importUserModule, initG2p, loadEngine, loadTex, propertyOf, v8Frames } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";
import { INDEX, NOT_INDEX_HINT, noIndexMessage, notIndexMessage, Parsers } from "@beff/aula-bundle";
import type { FsCapability } from "@beff/aula-narration/node";
import { diagnosticsOf, error, Problems, wrongArgument } from "./diagnostics.ts";
import { attempt } from "./pool.ts";
import { themePartOf } from "./workspace.ts";

/** The file operations of the tools (@beff/aula-narration defines them, so the core packages and
 * the CLI take the same capability). */
export type { FsCapability };

import {
  declaredRoot as coreDeclaredRoot,
  missingModuleError,
  type DeclaredRoot,
  type ResolveSpecifier,
} from "./root.ts";
export { missingModuleError, type DeclaredRoot, type ResolveSpecifier };

/** Imports a module by its URL (`import()` of the caller). */
export type LoadModule = (url: string) => Promise<unknown>;

/** A bare specifier's package name and subpath: `@a/b/c` is `@a/b` and `./c` (as the bundler reads it). */
function packageOf(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split("/");
  const size = specifier.startsWith("@") ? 2 : 1;
  const rest = parts.slice(size).join("/");
  return { name: parts.slice(0, size).join("/"), subpath: rest === "" ? "." : `./${rest}` };
}

/** The file of `subpath` (`.` or `./x`) in a package.json's `exports`, with the bundler's
 * conditions (`browser`, `import`, `default`): the same module in `aula check` and in a bundle. */
function exportTarget(exports: unknown, subpath: string): string | null {
  if (typeof exports === "string") return subpath === "." ? exports : null;
  if (typeof exports !== "object" || exports === null) return null;
  const keys = Object.keys(exports);
  if (keys.some((key) => key.startsWith("."))) {
    return subpath in exports ? exportTarget(Reflect.get(exports, subpath), ".") : null;
  }
  for (const key of ["browser", "import", "default"]) {
    if (key in exports) return exportTarget(Reflect.get(exports, key), ".");
  }
  return null;
}

/** The module of a `theme` specifier (#1444) that Node's `require.resolve` refused (an
 * `exports` with only an `import` condition, which an ES module load accepts): in the
 * `node_modules` folders from `folder` up to the filesystem root, as the bundler finds it
 * (`@beff/aula-bundle`'s `resolvePackage`), read through the file capability. */
function exportsFallback(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  specifier: string,
): string | undefined {
  const { name, subpath } = packageOf(specifier);
  for (let dir = path.resolve(folder); ;) {
    const pkgFolder = path.join(dir, "node_modules", ...name.split("/"));
    const manifestFile = path.join(pkgFolder, "package.json");
    if (capabilities.fs.existsSync(manifestFile)) {
      // A manifest that is not JSON throws here, as the bundler's reading does: the caller
      // (`declared`) takes it as a specifier that resolves nothing.
      const parsed = Parsers.PackageJson.safeParse(
        JSON.parse(capabilities.fs.readFileSync(manifestFile, "utf8")) as unknown,
      );
      if (parsed.success) {
        const { exports, module, main } = parsed.data;
        const target = exportTarget(exports, subpath) ?? (subpath === "." ? (module ?? main ?? "index.js") : subpath);
        return path.resolve(pkgFolder, target);
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** The resolver of a `theme` specifier (#1444) of the host of Node: Node resolution anchored
 * at the folder of `aula.json` (`createRequire` of that file, its `exports` field included),
 * with the bundler's `exports` reading as the fallback for an import-only `exports`. */
function nodeResolveSpecifier(capabilities: Capabilities<FsCapability>): ResolveSpecifier {
  return async (folder, specifier) => {
    const required = await attempt(
      Promise.resolve().then(() => createRequire(path.join(folder, "aula.json")).resolve(specifier)),
    );
    return required._tag === "Right" ? required.right : exportsFallback(capabilities, folder, specifier);
  };
}

/** The root that an `aula.json` declares for `folder` (see `./root.ts`): a `theme` package
 * specifier resolves with the host resolver above unless `resolveSpecifier` gives another. */
export async function declaredRoot(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  resolveSpecifier?: ResolveSpecifier,
): Promise<DeclaredRoot | null> {
  return coreDeclaredRoot(capabilities, root, folder, resolveSpecifier ?? nodeResolveSpecifier(capabilities));
}

/** Absolute paths that mark engine frames (never a chapter place). In the workspace these are
 * the `@beff/aula-core` / `@beff/aula` package folders; in the published CLI bundle the engine
 * lives next to this chunk, so the chunk directory alone is enough. */
function gluePaths(): string[] {
  const here = fileURLToPath(import.meta.url);
  const dir = path.dirname(here);
  const out = [here, `${dir}${path.sep}`];
  for (const name of ["aula-core", "aula"] as const) {
    const root = path.resolve(dir, "..", "..", name);
    if (existsSync(path.join(root, "package.json"))) out.push(`${root}${path.sep}`);
  }
  return out;
}

const GLUE = gluePaths();

/** The folders of the packages in `node_modules` that a host of Node has named, by
 * `node_modules/<name>`: `diskPath` reads their files. */
const PACKAGES = new Map<string, string>();

/** The package in `node_modules` that holds the absolute path `file`: its name and its folder. */
function installedPackage(file: string): { name: string; folder: string } | undefined {
  const at = file.lastIndexOf(`${path.sep}node_modules${path.sep}`);
  if (at < 0) return undefined;
  const after = file.slice(at + "/node_modules/".length).split(path.sep);
  const size = after[0]?.startsWith("@") === true ? 2 : 1;
  if (after.length <= size) return undefined;
  const name = after.slice(0, size).join("/");
  return { name, folder: path.join(file.slice(0, at), "node_modules", ...after.slice(0, size)) };
}

/** The absolute path of `file`, a path from `root` as a host of Node names it: a file of a
 * package in `node_modules` is `node_modules/<name>/…`, in the folder where the package was
 * found (else in the first `node_modules` from `root` up that has it). */
export function diskPath(capabilities: Capabilities<FsCapability>, root: string, file: string): string {
  const match = /^node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/.exec(file);
  if (match?.[1] === undefined) return path.resolve(root, file);
  const rest = match[2] ?? "";
  const known = PACKAGES.get(match[1]);
  if (known !== undefined) return path.join(known, rest);
  for (let dir = path.resolve(root); ;) {
    const folder = path.join(dir, "node_modules", match[1]);
    if (capabilities.fs.existsSync(folder)) return path.join(folder, rest);
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(root, file);
    dir = parent;
  }
}

/** The host of Node, with `root` (the working directory). It names the absolute paths of the
 * user's own files from `root`, and a file of a package in `node_modules` as
 * `node_modules/<name>/…`. aula's own files (the engine, and the files `glue`: the caller's
 * own files) have no name. An imported file is named the same way (`assetModule`: its absolute
 * path). It reads the file system for `exists` and `media`. */
export function host(capabilities: Capabilities<FsCapability>, root: string, glue: readonly string[] = []): Host {
  const all = [...GLUE, ...glue];
  const name = (file: string): string | undefined => {
    if (!file.startsWith("/") || all.some((g) => file.startsWith(g))) return undefined;
    const installed = installedPackage(file);
    if (installed === undefined) return path.relative(root, file);
    if (installed.name.startsWith("@beff/aula")) return undefined;
    PACKAGES.set(installed.name, installed.folder);
    return `node_modules/${installed.name}/${path.relative(installed.folder, file).split(path.sep).join("/")}`;
  };
  return {
    frames: v8Frames,
    name,
    exists: (file) => capabilities.fs.existsSync(path.resolve(root, file)),
    media: (file) => {
      const full = diskPath(capabilities, root, file);
      const stat = capabilities.fs.statSync(full, { throwIfNoEntry: false });
      if (stat === undefined || !stat.isFile()) return undefined;
      let bytes: Uint8Array | undefined;
      return { size: stat.size, read: () => (bytes ??= capabilities.fs.readFileSync(full)) };
    },
  };
}

/** The chapter files that `projectFile` (`index.ts`) lists in `chapters: [ … ]`, with each
 * chapter's name, the `id` of its module (none when it cannot be read). */
function listedChapters(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  projectFile: string,
): { file: string; name: string }[] {
  const source = capabilities.fs.readFileSync(projectFile, "utf8");
  const imports = new Map<string, string>();
  for (const match of source.matchAll(/^\s*import\s+([A-Za-z_$][\w$]*)\s+from\s+["'](\.[^"']+)["']/gm)) {
    if (match[1] !== undefined && match[2] !== undefined) {
      imports.set(match[1], path.resolve(folder, match[2]));
    }
  }
  const list = /chapters\s*:\s*\[([^\]]*)\]/s.exec(source)?.[1];
  if (list === undefined) return [];
  const ids = list
    .replace(/\/\/.*$/gm, "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^[A-Za-z_$][\w$]*$/.test(part));
  return ids.flatMap((id) => {
    const chapterFile = imports.get(id);
    if (chapterFile === undefined) return [];
    const body = capabilities.fs.existsSync(chapterFile) ? capabilities.fs.readFileSync(chapterFile, "utf8") : "";
    const found = /\bid\s*:\s*(?:"([^"]+)"|'([^']+)')/.exec(body);
    const given = found?.[1] ?? found?.[2];
    if (given === undefined) return [];
    return [{ file: chapterFile, name: given }];
  });
}

/** When `only` names chapters and `thrown` failed in another chapter module of `projectFile`,
 * returns the diagnostic naming that chapter (`stopped by an error in <id>: …`). */
function stoppedByOtherChapter(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
  projectFile: string,
  only: readonly string[],
  glue: readonly string[],
  thrown: unknown,
): Problems | undefined {
  if (only.length === 0) return undefined;
  const chapters = listedChapters(capabilities, folder, projectFile);
  if (chapters.length === 0) return undefined;
  const wanted = only.map((arg) => arg.split(":")[0] ?? arg);
  const isWanted = (entry: { name: string }): boolean => wanted.includes(entry.name);
  const diagnostics = diagnosticsOf(thrown, host(capabilities, root, glue));
  const [first] = diagnostics;
  if (first === undefined) return undefined;
  const files = [
    ...(first.location === undefined ? [] : [path.resolve(root, first.location.file)]),
    ...(thrown instanceof Error ? v8Frames(thrown).map((frame) => frame.file) : []),
  ];
  const byFile = new Map(chapters.map((entry) => [entry.file, entry]));
  const hit = files.map((candidate) => byFile.get(candidate)).find((entry) => entry !== undefined);
  if (hit === undefined || isWanted(hit)) return undefined;
  return new Problems(
    diagnostics.map((d, i) => (i === 0 ? { ...d, message: `stopped by an error in ${hit.name}: ${d.message}` } : d)),
  );
}

/** The failure of the entry or theme module `declared` names, with its first diagnostic
 * prefixed by what the `aula.json` declares (the code and place of the failure stay). */
function declaresError(
  root: string,
  declared: DeclaredRoot,
  kind: "entry" | "theme",
  thrown: unknown,
  theHost: Host,
): Problems {
  const diagnostics = diagnosticsOf(thrown, theHost);
  const [first, ...rest] = diagnostics;
  if (first === undefined) return new Problems(diagnostics);
  const shown = path.relative(root, declared.file) || declared.file;
  const written = kind === "entry" ? declared.entryWritten : declared.themeWritten;
  return new Problems([{ ...first, message: `${shown} declares ${kind} "${written}": ${first.message}` }, ...rest]);
}

/** Imports the module of `folder` (an absolute path) with `load`, and with it every module
 * that it imports. Its default export is a video or a series. The module is the `entry` of
 * the folder's `aula.json` when the folder is the root it declares (#1435), with the theme of
 * that file (a relative path, or a package specifier resolved from its folder, #1444) laid
 * under its theme parts (#1433); otherwise it is the folder's `index.ts`, as
 * before. A missing module or a wrong export throws Problems (naming the `aula.json` in the
 * first case); when `only` names chapters and another chapter module fails during import,
 * throws Problems naming that chapter; any other import error goes up as it is, and the
 * caller reports it at its line. It loads the engine first: the code calls it. */
export async function loadIndex(
  capabilities: Capabilities<FsCapability>,
  load: LoadModule,
  root: string,
  folder: string,
  only: readonly string[] = [],
  glue: readonly string[] = [],
  resolveSpecifier?: ResolveSpecifier,
): Promise<AulaVideo | AulaSeries> {
  const declared = await declaredRoot(capabilities, root, folder, resolveSpecifier);
  const atRoot = declared !== null && declared.folder === path.resolve(folder);
  const shown = (at: string): string => path.relative(root, at) || at;
  const file = atRoot ? declared.entry : path.join(folder, INDEX);
  if (!capabilities.fs.existsSync(file)) {
    if (atRoot) throw missingModuleError(root, declared, "entry");
    throw wrongArgument(noIndexMessage(path.relative(root, folder) || "."));
  }
  await loadEngine();
  await initG2p();
  await loadTex();
  const loaded = await importUserModule(() => load(pathToFileURL(file).href));
  if (loaded._tag === "Left") {
    const stopped = stoppedByOtherChapter(capabilities, root, folder, file, only, glue, loaded.left);
    if (stopped !== undefined) throw stopped;
    throw atRoot ? declaresError(root, declared, "entry", loaded.left, host(capabilities, root, glue)) : loaded.left;
  }
  const module: unknown = loaded.right;
  const exported: unknown = propertyOf(module, "default");
  if (!isAulaVideo(exported) && !isAulaSeries(exported)) {
    const rel = path.relative(root, file);
    if (atRoot) {
      throw new Problems([
        error(
          `the default export of ${rel} is not an AulaVideo or an AulaSeries, as ${shown(declared.file)} declares it as entry`,
          { code: "not-entry", location: { file: rel, line: 1, col: 0 }, hint: NOT_INDEX_HINT },
        ),
      ]);
    }
    throw new Problems([
      error(notIndexMessage(rel), {
        code: "not-index",
        location: { file: rel, line: 1, col: 0 },
        hint: NOT_INDEX_HINT,
      }),
    ]);
  }
  if (!atRoot) return exported;
  if (!capabilities.fs.existsSync(declared.theme)) throw missingModuleError(root, declared, "theme");
  const themeLoaded = await importUserModule(() => load(pathToFileURL(declared.theme).href));
  if (themeLoaded._tag === "Left") {
    throw declaresError(root, declared, "theme", themeLoaded.left, host(capabilities, root, glue));
  }
  const part = await themePartOf(
    {
      file: shown(declared.file),
      written: declared.themeWritten,
      module: declared.themeSpecifier ?? shown(declared.theme),
    },
    propertyOf(themeLoaded.right, "default"),
  );
  const themed = withRootTheme(exported, part);
  return declared.language === undefined ? themed : withRootLanguage(themed, declared.language);
}

/** Imports the `index.ts` of `folder` (`loadIndex`), whose default export must be one video. */
export async function loadVideo(
  capabilities: Capabilities<FsCapability>,
  load: LoadModule,
  root: string,
  folder: string,
  only: readonly string[] = [],
  glue: readonly string[] = [],
  resolveSpecifier?: ResolveSpecifier,
): Promise<AulaVideo> {
  const exported = await loadIndex(capabilities, load, root, folder, only, glue, resolveSpecifier);
  if (isAulaVideo(exported)) return exported;
  const declared = await declaredRoot(capabilities, root, folder, resolveSpecifier);
  const file =
    declared !== null && declared.folder === path.resolve(folder) ? declared.entry : path.join(folder, INDEX);
  throw wrongArgument(`${path.relative(root, file)} is a series, not one video`, "give the folder of one video");
}

/** `d` with its source line from the file under `root` (the workspace root), when it has a
 * location, no source yet, and the file has that line. */
export async function withSource(
  capabilities: Capabilities<FsCapability>,
  root: string,
  d: Diagnostic,
): Promise<Diagnostic> {
  if (d.source !== undefined || d.location === undefined) return d;
  const file = diskPath(capabilities, root, d.location.file);
  if (!capabilities.fs.existsSync(file)) return d;
  const text = await capabilities.fs.readFile(file, "utf8");
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const line = lines[d.location.line - 1];
  return line === undefined || d.location.line < 1 ? d : { ...d, source: line.replace(/\r$/, "") };
}
