// A project is a folder with `index.ts`, whose default export is made by `defineProject` (in
// @beff/aula): its title, its theme and its chapters in order. The folder also has the chapter
// modules and the project's other files. Each command takes the path of the project folder.
// The CLI entry loads the project one time, and the commands take its `ProjectDefinition`.
//
// A command names a chapter by its name. The title card (`title`) has no chapter: its heading is
// the project title. A result goes to the path that the command takes.

import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import { isProjectDefinition, type ProjectDefinition } from "@beff/aula";
import { definedAt, type Host, v8Frames } from "@beff/aula/run";
import type { FsCapability } from "./capabilities.ts";
import { Problems, error, wrongArgument } from "./problems.ts";

/** The module of a project folder: its default export is the project. */
const PROJECT_MODULE = "index.ts";

/** True when `file` exists. */
export function exists(capabilities: Capabilities<FsCapability>, file: string | URL): boolean {
  return capabilities.fs.existsSync(file);
}

/** The glue between a chapter and the engine: its frames are never a chapter place. */
const GLUE = [
  `${path.dirname(new URL(import.meta.resolve("@beff/aula")).pathname)}/`,
  new URL(import.meta.url).pathname,
];

/** The host of the CLI, with `root` (the working directory): it names the absolute paths of the
 * user's own files from `root` (installed packages are not the user's), and reads the file
 * system for `exists`. */
export function host(capabilities: Capabilities<FsCapability>, root: string): Host {
  return {
    frames: v8Frames,
    name: (file) =>
      file.startsWith("/") && !file.includes("/node_modules/") && !GLUE.some((g) => file.startsWith(g))
        ? path.relative(root, file)
        : undefined,
    exists: (file) => exists(capabilities, path.resolve(root, file)),
  };
}

function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

/** Imports the project module of `folder` (an absolute path), and with it every chapter module.
 * Its default export is the project. A folder with no project module or a wrong export throws
 * Problems; an import error goes up as it is, and the CLI reports it at its line. */
export async function loadProject(
  capabilities: Capabilities<FsCapability>,
  root: string,
  folder: string,
): Promise<ProjectDefinition> {
  const file = path.join(folder, PROJECT_MODULE);
  if (!exists(capabilities, file)) {
    throw wrongArgument(
      `${path.relative(root, folder) || "."} has no ${PROJECT_MODULE}`,
      `give the project folder: the folder with ${PROJECT_MODULE}`,
    );
  }
  const module: unknown = await import(pathToFileURL(file).href);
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

/** The name of a project: the name of its folder, in messages and in the line of `check`. */
export const nameOf = (project: ProjectDefinition): string => path.basename(folderOf(project));

/** The storyboard header: `# <title>`, then the project's storyboard. */
export function header(project: ProjectDefinition): string {
  const body = project.storyboard.trim();
  return body === "" ? `# ${project.title}\n` : `# ${project.title}\n\n${body}\n`;
}

/** The chapter index of `name`: a chapter name such as `02-the-run`, or `title`. */
export function chapterIndex(names: readonly string[], name: string): number {
  const at = names.indexOf(name);
  if (at >= 0) return at;
  throw wrongArgument(`No chapter '${name}': use one of [${names.join(", ")}]`);
}
