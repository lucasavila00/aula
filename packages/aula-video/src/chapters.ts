// The chapters of a project: the ones a command needs and their text (readChapter of @beff/aula).

import type { Capabilities } from "@beff/diy";
import { type LazyVideo, readChapter, type ResolvedVideo } from "@beff/aula";
import { type ChapterText, getEngine, type Host, planned, Problems, type RunStorageCapability } from "aula-engine";

/** The chapters (from 1) that the targets `given` of a command need, before its chapter modules
 * load (`run-targets` of the engine), or null for every chapter. A chapter is named by its number
 * here: the names of the chapters are in their modules. */
export function targetChapters(
  capabilities: Capabilities<RunStorageCapability>,
  video: LazyVideo,
  given: readonly string[],
  preview: boolean,
): number[] | null | undefined {
  const names = Array.from({ length: video.chapters.length + 1 }, (_, i) => String(i));
  const wanted = planned(capabilities, () =>
    preview
      ? getEngine(capabilities).engine.previewTargets(names, [...given]).chapters
      : getEngine(capabilities).engine.runTargets(names, [...given]).chapters,
  );
  return wanted == null ? null : [...wanted];
}

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export function texts(project: ResolvedVideo, host: Host): ChapterText[] {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const problems = reads.flatMap((r) => (r.ok && r.value ? [] : r.diagnostics));
  if (problems.length) throw new Problems(problems);
  return reads.flatMap((r) => (r.value ? [r.value] : []));
}
