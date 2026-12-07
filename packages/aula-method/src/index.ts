/** The checks of the aula method: each paragraph names its sources (each path a file) and the
 * one mechanism that the viewer must understand, and the texts on screen name things. RULES.md
 * tags these rules [check]. The core never imports this package: `paragraph` returns a core paragraph row whose
 * check returns each broken rule as a finding with a message that says the fix, which
 * `aula check` prints. */
import {
  paragraph as row,
  type Check,
  type CheckedChapter,
  type CheckedParagraph,
  type Finding,
  type Row,
} from "@beff/aula";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it. A source with no space and no `://`, and with a `/` or a
   * `.`, is a path from the working directory, and it must be a file. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
}

const quote = (s: string): string => JSON.stringify(s);

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So URLs and free text are not paths. */
function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}

/** The text of a row tag: one plain string, with no `${…}` and no line break. */
function tagText(name: string, strings: TemplateStringsArray): string {
  if (strings.length !== 1 || strings.raw.length !== 1) {
    throw new Error(`${name}: a \${…} is not allowed in this tag`);
  }
  const text = strings[0] ?? "";
  if (text.includes("\n")) throw new Error(`${name}: the text must be one line`);
  return text;
}

/** The broken rules of paragraph `p` of the complete chapter text `chapter`. */
function findings(p: CheckedParagraph, chapter: CheckedChapter, notes: ParagraphNotes): Finding[] {
  const out: Finding[] = [];
  const add = (code: string, message: string, at = p.place): void => {
    out.push({ code, message, ...(at === undefined ? {} : { at }) });
  };
  if (notes.mechanism.trim() === "")
    add(
      "method-no-mechanism",
      "the paragraph has no mechanism: name the one mechanism that the viewer must understand",
    );
  for (const source of notes.sources) {
    if (isPath(source) && !chapter.exists(source))
      add("method-missing-source", `${quote(source)}: this path is not a file: correct the path or add the file`);
  }
  return out;
}

/** The seconds that each move of a paragraph of the method starts before the first word of
 * its `say`: the picture leads the sound by about 6 frames, as a film editor cuts it (a
 * J-cut). The change then feels like the cause of the word, not a reply to it. */
const LEAD = 0.1;

/** ``paragraph`mechanism`({ sources })``: a paragraph with its notes, a core paragraph
 * row. The text of the tag is the mechanism: one line, with no `${…}`. `aula timeline` prints the
 * notes. Each finding is a warning at the paragraph's line. The default check is the method's
 * rules. A kit gives its own check to add findings:
 * ``paragraph`…`(notes, (p, chapter) => mine(p))``. Each move of the paragraph starts
 * 0.1 seconds before the first word of its `say`. */
export function paragraph(
  strings: TemplateStringsArray,
): (notes: Omit<ParagraphNotes, "mechanism">, check?: Check) => Row {
  const mechanism = tagText("paragraph", strings);
  return ({ sources }, check) =>
    row(
      { mechanism, sources },
      (p, chapter) => [...findings(p, chapter, { mechanism, sources }), ...(check?.(p, chapter) ?? [])],
      { lead: LEAD },
    );
}
