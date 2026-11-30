/** The checks of the aula method: each paragraph names its sources, the one mechanism that the
 * viewer must understand. RULES.md tags these rules
 * [check]. The core never imports this package: `paragraph` returns a core paragraph row whose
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

export { missingSources, type SourcesWorkspace } from "./sources.ts";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it, in the form that the project gives them (for example, paths
   * from the workspace root), or `["recap"]` for a paragraph that only repeats earlier ones. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
}

/** Storyboard words that describe a slide or a symbolic prop, not a picture. */
const SLIDE_WORDS = [
  "bullet",
  "caption",
  "text appears",
  "text reads",
  "list of",
  "pill",
  "card with",
  "title card",
  "quote",
  "question mark",
  "stamp",
  "knob",
  "gauge",
  "lever",
  "glows",
  "highlight",
];
const quote = (s: string): string => JSON.stringify(s);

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
  for (const move of p.moves) {
    const note = move.note.toLowerCase();
    for (const word of SLIDE_WORDS) {
      if (note.includes(word)) add(`slide pattern (${quote(word)}): show it, don't write it`, move.place);
    }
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
