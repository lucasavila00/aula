// The chapter runner: imports a project module (and with it its chapters), reads
// a chapter or draws it on the engine (readChapter and renderChapter in @beff/aula), and turns
// every failure into a diagnostic at the module line: an engine rule, a kit error, a JS error,
// an import or syntax error. Chapters run in this process, on the one engine instance.
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/aula";
import { type Host, v8Frames } from "@beff/aula/run";
import type { ChapterText, Narration } from "@beff/aula/text";
import type { FsCapability, RunResult, RunnerLike } from "./capabilities.ts";
import { Problems, error, withSources, wrongArgument } from "./problems.ts";
import { type LoadedProject, PROJECT_MODULE, exists, projectOf } from "./project.ts";

/** Options of a render pass. */
interface BuildOptions {
  /** Frames per second. */
  fps: number;
  /** Run every check and draw no frames. */
  lint: boolean;
  /** Where to write the Lottie JSON; with null, the chapter is drawn and no file is written. */
  lottiePath: string | null;
}

/** The glue between a chapter and the engine: its frames are never a chapter place. */
const GLUE = [
  `${path.dirname(new URL(import.meta.resolve("@beff/aula")).pathname)}/`,
  new URL(import.meta.url).pathname,
];

/** How the runner names stack frames: absolute paths of the user's own files, from `root` (the
 * working directory). Installed packages are not the user's. */
export function host(root: string): Host {
  return {
    frames: v8Frames,
    name: (file) =>
      file.startsWith("/") && !file.includes("/node_modules/") && !GLUE.some((g) => file.startsWith(g))
        ? path.relative(root, file)
        : undefined,
  };
}

function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

/** Imports the project module `file` (an absolute path), and with it every chapter module. Its
 * default export is the project. A wrong export throws Problems; an import error goes up as it
 * is, and the CLI reports it at its line. */
export async function loadProject(root: string, file: string): Promise<LoadedProject> {
  const module: unknown = await import(pathToFileURL(file).href);
  const exported: unknown = propertyOf(module, "default");
  if (!Engine.isProjectDefinition(exported)) {
    const rel = path.relative(root, file);
    throw new Problems([
      error(`the default export of ${rel} is not made by defineProject`, {
        location: { file: rel, line: 1, col: 0 },
        hint: "write `export default defineProject({ title, theme, chapters: [ … ] })`",
      }),
    ]);
  }
  return projectOf(exported);
}

/** Reads chapter `index` (from 1): what its chapter writes. */
export async function chapterText(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: LoadedProject,
  index: number,
): Promise<RunResult & { text?: ChapterText | undefined }> {
  const run = Engine.readChapter(project, index, { host: host(root) });
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  return run.value === undefined ? { ok: false, diagnostics } : { ok: run.ok, diagnostics, text: run.value };
}

/** Draws chapter `index` (0 is the title card) against the narration:
 * its Lottie, its length in frames and the lint findings. Only that chapter must be narrated. */
export async function buildChapter(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: LoadedProject,
  index: number,
  narration: Narration,
  options: BuildOptions,
): Promise<RunResult & { frames: number }> {
  const run = Engine.renderChapter(project, index, {
    host: host(root),
    narration,
    fps: options.fps,
    lint: options.lint,
  });
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  if (run.value === undefined) return { ok: false, diagnostics, frames: 0 };
  if (options.lottiePath !== null) await capabilities.fs.writeFile(options.lottiePath, run.value.lottie, "utf8");
  return { ok: run.ok, diagnostics, frames: run.value.frames };
}

/** The runner in this process, with `root` (the working directory) for the file names: it imports
 * each project module once, on first use. The commands use it. */
export function inProcess(capabilities: Capabilities<FsCapability>, root: string): RunnerLike {
  const loaded = new Map<string, Promise<LoadedProject>>();
  const project = (folder: string): Promise<LoadedProject> => {
    const file = path.join(folder, PROJECT_MODULE);
    if (!exists(capabilities, file)) {
      throw wrongArgument(
        `${path.relative(root, folder) || "."} has no ${PROJECT_MODULE}`,
        `give the project folder: the folder with ${PROJECT_MODULE}`,
      );
    }
    let found = loaded.get(folder);
    if (found === undefined) loaded.set(folder, (found = loadProject(root, file)));
    return found;
  };
  return {
    project,
    chapterText: async (p, index) => chapterText(capabilities, root, await project(p.folder), index),
    buildChapter: async (p, index, narration, options) =>
      buildChapter(capabilities, root, await project(p.folder), index, narration, options),
  };
}
