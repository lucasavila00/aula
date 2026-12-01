// The workspace and its projects. A project is a folder with `index.ts`, whose default export is
// made by `defineProject` (in @beff/aula): its title, its theme and its chapters in order. The
// folder also has the chapter modules and the project's other files.
//
// The workspace root is the nearest folder, from the working directory upward, that has a
// `projects` folder. Its projects are the folders `projects/<folder>/` that have `index.ts`, in
// the order of their names. No file lists them. Lock files and the file names in diagnostics are
// relative to the workspace root; the CLI runs from it.
//
// A command names a project by the slug of its title, and a chapter by its name.
// The title card (`title`) has no chapter: its heading is the project title. A result goes to
// the path that the command takes.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition, ChapterDefinition } from "@beff/aula";
import { chapterNames, slugOf } from "@beff/aula/run";
import type { FsCapability } from "./capabilities.ts";
import { wrongArgument } from "./problems.ts";

/** A workspace: the absolute path of its root, the folder that has `projects/`. */
export interface Workspace {
  root: string;
}

/** The folder of a workspace that holds its project folders. */
export const PROJECTS = "projects";
/** The module of a project folder: its default export is the project. */
export const PROJECT_MODULE = "index.ts";

/** One project, as plain data. Paths are absolute. */
export interface Project {
  /** The module that calls defineProject: the `index.ts` of the project folder. */
  file: string;
  /** The folder of that module. */
  folder: string;
  /** The slug of the title: the project's name in commands. */
  slug: string;
  /** The project title (chapter 0). */
  title: string;
  /** The storyboard header. */
  storyboard: string;
  /** The file of each chapter module, chapter 1 first. */
  modules: string[];
  /** The chapter names in narration order: the title card, then `NN-<heading slug>`. */
  names: string[];
}

/** An imported project: with its theme and its chapters, chapter 1 first. */
export interface LoadedProject extends Project {
  theme: ProjectDefinition["theme"];
  chapters: readonly ChapterDefinition[];
}

/** True when `file` exists. */
export function exists(capabilities: Capabilities<FsCapability>, file: string | URL): boolean {
  return capabilities.fs.existsSync(file);
}

/** The workspace of `cwd`: the nearest folder upward that has a `projects` folder. */
export function findWorkspace(capabilities: Capabilities<FsCapability>, cwd: string): Workspace {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (exists(capabilities, path.join(dir, PROJECTS))) return { root: dir };
    if (path.dirname(dir) === dir) {
      throw new Error(
        `No aula workspace in ${cwd} or above: a workspace is a folder with a ${PROJECTS}/ folder, and each project is a folder ${PROJECTS}/<name>/ with ${PROJECT_MODULE}`,
      );
    }
  }
}

/** The project modules of `workspace`: each `projects/<folder>/index.ts`, in the order of the
 * folder names. */
export async function projectModules(
  capabilities: Capabilities<FsCapability>,
  workspace: Workspace,
): Promise<string[]> {
  const folder = path.join(workspace.root, PROJECTS);
  return (await capabilities.fs.readdir(folder))
    .toSorted()
    .map((name) => path.join(folder, name, PROJECT_MODULE))
    .filter((file) => exists(capabilities, file));
}

/** A path relative to the workspace root, as diagnostics name files. */
function relative(workspace: Pick<Workspace, "root">, file: string): string {
  return path.relative(workspace.root, file);
}

/** The projects of `definitions`, the default exports of the project modules (checked by the
 * caller). */
export function projectsOf(
  workspace: Pick<Workspace, "root">,
  definitions: readonly ProjectDefinition[],
): LoadedProject[] {
  const out: LoadedProject[] = [];
  for (const d of definitions) {
    const slug = slugOf(d.title);
    const twin = out.find((p) => p.slug === slug);
    if (twin !== undefined) {
      throw new Error(
        `${relative(workspace, d.place.file)}:${String(d.place.line)}: the title ${JSON.stringify(d.title)} has the slug ${slug}, like ${JSON.stringify(twin.title)} in ${relative(workspace, twin.file)}: give each project its own title`,
      );
    }
    out.push({
      file: d.place.file,
      folder: path.dirname(d.place.file),
      slug,
      title: d.title,
      storyboard: d.storyboard,
      theme: d.theme,
      modules: d.chapters.map((c) => c.place.file),
      chapters: d.chapters,
      names: chapterNames(d),
    });
  }
  return out;
}

/** The project `name`: the slug of its title. */
export function pickProject<P extends Project>(projects: readonly P[], name: string): P {
  const found = projects.find((p) => p.slug === name);
  if (found === undefined) {
    throw wrongArgument(`No project '${name}': use one of [${projects.map((p) => p.slug).join(", ")}]`);
  }
  return found;
}

/** The storyboard header: `# <title>`, then the project's storyboard. */
export function header(project: Project): string {
  const body = project.storyboard.trim();
  return body === "" ? `# ${project.title}\n` : `# ${project.title}\n\n${body}\n`;
}

/** The chapter index of `name`: a chapter name such as `02-the-run`, or `title`. */
export function chapterIndex(names: readonly string[], name: string): number {
  const at = names.indexOf(name);
  if (at >= 0) return at;
  throw wrongArgument(`No chapter '${name}': use one of [${names.join(", ")}]`);
}
