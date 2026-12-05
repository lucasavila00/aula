// Public chapter runners: each call loads the engine, G2P data and TeX on first use.
// There is no setup file and no load step for a consumer to call.
import type { ChapterRun, ProjectDefinition, SceneRun } from "@beff/aula-core";
import type { ChapterText, Diagnostic } from "@beff/aula-core/text";
import {
  checkChapter as checkChapterSync,
  checkLexicon as checkLexiconSync,
  checkTitle as checkTitleSync,
  initG2p,
  loadTex,
  readChapter as readChapterSync,
  renderChapter as renderChapterSync,
  renderScene as renderSceneSync,
  type ChapterResult,
  type ReadOptions,
  type RenderOptions,
  type StackFrame,
} from "@beff/aula-core/run";

export type { ChapterResult, ReadOptions, RenderOptions, StackFrame };
export type { Host } from "@beff/aula-core/run";

/** Loads the engine, G2P and TeX once: every call shares the same promise. */
function ready(): Promise<void> {
  return Promise.all([initG2p(), loadTex()]).then(() => undefined);
}

/** Reads chapter `index` (from 1) of `project`: its text and its text problems, with no move run. */
export async function readChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "call">,
  index: number,
  options: ReadOptions = {},
): Promise<ChapterResult<ChapterText>> {
  await ready();
  return readChapterSync(project, index, options);
}

/** Checks chapter `index` (0 is the title card) of `project`, as `aula check` does. */
export async function checkChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "theme" | "card" | "call">,
  index: number,
  options: ReadOptions = {},
): Promise<ChapterResult<{ diagnostics: Diagnostic[] }>> {
  await ready();
  return checkChapterSync(project, index, options);
}

/** The problems of the project lexicon (`defineProject({ lexicon })`). */
export async function checkLexicon(
  project: Pick<ProjectDefinition, "lexicon" | "call">,
  options: ReadOptions = {},
): Promise<Diagnostic[]> {
  await ready();
  return checkLexiconSync(project, options);
}

/** The problems of the `pronounce` words of the project title. */
export async function checkTitle(
  project: Pick<ProjectDefinition, "titleParts" | "titleCall" | "call">,
  options: ReadOptions = {},
): Promise<Diagnostic[]> {
  await ready();
  return checkTitleSync(project, options);
}

/** Draws chapter `index` (0 is the title card) of `project` on its narration. */
export async function renderChapter(
  project: Pick<ProjectDefinition, "title" | "chapters" | "lexicon" | "theme" | "card" | "call">,
  index: number,
  options: RenderOptions,
): Promise<ChapterResult<ChapterRun>> {
  await ready();
  return renderChapterSync(project, index, options);
}

/** Runs a Manim construct, with no narration. */
export async function renderScene(...args: Parameters<typeof renderSceneSync>): Promise<SceneRun> {
  await ready();
  return renderSceneSync(...args);
}
