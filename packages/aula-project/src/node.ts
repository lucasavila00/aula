// The parts of the project operations that need Node: the host of Node, the load of the entry
// module of a repository and the source lines of diagnostics. The default export of the entry is a video
// (`AulaVideo` in @beff/aula: its id, its title, its theme and its chapters in order) or a
// series (`AulaSeries`: its videos, in order) or a library (`AulaLibrary`: its series, in order).

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import {
  type AssetsCapability,
  type Host,
  type Diagnostic,
  getEngineMemoized,
  once,
  type RunStorageCapability,
  stackFrames,
} from "aula-engine";
import type { BundleOutput, ImportMap } from "./bundle.ts";
import type { LoadFile } from "./workspace.ts";
import type { FsCapability } from "aula-voice/node";

import { declaredRepository, type DeclaredRepository } from "./repository.ts";

/** The file operations of the tools (aula-voice defines them, so the core packages and
 * the CLI take the same capability). */
export type { FsCapability };

export type { DeclaredRepository };
export { refreshLatest } from "./update.ts";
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
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  folder: string,
  files: readonly BundleOutput[],
  player: ImportMap,
  load: LoadModule,
  written?: ((at: string, map: string) => void) | null | undefined,
): Promise<LoadFile> {
  const engine = await getEngineMemoized(capabilities);
  const at = (file: string): string => path.join(folder, ...file.split("/"));
  for (const file of files) {
    await capabilities.fs.mkdir(path.dirname(at(file.path)), { recursive: true });
    const code = engine.site.linkBundle(file.code, Object.entries(player)).replace(/^\/\/# sourceMappingURL=.*$/m, "");
    await capabilities.fs.writeFile(at(file.path), code);
    written?.(at(file.path), file.map);
  }
  return async (file) => {
    const url = pathToFileURL(at(file)).href;
    return { url, exports: await load(url) };
  };
}

export { declaredRepository };

/** The repository that the `aula.json` of `folder` declares (`declaredRepository`), read one time in the run
 * and kept in `runStorage`: the start of a command and the load of the repository read the same file. */
export function getDeclaredRepositoryMemoized(
  capabilities: Capabilities<AssetsCapability | FsCapability | RunStorageCapability>,
  repository: string,
  folder: string,
): Promise<DeclaredRepository | null | undefined> {
  return once(capabilities, `repository:${path.resolve(folder)}`, () =>
    declaredRepository(capabilities, repository, folder),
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

/** The absolute path of `file`, a path from `repository` as a host of Node names it: a file of a
 * package in `node_modules` is `node_modules/<name>/…`, in the folder where the package was
 * found (else in the first `node_modules` from `repository` up that has it). */
export function diskPath(capabilities: Capabilities<FsCapability>, repository: string, file: string): string {
  const match = /^node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/.exec(file);
  if (match?.[1] == null) return path.resolve(repository, file);
  const rest = match[2] ?? "";
  const known = PACKAGES.get(match[1]);
  if (known != null) return path.join(known, rest);
  for (let dir = path.resolve(repository); ;) {
    const folder = path.join(dir, "node_modules", match[1]);
    if (capabilities.fs.existsSync(folder)) return path.join(folder, rest);
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(repository, file);
    dir = parent;
  }
}

/** The host of Node, with `repository` (the working directory). It names the absolute paths of the
 * user's own files from `repository`, and a file of a package in `node_modules` as
 * `node_modules/<name>/…`. aula's own files (the engine, and the files `glue`: the caller's
 * own files) have no name. An imported file is named the same way (`assetModule`: its absolute
 * path). It reads the file system for `exists` and `media`. */
export function host(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  glue: readonly string[],
): Host {
  const all = [...GLUE, ...glue];
  const name = (file: string): string | undefined | null => {
    if (!file.startsWith("/") || all.some((g) => file.startsWith(g))) return undefined;
    const installed = installedPackage(file);
    if (installed == null) return path.relative(repository, file);
    if (installed.name.startsWith("@beff/aula")) return undefined;
    PACKAGES.set(installed.name, installed.folder);
    return `node_modules/${installed.name}/${path.relative(installed.folder, file).split(path.sep).join("/")}`;
  };
  return {
    frames: (made) => stackFrames(capabilities, made),
    name,
    exists: (file) => capabilities.fs.existsSync(path.resolve(repository, file)),
    media: (file) => {
      const full = diskPath(capabilities, repository, file);
      const stat = capabilities.fs.statSync(full, { throwIfNoEntry: false });
      if (stat == null || !stat.isFile()) return undefined;
      return { size: stat.size, read: () => capabilities.fs.readFileSync(full) };
    },
  };
}

/** `d` with its source line from the file under `repository` (the workspace folder), when it has a
 * location, no source yet, and the file has that line. */
export async function withSource(
  capabilities: Capabilities<FsCapability>,
  repository: string,
  d: Diagnostic,
): Promise<Diagnostic> {
  if (d.source != null || d.location == null) return d;
  const file = diskPath(capabilities, repository, d.location.file);
  if (!capabilities.fs.existsSync(file)) return d;
  const text = await capabilities.fs.readFile(file, "utf8");
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const line = lines[d.location.line - 1];
  return line == null || d.location.line < 1 ? d : { ...d, source: line.replace(/\r$/, "") };
}

export { oneVersion } from "./versions.ts";
