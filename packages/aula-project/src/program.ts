// The parts of the project operations that only the command uses: the host over the files of the disk
// and the load of the entry module of a repository. The default export of the entry is a video
// (`AulaVideo` in @beff/aula: its id, its title, its theme and its chapters in order) or a
// playlist (`AulaPlaylist`: its videos, in order) or a library (`AulaLibrary`: its playlists, in order).

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { type Host, getEngine, once, type RunStorageCapability, stackFrames } from "aula-engine";
import type { CodeOutput } from "aula-engine/site";
import type { LoadFile } from "./loaded-repository.ts";
import type { FsCapability } from "aula-voice/program";

import { declaredRepository, type DeclaredRepository } from "./repository.ts";
import type { SiteCapability } from "./site.ts";

/** The file operations of the tools (aula-voice defines them, so the core packages and
 * the CLI take the same capability). */
export type { FsCapability };

export type { DeclaredRepository };
export type { Site, SiteCapability } from "./site.ts";
export { type FetchLatest, refreshLatest } from "./update.ts";

/** Imports a module by its URL (`import()` of the caller). */
export type LoadModule = (url: string) => Promise<unknown>;

/** The path of the file `file` of a bundle in `folder`. */
export const fileAt = (folder: string, file: string): string => path.join(folder, ...file.split("/"));

/** The function that imports the files that `writtenBundle` wrote into `folder`, by their paths in the bundle, with
 * `load`. */
export const loadWritten =
  (folder: string, load: LoadModule): LoadFile =>
  async (file) => {
    const url = pathToFileURL(fileAt(folder, file)).href;
    return { url, exports: await load(url) };
  };

/** Writes `files` (the files of a `RepositoryBundle`) into `folder`, each linked to the provided
 * packages with `link`, and gives the function that imports them by their paths in the bundle, with
 * `load`. A file names no source map: a test runner maps the frames of a file through the map
 * that it names, and the frames of a bundle stay plain, as in the app. `written` gets the path and
 * the source map of each file. */
export async function writtenBundle(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  files: readonly Pick<CodeOutput, "path" | "code" | "map">[],
  link: (code: string) => string,
  load: LoadModule,
  written?: ((at: string, map: string) => void) | null | undefined,
): Promise<LoadFile> {
  for (const file of files) {
    const at = fileAt(folder, file.path);
    await capabilities.fs.mkdir(path.dirname(at), { recursive: true });
    const code = link(file.code).replace(/^\/\/# sourceMappingURL=.*$/m, "");
    await capabilities.fs.writeFile(at, code);
    written?.(at, file.map);
  }
  return loadWritten(folder, load);
}

export { declaredRepository };

/** The repository that the `aula.json` of `folder` declares (`declaredRepository`), read one time in the run
 * and kept in `runStorage`: the start of a command and the load of the repository read the same file. */
export function getDeclaredRepositoryMemoized(
  capabilities: Capabilities<FsCapability | RunStorageCapability | SiteCapability>,
  repository: string,
  folder: string,
): Promise<DeclaredRepository | null | undefined> {
  return once(capabilities, `repository:${JSON.stringify([repository, path.resolve(folder)])}`, () =>
    declaredRepository(capabilities, repository, folder),
  );
}

/** Absolute paths that mark engine frames (never a chapter place). In the workspace these are
 * the `aula-engine` / `@beff/aula` package folders; in the published CLI bundle the engine
 * lives next to this chunk, so the chunk directory alone is enough. */
function gluePaths(): string[] {
  const here = fileURLToPath(import.meta.url);
  const dir = path.dirname(here);
  const packages = here.endsWith(".ts") ? ["aula-engine", "aula"] : [];
  return [here, `${dir}${path.sep}`, ...packages.map((name) => `${path.resolve(dir, "..", "..", name)}${path.sep}`)];
}

const GLUE = gluePaths();

/** The folders of the packages in `node_modules` that a host has named, by
 * `node_modules/<name>`: `diskPath` reads their files. */
const getPackageFoldersMemoized = (capabilities: Capabilities<RunStorageCapability>): Map<string, string> =>
  once(capabilities, "package-folders", () => new Map<string, string>());

/** The absolute path of `file`, a path from `repository` as `host` names it: a file of
 * a package in `node_modules` is `node_modules/<name>/…`, in the folder where the package was
 * found (else in the first `node_modules` from `repository` up that has it). */
export function diskPath(
  capabilities: Capabilities<FsCapability | RunStorageCapability>,
  repository: string,
  file: string,
): string {
  const parsed = getEngine(capabilities).report.packagePath(file);
  if (parsed == null) return path.resolve(repository, file);
  const known = getPackageFoldersMemoized(capabilities).get(parsed.name);
  if (known != null) return path.join(known, parsed.inside);
  for (let dir = path.resolve(repository); ;) {
    const folder = path.join(dir, "node_modules", parsed.name);
    if (capabilities.fs.existsSync(folder)) return path.join(folder, parsed.inside);
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(repository, file);
    dir = parent;
  }
}

/** The host over the disk, with `repository` (the working directory). It names the absolute paths of the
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
    const named = getEngine(capabilities).report.hostFileName(repository, file, all);
    if (named.package != null) getPackageFoldersMemoized(capabilities).set(named.package.name, named.package.folder);
    return named.name;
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

export { latestFile, oneVersion } from "./versions.ts";
