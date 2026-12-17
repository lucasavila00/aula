// The chapters of a project: their places, their text (readChapter of @beff/aula) and the review
// views made from it. A command names a chapter by its number (0 is the title card, 1 the first
// of `chapters`), so it loads only the module of that chapter.

import { readChapter, type ResolvedVideo } from "@beff/aula";
import { type EngineClient, type Host, paragraphAt, type ChapterText, Problems, wrongArgument } from "aula-engine";

/** The chapter index of `name` in a video of `count` chapters: the number of its row in the
 * chapter list of the page (`chapterNumber` of aula-site), 0 for the title card and `k` for
 * `chapters[k - 1]`. */
export function chapterIndex(count: number, name: string): number {
  const at = /^(0|[1-9][0-9]*)$/.test(name) ? Number(name) : -1;
  if (at >= 0 && at <= count) return at;
  throw wrongArgument(
    `no chapter '${name}': give the number of the chapter, from 1 to ${String(count)} (0 is the title card)`,
    "the number of a chapter is its place in chapters, as the chapter list of the page numbers it",
  );
}

/** The chapter indexes of the targets `given` (`<chapter>` or `<chapter>:<line>`) of a video of
 * `count` chapters: null (every chapter) when none is given. */
export function chapterIndexes(count: number, given: readonly string[]): number[] | null | undefined {
  if (given.length === 0) return null;
  return [...new Set(given.map((target) => chapterIndex(count, /^(.*):([0-9]+)$/.exec(target)?.[1] ?? target)))];
}

/** The storyboard header: `# <title>`, then the project's storyboard. */
export function header(project: ResolvedVideo): string {
  const body = (project.storyboard ?? "").trim();
  return body === "" ? `# ${project.title}\n` : `# ${project.title}\n\n${body}\n`;
}

/** The local cue (1 is the first paragraph) of the paragraph of chapter `name` that holds its line
 * `line`. Throws when the line is in no paragraph, with the lines where the paragraphs start. */
export function paragraphCue(engine: EngineClient, text: ChapterText, name: string, line: number): number {
  const p = paragraphAt(engine, text, line);
  if (p != null) return p + 1;
  const starts = text.paragraphs.flatMap((q) => (q.place ? [String(q.place.line)] : []));
  const list = starts.length > 1 ? `${starts.slice(0, -1).join(", ")} and ${starts.at(-1) ?? ""}` : starts.join("");
  throw wrongArgument(`line ${String(line)} of ${name} is in no paragraph; the paragraphs start at lines ${list}`);
}

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export function texts(project: ResolvedVideo, host: Host): ChapterText[] {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const problems = reads.flatMap((r) => (r.ok && r.value ? [] : r.diagnostics));
  if (problems.length) throw new Problems(problems);
  return reads.flatMap((r) => (r.value ? [r.value] : []));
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
