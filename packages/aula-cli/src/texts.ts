// The text of a project's chapters (readChapter of @beff/aula) and what is made from it: the
// review views.

import type { Capabilities } from "@beff/diy";

import { readChapter, type ProjectDefinition } from "@beff/aula";
import { paragraphAt, scriptMarkdown, type ChapterText } from "@beff/aula/text";
import type { FsCapability } from "./capabilities.ts";
import { Problems, wrongArgument } from "./problems.ts";
import { host } from "./project.ts";

/** The text of chapter `index` (from 1). Throws Problems. */
export function chapterText(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: ProjectDefinition,
  index: number,
): ChapterText {
  const result = readChapter(project, index, { host: host(capabilities, root) });
  if (!result.ok || !result.value) throw new Problems(result.diagnostics);
  return result.value;
}

/** The local cue (1 is the first paragraph) of the paragraph of chapter `name` that holds its line
 * `line`. Throws when the line is in no paragraph, with the lines where the paragraphs start. */
export function paragraphCue(text: ChapterText, name: string, line: number): number {
  const p = paragraphAt(text, line);
  if (p !== undefined) return p + 1;
  const starts = text.paragraphs.flatMap((q) => (q.place ? [String(q.place.line)] : []));
  const list = starts.length > 1 ? `${starts.slice(0, -1).join(", ")} and ${starts.at(-1) ?? ""}` : starts.join("");
  throw wrongArgument(`line ${String(line)} of ${name} is in no paragraph; the paragraphs start at lines ${list}`);
}

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export function texts(
  capabilities: Capabilities<FsCapability>,
  root: string,
  project: ProjectDefinition,
): ChapterText[] {
  const h = host(capabilities, root);
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host: h }));
  const problems = reads.flatMap((r) => (r.ok && r.value ? [] : r.diagnostics));
  if (problems.length) throw new Problems(problems);
  return reads.flatMap((r) => (r.value ? [r.value] : []));
}

/** The script for review, with the chapter line of each heading and paragraph. */
export function scriptView(capabilities: Capabilities<FsCapability>, root: string, project: ProjectDefinition): string {
  return scriptMarkdown(project.title, texts(capabilities, root, project));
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
