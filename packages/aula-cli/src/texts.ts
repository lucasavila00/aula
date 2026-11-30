// The text of a project's chapters (read in the runner) and what is made from
// it: the narration script, the review views, the narration or its estimate.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ChapterText, ScriptCue } from "@beff/aula/text";
import { hashOf } from "./cache.ts";
import type { EngineCapability, FsCapability, RunnerCapability } from "./capabilities.ts";
import type { Narration } from "./narration.ts";
import { parseNarration, readNarration } from "./narration.ts";
import type { Diagnostic } from "./problems.ts";
import { Problems, withSources } from "./problems.ts";
import type { Workspace, Project } from "./project.ts";
import { exists } from "./project.ts";

/** The text of chapter `index` (from 1). Throws Problems. */
export async function chapterText(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  index: number,
): Promise<ChapterText> {
  const result = await capabilities.runner.chapterText(project, index);
  if (!result.ok || !result.text)
    throw new Problems(await withSources(capabilities, workspace.root, result.diagnostics));
  return result.text;
}

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export async function texts(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<ChapterText[]> {
  const read = await textsAndWarnings(capabilities, workspace, project);
  if (read.problems.length) throw new Problems(read.problems);
  return read.texts;
}

/** The text of every chapter, the warnings of reading them (text rules and kit findings), and
 * the problems of the chapters that did not read (`check` reports them). */
export async function textsAndWarnings(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<{ texts: ChapterText[]; warnings: Diagnostic[]; problems: Diagnostic[] }> {
  const results = await Promise.all(project.modules.map((_, i) => capabilities.runner.chapterText(project, i + 1)));
  const problems: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];
  const out: ChapterText[] = [];
  for (const r of results) {
    if (r.ok && r.text) {
      out.push(r.text);
      warnings.push(...r.diagnostics);
    } else problems.push(...r.diagnostics);
  }
  return { texts: out, warnings, problems: await withSources(capabilities, workspace.root, problems) };
}

/** The narration folder of the current text in the project's cache folder:
 * `narration/<hash of the spoken text>/` (the title, then each chapter's heading and paragraphs). */
export function narrationFolder(project: Project, chapters: readonly ChapterText[]): string {
  const spoken = [
    project.title,
    ...chapters.map((t) => [t.heading, ...t.paragraphs.map((p) => p.says.map((s) => s.text).join(" "))]),
  ];
  return path.join(project.cache, "narration", hashOf(JSON.stringify(spoken)));
}

/** Writes the narration script (`script.json`: the title, then each chapter's heading and
 * paragraphs) into the narration folder of `chapters`; returns its path and its cues. */
export async function writeScript(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  project: Project,
  chapters: readonly ChapterText[],
): Promise<{ file: string; cues: ScriptCue[] }> {
  const folder = narrationFolder(project, chapters);
  await capabilities.fs.mkdir(folder, { recursive: true });
  const file = path.join(folder, "script.json");
  const cues = capabilities.engine.narrationScript(project.title, chapters);
  await capabilities.fs.writeFile(file, JSON.stringify({ cues }));
  return { file, cues };
}

/** The narration of the current text (`chapters`) from the cache, or null when there is none. */
export async function cachedNarration(
  capabilities: Capabilities<FsCapability>,
  project: Project,
  chapters: readonly ChapterText[],
): Promise<Narration | null> {
  const file = path.join(narrationFolder(project, chapters), "narration.meta.json");
  return exists(capabilities, file) ? readNarration(capabilities, file) : null;
}

/** The script for review, with the chapter line of each heading and paragraph. */
export async function scriptView(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<string> {
  return capabilities.engine.scriptMarkdown(project.title, await texts(capabilities, workspace, project));
}

/** The narration timings estimated from the chapters' text, as the narration would read it. */
export function estimate(
  capabilities: Capabilities<EngineCapability>,
  project: Project,
  chapters: readonly ChapterText[],
): Narration {
  return parseNarration(capabilities.engine.estimateNarration(project.title, chapters));
}

/** The narration of the current text (`chapters`) from the cache, or an estimate from the text
 * when there is none. */
export async function narrationOrEstimate(
  capabilities: Capabilities<EngineCapability | FsCapability>,
  project: Project,
  chapters: readonly ChapterText[],
): Promise<Narration> {
  return (await cachedNarration(capabilities, project, chapters)) ?? estimate(capabilities, project, chapters);
}

/** The open moves of a chapter text: each `show` with no move function. */
export function openMoves(text: ChapterText): ChapterText["paragraphs"][number]["moves"] {
  return text.paragraphs.flatMap((p) => p.moves).filter((m) => !m.done);
}

/** The number of open moves of the chapters at `indexes` (0 is the title card, which has
 * none; chapter `i` is `chapters[i - 1]`). */
export function openCount(chapters: readonly ChapterText[], indexes: readonly number[]): number {
  return chapters.filter((_, i) => indexes.includes(i + 1)).reduce((sum, t) => sum + openMoves(t).length, 0);
}

/** `file:line` of a place. */
export function placeText(place: { file: string; line: number }): string {
  return `${place.file}:${String(place.line)}`;
}
