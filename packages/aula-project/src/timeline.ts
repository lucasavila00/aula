// `timeline` of a project: the storyboard header, then each say and move of the chapters with its
// line, its second and its note, on the narrator's clock with the waits of the narration (each
// chapter is drawn with no frames).

import { readChapter, renderChapter, type ProjectDefinition } from "@beff/aula";
import { chapterNames, type Host } from "@beff/aula/run";
import { narrationScript, timeline as timelineOf, type ChapterText } from "@beff/aula/text";
import { chapterIndex, chapterText, header } from "./chapters.ts";
import { type Clock, clock, narrationAt } from "./check.ts";
import { Problems, wrongArgument } from "./diagnostics.ts";

/** Placeholder text for a chapter outside `only` that did not load, so each chapter keeps its index. */
const EMPTY: ChapterText = { heading: "", headingSpoken: "", metaphor: "", paragraphs: [] };

/** The text of `timeline` for the chapters named `only` (all when none is given). Throws
 * Problems for a wrong name, for the title card and for a requested chapter that does not load or draw. */
export async function timelineView(
  project: ProjectDefinition,
  host: Host,
  narrator: Clock,
  only: readonly string[],
): Promise<string> {
  const names = chapterNames(project);
  const indexes =
    only.length === 0 ? project.chapters.map((_, i) => i + 1) : only.map((name) => chapterIndex(names, name));
  if (indexes.includes(0)) throw wrongArgument("the title card has no timeline: give a chapter name");
  const loaded = new Map<number, ChapterText>();
  for (const index of indexes) loaded.set(index, chapterText(project, host, index));
  const all = project.chapters.map((_, i) => {
    const index = i + 1;
    return loaded.get(index) ?? readChapter(project, index, { host }).value ?? EMPTY;
  });
  const n = await clock(narrator, narrationScript(project, all), indexes, names);
  let out = header(project);
  for (const index of indexes) {
    const text = loaded.get(index) ?? chapterText(project, host, index);
    const run = renderChapter(project, index, { host, narration: narrationAt(n, index), lint: true });
    if (!run.ok || run.value === undefined) throw new Problems(run.diagnostics);
    out += `\n## ${names[index] ?? ""}\nMetaphor: ${text.metaphor}\n`;
    for (const line of timelineOf(run.value.narration, text)) out += `${line}\n`;
  }
  return out;
}
