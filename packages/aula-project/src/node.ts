// The parts of the project operations that need Node: the host of Node, the load of the entry
// module of a root and the source lines of diagnostics. The default export of the entry is a video
// (`AulaVideo` in @beff/aula: its id, its title, its theme and its chapters in order) or a
// series (`AulaSeries`: its videos, in order) or a library (`AulaLibrary`: its series, in order).

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import {
  isAulaVideo,
  isAulaLibrary,
  isAulaSeries,
  recommendedVoice,
  resolveChapters,
  resolveVideo,
  resolveVideos,
  type AulaVideo,
  type AulaLibrary,
  type AulaSeries,
  type LazyVideo,
  type NarrationLanguage,
  type ResolvedVideo,
  type ThemePart,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import {
  type EngineClient,
  type Host,
  importUserModule,
  propertyOf,
  stackFrames,
  error,
  type Diagnostic,
  Problems,
  wrongArgument,
  type TexCapability,
  textEngine,
  type AssetsCapability,
  once,
  type RunStorageCapability,
} from "aula-engine";
import { printErrors } from "@beff/client";
import { type BundleOutput, ENTRY_HINT, exportTarget, type ImportMap, linkBundle, noAulaJson } from "./bundle.ts";
import { Parsers } from "./parsers.ts";
import type { FsCapability } from "aula-voice/node";

import { type LoadFile, themePartOf } from "./workspace.ts";
import {
  declaredRoot as coreDeclaredRoot,
  missingModuleError,
  type DeclaredRoot,
  type ResolveSpecifier,
} from "./root.ts";

/** The file operations of the tools (aula-voice defines them, so the core packages and
 * the CLI take the same capability). */
export type { FsCapability };

export { missingModuleError, type DeclaredRoot, type ResolveSpecifier };
export { outOfDate, refreshLatest } from "./update.ts";
export { INSTALL_COMMAND, install } from "./install.ts";
export { runShown } from "./effects.ts";
export type { Outcome, SpawnCapability } from "./effects.ts";

/** Imports a module by its URL (`import()` of the caller). */
export type LoadModule = (url: string) => Promise<unknown>;

/** Writes `files` (the files of a `WorkspaceBundle`) into `folder`, each linked to the provided
 * packages `player`, and gives the function that imports them by their paths in the bundle, with
 * `load`. A file names no source map: a test runner maps the frames of a file through the map
 * that it names, and the frames of a bundle stay plain, as in the app. `written` gets the path and
 * the source map of each file. */
export async function writtenBundle(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  files: readonly BundleOutput[],
  player: ImportMap,
  load: LoadModule,
  written?: ((at: string, map: string) => void) | null | undefined,
): Promise<LoadFile> {
  const at = (file: string): string => path.join(folder, ...file.split("/"));
  for (const file of files) {
    await capabilities.fs.mkdir(path.dirname(at(file.path)), { recursive: true });
    const code = linkBundle(file.code, player).replace(/^\/\/# sourceMappingURL=.*$/m, "");
    await capabilities.fs.writeFile(at(file.path), code);
    written?.(at(file.path), file.map);
  }
  return async (file) => {
    const url = pathToFileURL(at(file)).href;
    return { url, exports: await load(url) };
  };
}

/** A bare specifier's package name and subpath: `@a/b/c` is `@a/b` and `./c` (as the bundler reads it). */
function packageOf(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split("/");
  const size = specifier.startsWith("@") ? 2 : 1;
  const rest = parts.slice(size).join("/");
  return { name: parts.slice(0, size).join("/"), subpath: rest === "" ? "." : `./${rest}` };
}

/** The module of a `theme` specifier (#1444) that Node's `require.resolve` refused (an
 * `exports` with only an `import` condition, which an ES module load accepts): in the
 * `node_modules` folders from `folder` up to the filesystem root, as the bundler finds it
 * (`aula-project`'s `resolvePackage`), read through the file capability. */
function exportsFallback(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  specifier: string,
): string | undefined | null {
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
        let target: string | null | undefined = null;
        if (exports != null) {
          const parsedExports = Parsers.PackageExports.safeParse(exports);
          if (!parsedExports.success) {
            throw new Error(`${manifestFile}: exports: ${printErrors(parsedExports.errors)}`);
          }
          target = exportTarget(parsedExports.data, subpath);
        }
        if (target == null) {
          if (subpath === ".") {
            if (module != null) target = module;
            else if (main != null) target = main;
          } else target = subpath;
        }
        if (target == null) throw new Error(`${manifestFile} gives no target for "${subpath}"`);
        return path.resolve(pkgFolder, target);
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/** The `code` of an error that Node threw (`catch` binds `unknown`), or undefined when it has
 * none. */
const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error != null ? Reflect.get(error, "code") : undefined;

/** The message of an error, or the text of anything else that was thrown. */
const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** The resolver of a `theme` specifier (#1444) of the host of Node: Node resolution anchored
 * at the folder of `aula.json` (`createRequire` of that file, its `exports` field included),
 * with the bundler's `exports` reading as the fallback for an import-only `exports` (which
 * `require.resolve` refuses with `ERR_PACKAGE_PATH_NOT_EXPORTED`). */
function nodeResolveSpecifier(capabilities: Capabilities<FsCapability>): ResolveSpecifier {
  return async (folder, specifier) => {
    try {
      return { _tag: "Right", right: createRequire(path.join(folder, "aula.json")).resolve(specifier) };
    } catch (error) {
      if (errorCode(error) !== "ERR_PACKAGE_PATH_NOT_EXPORTED") {
        return { _tag: "Left", left: errorMessage(error) };
      }
      try {
        const fallback = exportsFallback(capabilities, folder, specifier);
        return fallback == null
          ? { _tag: "Left", left: errorMessage(error) }
          : { _tag: "Right", right: fallback };
      } catch (fallbackError) {
        return { _tag: "Left", left: errorMessage(fallbackError) };
      }
    }
  };
}

/** The root that an `aula.json` declares for `folder` (see `./root.ts`): a `theme` package
 * specifier resolves with the host resolver above unless `resolveSpecifier` gives another. */
export async function declaredRoot(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  root: string,
  folder: string,
  resolveSpecifier?: ResolveSpecifier | null | undefined,
): Promise<DeclaredRoot | null | undefined> {
  return coreDeclaredRoot(capabilities, root, folder, resolveSpecifier ?? nodeResolveSpecifier(capabilities));
}

/** The root that the `aula.json` of `folder` declares (`declaredRoot`), read one time in the run
 * and kept in `runStorage`: the start of a command and the load of the root read the same file. */
export function getDeclaredRootMemoized(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  root: string,
  folder: string,
  resolveSpecifier?: ResolveSpecifier | null | undefined,
): Promise<DeclaredRoot | null | undefined> {
  return once(capabilities, `root:${path.resolve(folder)}`, () =>
    declaredRoot(capabilities, root, folder, resolveSpecifier),
  );
}

/** Absolute paths that mark engine frames (never a chapter place). In the workspace these are
 * the `aula-engine` / `@beff/aula` package folders; in the published CLI bundle the engine
 * lives next to this chunk, so the chunk directory alone is enough. */
function gluePaths(): string[] {
  const here = fileURLToPath(import.meta.url);
  const dir = path.dirname(here);
  const out = [here, `${dir}${path.sep}`];
  for (const name of ["aula-engine", "aula"] as const) {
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
function installedPackage(file: string): { name: string; folder: string } | undefined | null {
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
  if (match?.[1] == null) return path.resolve(root, file);
  const rest = match[2] ?? "";
  const known = PACKAGES.get(match[1]);
  if (known != null) return path.join(known, rest);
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
export function host(
  capabilities: Capabilities<FsCapability>,
  engine: EngineClient,
  root: string,
  glue: readonly string[],
): Host {
  const all = [...GLUE, ...glue];
  const name = (file: string): string | undefined | null => {
    if (!file.startsWith("/") || all.some((g) => file.startsWith(g))) return undefined;
    const installed = installedPackage(file);
    if (installed == null) return path.relative(root, file);
    if (installed.name.startsWith("@beff/aula")) return undefined;
    PACKAGES.set(installed.name, installed.folder);
    return `node_modules/${installed.name}/${path.relative(installed.folder, file).split(path.sep).join("/")}`;
  };
  return {
    frames: (made) => stackFrames(engine, made),
    name,
    exists: (file) => capabilities.fs.existsSync(path.resolve(root, file)),
    media: (file) => {
      const full = diskPath(capabilities, root, file);
      const stat = capabilities.fs.statSync(full, { throwIfNoEntry: false });
      if (stat == null || !stat.isFile()) return undefined;
      return { size: stat.size, read: () => capabilities.fs.readFileSync(full) };
    },
  };
}

/** The entry module's video, series or library, as its author wrote it, and the inputs of its root
 * (#1461): the theme part of the root's `aula.json` and its language. A folder with no
 * `aula.json` has no root theme and is English. `resolveVideos` derives the videos from them. */
export interface LoadedEntry<T extends AulaVideo | AulaSeries | AulaLibrary = AulaVideo | AulaSeries | AulaLibrary> {
  readonly entry: T;
  /** The entry module (absolute) that the `aula.json` of the root names. */
  readonly file: string;
  readonly rootTheme: ThemePart;
  readonly language: NarrationLanguage;
  /** The `warningsAreErrors` field of the root's `aula.json`, false when it has none. */
  readonly warningsAreErrors: boolean;
}

/** The inputs of a run of `loaded`: its root's, the run's voice `voice` and the run's `notice`. */
export function inputsOf(
  loaded: LoadedEntry,
  voice: VideoInputs["voice"],
  notice: string | undefined | null,
): VideoInputs {
  const { rootTheme, language, warningsAreErrors } = loaded;
  return { rootTheme, language, warningsAreErrors, voice, notice };
}

/** Imports the entry module that the `aula.json` of `folder` (an absolute path) names, with
 * `load`, and with it every module that it imports (#1435). Its default export is a video or a
 * series. The theme part of that file (a relative path, or a package specifier resolved from
 * its folder, #1444) and its language come with it (`LoadedEntry`, #1433, #1429). A folder with
 * no `aula.json` is `no-aula-json`; a missing module
 * or a wrong export throws Problems naming the `aula.json`. An import error goes up as it is,
 * and the caller reports it at its line. It imports the modules outside an aula run: a module
 * that makes a Mobject at its top level fails. */
export async function loadEntry(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  load: LoadModule,
  root: string,
  folder: string,
  glue: readonly string[],
  resolveSpecifier?: ResolveSpecifier | null | undefined,
): Promise<LoadedEntry> {
  const shown = (at: string): string => path.relative(root, at) || ".";
  const declared = await getDeclaredRootMemoized(capabilities, root, folder, resolveSpecifier);
  if (declared == null) throw new Problems([noAulaJson(shown(folder))]);
  const file = declared.entry;
  if (!capabilities.fs.existsSync(file)) throw missingModuleError(root, declared, "entry");
  await textEngine(capabilities, declared.language);
  const loaded = await importUserModule(() => load(pathToFileURL(file).href));
  if (loaded._tag === "Left") throw loaded.left;
  const exported: unknown = propertyOf(loaded.right, "default");
  if (!isAulaVideo(exported) && !isAulaSeries(exported) && !isAulaLibrary(exported)) {
    const rel = path.relative(root, file);
    throw new Problems([
      error(
        `the default export of ${rel} is not an AulaVideo, an AulaSeries or an AulaLibrary, as ${shown(declared.file)} declares it as entry`,
        { code: "not-entry", location: { file: rel, line: 1, col: 0 }, hint: ENTRY_HINT },
      ),
    ]);
  }
  if (!capabilities.fs.existsSync(declared.theme)) throw missingModuleError(root, declared, "theme");
  const themeLoaded = await importUserModule(() => load(pathToFileURL(declared.theme).href));
  if (themeLoaded._tag === "Left") throw themeLoaded.left;
  const part = themePartOf(
    {
      file: shown(declared.file),
      written: declared.themeWritten,
      module: declared.themeSpecifier ?? shown(declared.theme),
    },
    propertyOf(themeLoaded.right, "default"),
  );
  if (part._tag === "Left") throw new Problems(part.left);
  const { language, warningsAreErrors } = declared;
  return { entry: exported, file, rootTheme: part.right, language, warningsAreErrors };
}

/** Imports the entry module of `folder` (`loadEntry`) and resolves one of its videos for the
 * voice that it recommends, with no `--notice`, with its chapters (`resolveChapters`): the video
 * `video` (an id) of its series, or its one video. */
export async function loadVideo(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>,
  load: LoadModule,
  root: string,
  folder: string,
  glue: readonly string[],
  resolveSpecifier?: ResolveSpecifier | null | undefined,
  video?: string | null | undefined,
): Promise<ResolvedVideo> {
  const loaded = await loadEntry(capabilities, load, root, folder, glue, resolveSpecifier);
  const { entry } = loaded;
  const shown = path.relative(root, loaded.file);
  if (video == null && !isAulaVideo(entry)) {
    throw wrongArgument(`${shown} is a series, not one video`, "give the id of one of its videos");
  }
  const found = await pickedVideo(capabilities, loaded, video);
  if (found == null) throw wrongArgument(`${shown} has no video ${String(video)}`);
  // The chapter modules import outside the run.
  return resolveChapters(found);
}

/** The video `video` (an id) of the entry of `loaded`, or its one video, resolved in an aula run
 * for the voice that it recommends, with no `--notice`. */
async function pickedVideo(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability | TexCapability>,
  loaded: LoadedEntry,
  video: string | null | undefined,
): Promise<LazyVideo | null | undefined> {
  await using run = await videoRun(capabilities);
  const inputs = inputsOf(loaded, recommendedVoice, undefined);
  const { entry } = loaded;
  if (video == null && isAulaVideo(entry)) return resolveVideo(entry, inputs);
  return resolveVideos(entry, inputs).videos.find((each) => each.id === video);
}

/** `d` with its source line from the file under `root` (the workspace root), when it has a
 * location, no source yet, and the file has that line. */
export async function withSource(
  capabilities: Capabilities<FsCapability>,
  root: string,
  d: Diagnostic,
): Promise<Diagnostic> {
  if (d.source != null || d.location == null) return d;
  const file = diskPath(capabilities, root, d.location.file);
  if (!capabilities.fs.existsSync(file)) return d;
  const text = await capabilities.fs.readFile(file, "utf8");
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const line = lines[d.location.line - 1];
  return line == null || d.location.line < 1 ? d : { ...d, source: line.replace(/\r$/, "") };
}

export { oneVersion } from "./versions.ts";
