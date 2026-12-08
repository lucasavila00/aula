// The parts of the project operations that need Node: the host of Node, the load of a project
// folder and the source lines of diagnostics. A project is a folder with `index.ts`, whose default
// export is made by `defineProject` (in @beff/aula): its title, its theme and its chapters in
// order. The folder also has the chapter modules and the project's other files.

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { isProjectDefinition, type ProjectDefinition } from "@beff/aula-core";
import {
  definedAt,
  type Host,
  importUserModule,
  initG2p,
  loadEngine,
  loadTex,
  slugOf,
  v8Frames,
} from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";
import { projectName } from "@beff/aula-bundle";
import type { FsCapability } from "@beff/aula-narration/node";
import { diagnosticsOf, error, Problems, wrongArgument } from "./diagnostics.ts";

/** The file operations of the tools (@beff/aula-narration defines them, so the core packages and
 * the CLI take the same capability). */
export type { FsCapability };

/** Imports a module by its URL (`import()` of the caller). */
export type LoadModule = (url: string) => Promise<unknown>;

/** The module of a project folder: its default export is the project. */
const PROJECT_MODULE = "index.ts";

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
 * own files) have no name. Its owner root of a file is the folder of the nearest `package.json`
 * (the project folder comes first: `resolveAsset`). It reads the file system for `exists` and
 * `media`. */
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
  const roots = new Map<string, string>();
  /** The folder of the nearest package.json above the folder `dir`, from `root` ("" when none). */
  const packageRoot = (dir: string): string => {
    const known = roots.get(dir);
    if (known !== undefined) return known;
    const parent = path.dirname(dir);
    const found = capabilities.fs.existsSync(path.join(dir, "package.json"))
      ? path.relative(root, dir)
      : parent === dir
        ? ""
        : packageRoot(parent);
    roots.set(dir, found);
    return found;
  };
  return {
    frames: v8Frames,
    name,
    owner: (file) => {
      const named = name(file);
      if (named === undefined) return undefined;
      const installed = installedPackage(file);
      if (installed !== undefined) return { root: `node_modules/${installed.name}`, file: named };
      return { root: packageRoot(path.dirname(file)), file: named };
    },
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

function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

/** The chapter files that `projectFile` (`index.ts`) lists in `chapters: [ … ]`, with each
 * chapter's `NN-<slug>` name from its `heading` (or its file name when its heading cannot be read). */
function listedChapters(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  projectFile: string,
): { number: number; file: string; name: string }[] {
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
  return ids.flatMap((id, index) => {
    const chapterFile = imports.get(id);
    if (chapterFile === undefined) return [];
    const number = index + 1;
    const body = capabilities.fs.existsSync(chapterFile) ? capabilities.fs.readFileSync(chapterFile, "utf8") : "";
    const heading = /heading\s*:\s*(?:say\s*`([^`$]+)`|"([^"]+)"|'([^']+)')/.exec(body);
    const raw = heading?.[1] ?? heading?.[2] ?? heading?.[3] ?? path.basename(chapterFile, path.extname(chapterFile));
    const slug = slugOf(raw) || path.basename(chapterFile, path.extname(chapterFile));
    return [{ number, file: chapterFile, name: `${String(number).padStart(2, "0")}-${slug}` }];
  });
}

/** When `only` names chapters and `thrown` failed in another chapter module of `projectFile`,
 * returns the diagnostic naming that chapter (`stopped by an error in NN-…: …`). */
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
  const isWanted = (entry: { number: number; name: string }): boolean =>
    wanted.some((w) => w === entry.name || Number(/^(\d+)-/.exec(w)?.[1]) === entry.number);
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

/** Imports the project module of `folder` (an absolute path) with `load`, and with it every
 * chapter module. Its default export is the project. A folder with no project module or a wrong
 * export throws Problems; when `only` names chapters and another chapter module fails during
 * import, throws Problems naming that chapter; any other import error goes up as it is, and the
 * caller reports it at its line. It loads the engine first: the project's code calls it. */
export async function loadProject(
  capabilities: Capabilities<FsCapability>,
  load: LoadModule,
  root: string,
  folder: string,
  only: readonly string[] = [],
  glue: readonly string[] = [],
): Promise<ProjectDefinition> {
  const file = path.join(folder, PROJECT_MODULE);
  if (!capabilities.fs.existsSync(file)) {
    throw wrongArgument(
      `${path.relative(root, folder) || "."} has no ${PROJECT_MODULE}`,
      `give the project folder: the folder with ${PROJECT_MODULE}`,
    );
  }
  await loadEngine();
  await initG2p();
  await loadTex();
  const loaded = await importUserModule(() => load(pathToFileURL(file).href));
  if (loaded._tag === "Left") {
    throw stoppedByOtherChapter(capabilities, root, folder, file, only, glue, loaded.left) ?? loaded.left;
  }
  const module: unknown = loaded.right;
  const exported: unknown = propertyOf(module, "default");
  if (!isProjectDefinition(exported)) {
    const rel = path.relative(root, file);
    throw new Problems([
      error(`the default export of ${rel} is not made by defineProject`, {
        location: { file: rel, line: 1, col: 0 },
        hint: 'write `export default defineProject({ title, music: { seed: "my-video" }, chapters: [ … ] })`',
      }),
    ]);
  }
  return exported;
}

/** The folder of a project: the folder of its `index.ts`. */
export const folderOf = (project: ProjectDefinition): string => path.dirname(definedAt(project).file);

/** The name of a project: the name of its folder without the order prefix (`01-`), in messages
 * and in the line of `check`. */
export const nameOf = (project: ProjectDefinition): string => projectName(path.basename(folderOf(project)));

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
