// The chapter runner: imports the workspace's project modules (and with them their chapters), reads
// a chapter or draws it on the engine (readChapter and renderChapter in @beff/aula), and turns
// every failure into a diagnostic at the module line: an engine rule, a kit error, a JS error,
// an import or syntax error. Chapters run in this process, on the one engine instance.
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/aula";
import type { Host } from "@beff/aula/run";
import type { Diagnostic, ChapterText, Narration } from "@beff/aula/text";
import type { FsCapability, RunnerLike } from "./capabilities.ts";
import { Problems, error, withSources } from "./problems.ts";
import {
  type LoadedProject,
  type Project,
  type Workspace,
  pickProject,
  projectModules,
  projectsOf,
} from "./project.ts";

/** A runner result: `ok` is false when errors stopped the chapter. */
export interface RunResult {
  ok: boolean;
  diagnostics: Diagnostic[];
}

/** Options of a render pass. */
export interface BuildOptions {
  /** Frames per second (default 15, the Lottie rate). */
  fps?: number | undefined;
  /** Run every check and draw no frames. */
  lint?: boolean | undefined;
  /** Where to write the Lottie JSON (atomically); without it the result carries `lottie`. */
  lottiePath?: string | null | undefined;
}

/** A built chapter. */
export interface BuildResult extends RunResult {
  frames: number;
  chapterSeconds: number;
  lottie?: string | undefined;
  lottiePath?: string | undefined;
}

/** The glue between a chapter and the engine: its frames are never a chapter place. */
const GLUE = [
  `${path.dirname(new URL(import.meta.resolve("@beff/aula")).pathname)}/`,
  new URL(import.meta.url).pathname,
];

/** Counts the Lottie files written, for unique temporary names. */
let writes = 0;

/** How the runner names stack frames: absolute paths of the workspace's own files, from its
 * root. Installed packages are not the workspace's. */
export function host(root: string): Host {
  return {
    name: (file) =>
      file.startsWith("/") && !file.includes("/node_modules/") && !GLUE.some((g) => file.startsWith(g))
        ? path.relative(root, file)
        : undefined,
  };
}

function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

/** Imports the project modules `modules` (absolute paths), and with them every chapter module.
 * The default export of each is its project. A wrong export throws Problems; an import error
 * goes up as it is, and the CLI reports it at its line. */
export async function loadProjects(workspace: Workspace, modules: readonly string[]): Promise<LoadedProject[]> {
  const definitions: Engine.ProjectDefinition[] = [];
  for (const file of modules) {
    const module: unknown = await import(pathToFileURL(file).href);
    const exported: unknown = propertyOf(module, "default");
    if (!Engine.isProjectDefinition(exported)) {
      const rel = path.relative(workspace.root, file);
      throw new Problems([
        error(`the default export of ${rel} is not made by defineProject`, {
          location: { file: rel, line: 1, col: 0 },
          hint: "write `export default defineProject({ title, theme, chapters: [ … ] })`",
        }),
      ]);
    }
    definitions.push(exported);
  }
  return projectsOf(workspace, definitions);
}

/** Reads chapter `index` (from 1): what its chapter writes. */
export async function chapterText(
  capabilities: Capabilities<FsCapability>,
  workspace: Workspace,
  project: LoadedProject,
  index: number,
): Promise<RunResult & { text?: ChapterText | undefined }> {
  const { root } = workspace;
  const run = Engine.readChapter(project, index, { host: host(root) });
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  return run.value === undefined ? { ok: false, diagnostics } : { ok: run.ok, diagnostics, text: run.value };
}

/** Draws chapter `index` (0 is the title card) against the narration:
 * its Lottie, its length in frames and the lint findings. Only that chapter must be narrated. */
export async function buildChapter(
  capabilities: Capabilities<FsCapability>,
  workspace: Workspace,
  project: LoadedProject,
  index: number,
  narration: Narration,
  options: BuildOptions = {},
): Promise<BuildResult> {
  const { root } = workspace;
  const run = Engine.renderChapter(project, index, {
    host: host(root),
    narration,
    fps: options.fps ?? undefined,
    lint: options.lint ?? undefined,
  });
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  if (run.value === undefined) return { ok: false, diagnostics, frames: 0, chapterSeconds: 0 };
  const result: BuildResult = {
    ok: run.ok,
    diagnostics,
    frames: run.value.frames,
    chapterSeconds: run.value.chapterSeconds,
  };
  const lottiePath = options.lottiePath ?? undefined;
  if (lottiePath === undefined) return { ...result, lottie: run.value.lottie };
  writes += 1;
  const temporary = `${lottiePath}.${String(writes)}.tmp`;
  await capabilities.fs.writeFile(temporary, run.value.lottie, "utf8");
  await capabilities.fs.rename(temporary, lottiePath);
  return { ...result, lottiePath };
}

/** The runner of a workspace in this process: it imports the project modules once, on first use.
 * The commands use it. */
export function inProcess(capabilities: Capabilities<FsCapability>, workspace: Workspace): RunnerLike {
  let loaded: Promise<LoadedProject[]> | null = null;
  const load = async (): Promise<LoadedProject[]> =>
    loadProjects(workspace, await projectModules(capabilities, workspace));
  const projects = (): Promise<LoadedProject[]> => (loaded ??= load());
  const find = async (project: Project): Promise<LoadedProject> => pickProject(await projects(), project.slug);
  return {
    projects,
    chapterText: async (project, index) => chapterText(capabilities, workspace, await find(project), index),
    buildChapter: async (project, index, narration, options) =>
      buildChapter(capabilities, workspace, await find(project), index, narration, options),
  };
}
