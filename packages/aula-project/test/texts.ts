// The texts of the chapters of a video (readChapter of @beff/aula).

import type { ResolvedVideo } from "@beff/aula";
import { readChapter } from "@beff/aula/commands";
import { type ChapterText, type Host, Problems } from "aula-engine";

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export function texts(project: ResolvedVideo, host: Host): ChapterText[] {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const problems = reads.flatMap((r) => (r.ok && r.value ? [] : r.diagnostics));
  if (problems.length) throw new Problems(problems);
  return reads.flatMap((r) => (r.value ? [r.value] : []));
}
