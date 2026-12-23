// What the voices of `aula` read for the chapters of a video: the narration script, as every
// narrator gets it, with the phonemes that the engine speaks. No move runs.

import { checkLexicon, checkTitle, readChapter, type ResolvedVideo, titlePlace } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  chapterNames,
  getEngineMemoized,
  type Host,
  isError,
  narrationScript,
  planned,
  Problems,
  type RunStorageCapability,
  type SayReading,
} from "aula-engine";

import { EMPTY } from "./check.ts";

/** The reading of each `say` of the targets `given` (`<chapter>` or `<chapter>:<line>`) of
 * `project`, in order. Throws Problems for a wrong target, and for the errors of the text of these
 * chapters, of the title and of the lexicon. */
export async function chapterReadings(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
): Promise<SayReading[]> {
  const { engine } = await getEngineMemoized(capabilities);
  const { targets } = planned(capabilities, () => engine.runTargets(chapterNames(project), [...given]));
  const chapters = [...new Set(targets.map((target) => target.chapter))].filter((index) => index > 0);
  const reads = new Map(chapters.map((index) => [index, readChapter(project, index, { host })]));
  const errors = [
    ...checkLexicon(project, { host }),
    ...checkTitle(project, { host }),
    ...[...reads.values()].flatMap((read) => [
      ...read.diagnostics,
      ...(read.value == null ? [] : engine.check(project.language, read.value)),
    ]),
  ].filter(isError);
  if (errors.length > 0) throw new Problems(errors);
  const script = narrationScript(
    capabilities,
    project,
    project.chapters.map((_, i) => reads.get(i + 1)?.value ?? EMPTY),
  );
  const title = titlePlace(project, { host });
  return targets.flatMap(({ chapter, name, line }) => {
    const text = reads.get(chapter)?.value;
    const cue =
      line == null || text == null ? undefined : planned(capabilities, () => engine.paragraphCue(text, name, line));
    return engine.chapterReadings(project.language, title, script[chapter] ?? [], text ?? undefined, cue);
  });
}
