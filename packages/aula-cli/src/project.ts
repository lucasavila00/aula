// A project is a folder with `index.ts`, whose default export is made by `defineProject` (in
// @beff/aula): its title, its theme and its chapters in order. The folder also has the chapter
// modules and the project's other files. Each command takes the path of the project folder.
//
// A command names a chapter by its name. The title card (`title`) has no chapter: its heading is
// the project title. A result goes to the path that the command takes.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ProjectDefinition, ChapterDefinition } from "@beff/aula";
import { chapterNames } from "@beff/aula/run";
import type { FsCapability } from "./capabilities.ts";
import { wrongArgument } from "./problems.ts";

/** The module of a project folder: its default export is the project. */
export const PROJECT_MODULE = "index.ts";

/** One project, as plain data. Paths are absolute. */
export interface Project {
  /** The module that calls defineProject: the `index.ts` of the project folder. */
  file: string;
  /** The folder of that module. */
  folder: string;
  /** The name of the project folder: the project's name in messages, in the web app and in
   * zip names. */
  name: string;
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

/** The project of `definition`, the default export of a project module (checked by the
 * caller). */
export function projectOf(definition: ProjectDefinition): LoadedProject {
  return {
    file: definition.place.file,
    folder: path.dirname(definition.place.file),
    name: path.basename(path.dirname(definition.place.file)),
    title: definition.title,
    storyboard: definition.storyboard,
    theme: definition.theme,
    modules: definition.chapters.map((c) => c.place.file),
    chapters: definition.chapters,
    names: chapterNames(definition),
  };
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
