// The chapters of a project: their header and their text (readChapter of @beff/aula).

import { type LazyVideo, readChapter, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type ChapterText,
  getEngineMemoized,
  type Host,
  planned,
  Problems,
  type RunStorageCapability,
} from "aula-engine";

/** What the engine needs: aula's files and the values of the run. */
type EngineCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** The storyboard header: `# <title>`, then the project's storyboard. */
export function header(project: ResolvedVideo): string {
  const body = (project.storyboard ?? "").trim();
  return body === "" ? `# ${project.title}\n` : `# ${project.title}\n\n${body}\n`;
}

/** The chapters (from 1) that the targets `given` of a command need, before its chapter modules
 * load (`run-targets` of the engine), or null for every chapter. A chapter is named by its number
 * here: the names of the chapters are in their modules. */
export async function targetChapters(
  capabilities: EngineCapabilities,
  video: LazyVideo,
  given: readonly string[],
  preview: boolean,
): Promise<number[] | null | undefined> {
  const engine = await getEngineMemoized(capabilities);
  const names = Array.from({ length: video.chapters.length + 1 }, (_, i) => String(i));
  const wanted = planned(engine, () => engine.engine.runTargets(names, [...given], preview)).chapters;
  return wanted == null ? null : [...wanted];
}

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export function texts(project: ResolvedVideo, host: Host): ChapterText[] {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const problems = reads.flatMap((r) => (r.ok && r.value ? [] : r.diagnostics));
  if (problems.length) throw new Problems(problems);
  return reads.flatMap((r) => (r.value ? [r.value] : []));
}
