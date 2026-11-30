// The chapter runner: imports the workspace's entry module (its projects and their chapters), runs a
// chapter's text pass or its render pass on the engine (runChapter in @beff/lonim), and turns
// every failure into a diagnostic at the module line: an engine rule, a kit error, a JS error,
// an import or syntax error. Chapters run in this process, on the one engine instance.
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { printErrors } from "@beff/client";
import type { Capabilities } from "@beff/diy";

import * as Engine from "@beff/lonim";
import * as Run from "@beff/lonim/run";
import type { Host } from "@beff/lonim/run";
import type { Diagnostic, ChapterText, Theme } from "@beff/lonim/text";
import type { FsCapability, RunnerLike } from "./capabilities.ts";
import { Problems, error, withSources } from "./problems.ts";
import { Parsers } from "./parsers.ts";
import { type LoadedProject, type Project, type Workspace, pickProject, projectsOf } from "./project.ts";

/** What the runner needs of the workspace: its root (diagnostics name files from it), its entry
 * module and output folder, and the theme of its chrome (the module named by the "theme" key of
 * its "lonim" config). */
export interface RunnerWorkspace {
  root: string;
  entry: string;
  output: string;
  theme: Theme;
}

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
  /** `"a-b"`: draw only local cues a to b. */
  cues?: string | null | undefined;
  /** The chapter's text pass; run here when not given. */
  text?: ChapterText | null | undefined;
  /** Where to write the Lottie JSON (atomically); without it the result carries `lottie`. */
  lottiePath?: string | null | undefined;
}

/** A built chapter. */
export interface BuildResult extends RunResult {
  frames: number;
  windowStart?: number | undefined;
  chapterSeconds: number;
  lottie?: string | undefined;
  lottiePath?: string | undefined;
}

/** Frames per second of the Lottie files. */
export const FPS = 15;

/** The glue between a chapter and the engine: its frames are never a chapter place. */
const GLUE = [
  `${path.dirname(new URL(import.meta.resolve("@beff/lonim")).pathname)}/`,
  new URL(import.meta.url).pathname,
];

/** Counts the Lottie files written, for unique temporary names. */
let writes = 0;

/** How the runner names stack frames: absolute paths of the workspace, from its root. */
function host(root: string): Host {
  return {
    name: (file) =>
      file.startsWith("/") && !GLUE.some((g) => file.startsWith(g)) ? path.relative(root, file) : undefined,
  };
}

function propertyOf(e: unknown, key: string): unknown {
  return typeof e === "object" && e !== null ? Reflect.get(e, key) : undefined;
}

/** The diagnostic of a thrown value: the first frame in the chapter file is the location, the
 * kit frames before it are the stack. */
export function diagnosticOf(thrown: unknown, root: string, chapter: string): Diagnostic {
  return Run.diagnosticOf(thrown, chapter, host(root));
}

/** Imports the entry module, and with it every project and chapter module. An import error or a
 * wrong export throws Problems at its `file:line:col`. */
export async function loadProjects(
  capabilities: Capabilities<FsCapability>,
  workspace: RunnerWorkspace,
): Promise<LoadedProject[]> {
  const { root, entry } = workspace;
  const rel = path.relative(root, entry);
  let module: unknown;
  try {
    module = await import(pathToFileURL(entry).href);
  } catch (e) {
    throw new Problems(await withSources(capabilities, root, [diagnosticOf(e, root, entry)]));
  }
  const list: unknown = propertyOf(module, "default");
  const at = { file: rel, line: 1, col: 0 };
  if (!Array.isArray(list)) {
    throw new Problems([
      error("E-PROJECT-ENTRY", `${rel} has no default export that lists the projects`, {
        location: at,
        hint: "write `export default [bank, twoColumns];` with the default exports of the project modules",
      }),
    ]);
  }
  const definitions: Engine.ProjectDefinition[] = [];
  for (const [i, d] of list.entries()) {
    if (!Engine.isProjectDefinition(d)) {
      throw new Problems([
        error("E-PROJECT-ENTRY", `item ${String(i)} of the default export of ${rel} is not made by defineProject`, {
          location: at,
          hint: "list the default exports of the project modules: export default defineProject({ … })",
        }),
      ]);
    }
    definitions.push(d);
  }
  return projectsOf(workspace, definitions);
}

/** The text pass of chapter `index` (from 1): what its chapter writes. */
export async function chapterText(
  capabilities: Capabilities<FsCapability>,
  workspace: RunnerWorkspace,
  project: LoadedProject,
  index: number,
): Promise<RunResult & { text?: ChapterText | undefined }> {
  const { root, theme } = workspace;
  const run = Run.textPass(project, index, theme, host(root));
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  return run.value === undefined ? { ok: false, diagnostics } : { ok: run.ok, diagnostics, text: run.value };
}

/** The render pass of chapter `index` (0 is the title card) against the narration meta JSON:
 * its Lottie, its length in frames and the lint findings. Only that chapter must be narrated. */
export async function buildChapter(
  capabilities: Capabilities<FsCapability>,
  workspace: RunnerWorkspace,
  project: LoadedProject,
  index: number,
  metaJson: string,
  options: BuildOptions = {},
): Promise<BuildResult> {
  const { root, theme } = workspace;
  const run = Run.renderPass(project, index, metaJson, theme, host(root), {
    fps: options.fps ?? undefined,
    lint: options.lint ?? undefined,
    cues: options.cues ?? undefined,
    text: options.text ?? undefined,
  });
  const diagnostics = await withSources(capabilities, root, run.diagnostics);
  if (run.value === undefined) return { ok: false, diagnostics, frames: 0, chapterSeconds: 0 };
  const result: BuildResult = {
    ok: run.ok,
    diagnostics,
    frames: run.value.frames,
    windowStart: run.value.windowStart,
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

/** The runner of a workspace in this process: it imports the entry module once, on first use.
 * The commands use it. */
export function inProcess(capabilities: Capabilities<FsCapability>, workspace: RunnerWorkspace): RunnerLike {
  let loaded: Promise<LoadedProject[]> | null = null;
  /** Each project this runner gave, with its chapters: also those of another workspace. */
  const chapters = new WeakMap<Project, LoadedProject>();
  const remember = (list: LoadedProject[]): LoadedProject[] => {
    for (const project of list) chapters.set(project, project);
    return list;
  };
  const projects = (): Promise<LoadedProject[]> => (loaded ??= loadProjects(capabilities, workspace).then(remember));
  const find = async (project: Project): Promise<LoadedProject> =>
    chapters.get(project) ?? pickProject(await projects(), project.slug);
  return {
    projects,
    projectsAt: async (other) => remember(await loadProjects(capabilities, { ...other, theme: workspace.theme })),
    chapterText: async (project, index) => chapterText(capabilities, workspace, await find(project), index),
    buildChapter: async (project, index, metaJson, options) =>
      buildChapter(capabilities, workspace, await find(project), index, metaJson, options),
  };
}

/** What the runner needs of `workspace`: the `theme` export of its theme module. */
export async function runnerWorkspace(workspace: Workspace): Promise<RunnerWorkspace> {
  let themeFile: string;
  try {
    themeFile = createRequire(path.join(workspace.root, "package.json")).resolve(workspace.theme);
  } catch (e) {
    throw new Error(
      `the theme module "${workspace.theme}" (package.json "lonim".theme) cannot be found from ${workspace.root}: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e },
    );
  }
  const parsed = Parsers.ThemeModule.safeParse(await import(pathToFileURL(themeFile).href));
  if (!parsed.success) {
    throw new Error(
      `the theme module "${workspace.theme}" must export \`theme\`, a Theme: ${printErrors(parsed.errors)}`,
    );
  }
  return { ...workspace, theme: parsed.data.theme };
}
