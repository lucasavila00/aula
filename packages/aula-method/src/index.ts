/** The checks of the aula method: each paragraph names its sources (each path a file) and the
 * one mechanism that the viewer must understand. RULES.md
 * tags these rules [check]. The core never imports this package: `paragraph` returns a core paragraph row whose
 * check returns each broken rule as a finding with a message that says the fix, which
 * `aula check` prints. */
import {
  paragraph as row,
  tagText,
  type Check,
  type CheckedChapter,
  type CheckedParagraph,
  type Finding,
  type Row,
} from "@beff/aula";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it, or `["recap"]` for a paragraph that only repeats earlier
   * ones. A source with no space and no `://`, and with a `/` or a `.`, is a path from the
   * working directory, and it must be a file. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
}

const quote = (s: string): string => JSON.stringify(s);

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So `recap`, URLs and free text are not paths. */
function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}

/** The broken rules of paragraph `p` of the complete chapter text `chapter`. A kit that adds
 * its own rules calls it and adds its findings (refer to `paragraph`). */
export function findings(p: CheckedParagraph, chapter: CheckedChapter, notes: ParagraphNotes): Finding[] {
  const out: Finding[] = [];
  const add = (message: string, at = p.place): void => {
    out.push({ message, ...(at === undefined ? {} : { at }) });
  };
  if (notes.mechanism.trim() === "")
    add("the paragraph has no mechanism: name the one mechanism that the viewer must understand");
  if (notes.sources.length === 0) add('the paragraph has no sources (give its sources, or ["recap"])');
  for (const source of notes.sources) {
    if (isPath(source) && !chapter.exists(source))
      add(`${quote(source)}: this path is not a file: correct the path or add the file`);
  }
  const last = chapter.number === chapter.count && p.index === chapter.paragraphs.length - 1;
  if (last && !(notes.sources.length === 1 && notes.sources[0] === "recap"))
    add('the video must end with a recap paragraph (sources: ["recap"])');
  return out;
}

/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, a core paragraph
 * row. The text of the tag is the mechanism: one line, with no `${…}`. `aula timeline` prints the
 * notes. Each finding is a warning at the paragraph's line. The default check is `findings`. A
 * kit gives its own check to add or remove findings:
 * ``paragraph`…`(notes, (p, chapter) => [...findings(p, chapter, { mechanism, ...notes }), ...mine(p)])``. */
export function paragraph(
  strings: TemplateStringsArray,
): (notes: Omit<ParagraphNotes, "mechanism">, check?: Check) => Row {
  const mechanism = tagText("paragraph", strings);
  return ({ sources }, check) =>
    row({ mechanism, sources }, check ?? ((p, chapter) => findings(p, chapter, { mechanism, sources })));
}
