// The parts of the project operations that need Node: the host of Node, the load of a project
// folder and the source lines of diagnostics. A project is a folder with `index.ts`, whose default
// export is made by `defineProject` (in @beff/aula): its title, its theme and its chapters in
// order. The folder also has the chapter modules and the project's other files.

import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { isProjectDefinition, type ProjectDefinition } from "@beff/aula";
import { definedAt, type Host, loadEngine, v8Frames } from "@beff/aula/run";
import type { Diagnostic } from "@beff/aula/text";
import { projectName } from "@beff/aula-bundle";
import type { FsCapability } from "@beff/aula-narration/node";
import { Problems, error, wrongArgument } from "./diagnostics.ts";

/** The file operations of the tools (@beff/aula-narration defines them, so the core packages and
 * the CLI take the same capability). */
export type { FsCapability };

/** Imports a module by its URL (`import()` of the caller). */
export type LoadModule = (url: string) => Promise<unknown>;

/** The module of a project folder: its default export is the project. */
const PROJECT_MODULE = "index.ts";

/** The glue between a chapter and the engine: its frames are never a chapter place. */
const GLUE = [
  `${path.dirname(new URL(import.meta.resolve("@beff/aula")).pathname)}/`,
  new URL(import.meta.url).pathname,
];

/** The host of Node, with `root` (the working directory): it names the absolute paths of the
 * user's own files from `root` (installed packages are not the user's), and reads the file
 * system for `exists` and `media`. The files `glue` (absolute paths) are also glue: the caller's own files. */
export function host(capabilities: Capabilities<FsCapability>, root: string, glue: readonly string[] = []): Host {
  const all = [...GLUE, ...glue];
  return {
    frames: v8Frames,
    name: (file) =>
      file.startsWith("/") && !file.includes("/node_modules/") && !all.some((g) => file.startsWith(g))
        ? path.relative(root, file)
        : undefined,
    exists: (file) => capabilities.fs.existsSync(path.resolve(root, file)),
    media: (file) => {
      const full = path.resolve(root, file);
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

/** Imports the project module of `folder` (an absolute path) with `load`, and with it every
 * chapter module. Its default export is the project. A folder with no project module or a wrong
 * export throws Problems; an import error goes up as it is, and the caller reports it at its
 * line. It loads the engine first: the project's code calls it. */
export async function loadProject(
  capabilities: Capabilities<FsCapability>,
  load: LoadModule,
  root: string,
  folder: string,
): Promise<ProjectDefinition> {
  const file = path.join(folder, PROJECT_MODULE);
  if (!capabilities.fs.existsSync(file)) {
    throw wrongArgument(
      `${path.relative(root, folder) || "."} has no ${PROJECT_MODULE}`,
      `give the project folder: the folder with ${PROJECT_MODULE}`,
    );
  }
  await loadEngine();
  const module: unknown = await load(pathToFileURL(file).href);
  const exported: unknown = propertyOf(module, "default");
  if (!isProjectDefinition(exported)) {
    const rel = path.relative(root, file);
    throw new Problems([
      error(`the default export of ${rel} is not made by defineProject`, {
        location: { file: rel, line: 1, col: 0 },
        hint: "write `export default defineProject({ title, theme, chapters: [ … ] })`",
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
  const file = path.resolve(root, d.location.file);
  if (!capabilities.fs.existsSync(file)) return d;
  const text = await capabilities.fs.readFile(file, "utf8");
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const line = lines[d.location.line - 1];
  return line === undefined || d.location.line < 1 ? d : { ...d, source: line.replace(/\r$/, "") };
}
