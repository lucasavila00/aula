// The text of a project's chapters (read in the runner) and what is made from
// it: the review views and the estimated narration.

import type { Capabilities } from "@beff/diy";

import type { Either } from "@beff/aula/errors";
import type { ChapterText } from "@beff/aula/text";
import type { EngineCapability, FsCapability, RunnerCapability } from "./capabilities.ts";
import type { Narration } from "./narration.ts";
import { parseNarration } from "./narration.ts";
import type { Diagnostic } from "./problems.ts";
import { Problems, withSources, wrongArgument } from "./problems.ts";
import type { Workspace, Project } from "./project.ts";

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

/** The local cue (1 is the first paragraph) of the paragraph of chapter `name` that holds its line
 * `line`. Throws when the line is in no paragraph, with the lines where the paragraphs start. */
export function paragraphCue(
  capabilities: Capabilities<EngineCapability>,
  text: ChapterText,
  name: string,
  line: number,
): number {
  const p = capabilities.engine.paragraphAt(text, line);
  if (p !== undefined) return p + 1;
  const starts = text.paragraphs.flatMap((q) => (q.place ? [String(q.place.line)] : []));
  const list = starts.length > 1 ? `${starts.slice(0, -1).join(", ")} and ${starts.at(-1) ?? ""}` : starts.join("");
  throw wrongArgument(`line ${String(line)} of ${name} is in no paragraph; the paragraphs start at lines ${list}`);
}

/** A chapter's text, or the problems of the chapter that did not load. */
export type Read = Either<Diagnostic[], ChapterText>;

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export async function texts(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<ChapterText[]> {
  const { chapters } = await readChapters(capabilities, workspace, project);
  const problems = chapters.flatMap((c) => (c._tag === "Left" ? c.left : []));
  if (problems.length) throw new Problems(problems);
  return chapters.flatMap((c) => (c._tag === "Right" ? [c.right] : []));
}

/** What reading each chapter gives (chapter 1 first), and the warnings of the chapters that
 * read (text rules and kit findings). `check` reports the problems of the others. */
export async function readChapters(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<{ chapters: Read[]; warnings: Diagnostic[] }> {
  const results = await Promise.all(project.modules.map((_, i) => capabilities.runner.chapterText(project, i + 1)));
  const warnings: Diagnostic[] = [];
  const chapters: Read[] = [];
  for (const r of results) {
    if (r.ok && r.text) {
      chapters.push({ _tag: "Right", right: r.text });
      warnings.push(...r.diagnostics);
    } else chapters.push({ _tag: "Left", left: await withSources(capabilities, workspace.root, r.diagnostics) });
  }
  return { chapters, warnings };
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
