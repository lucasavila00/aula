/** The checks of the aula method: each paragraph names its sources (each path a file) and the
 * one mechanism that the viewer must understand, and the texts on screen name things. RULES.md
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
  type Shown,
} from "@beff/aula";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it. A source with no space and no `://`, and with a `/` or a
   * `.`, is a path from the working directory, and it must be a file. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
}

/** The most words of one text on screen. */
const MAX_TEXT_WORDS = 3;
/** Consecutive narration words that make a text on screen an echo. */
const ECHO_WORDS = 3;
const quote = (s: string): string => JSON.stringify(s);

/** The lowercase words of `text`: runs of `[a-z0-9$%]`. */
function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9$%]+/g) ?? [];
}

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So URLs and free text are not paths. */
function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}

/** True if `text` repeats three or more consecutive words of the narration. */
function echoes(text: string, narration: string): boolean {
  const tokens = words(text);
  const spoken = ` ${words(narration).join(" ")} `;
  for (let i = 0; i + ECHO_WORDS <= tokens.length; i++) {
    if (spoken.includes(` ${tokens.slice(i, i + ECHO_WORDS).join(" ")} `)) return true;
  }
  return false;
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
  for (const source of notes.sources) {
    if (isPath(source) && !chapter.exists(source))
      add(`${quote(source)}: this path is not a file: correct the path or add the file`);
  }
  const spoken = chapter.paragraphs.flatMap((q) => q.says.map((say) => say.text)).join(" ");
  const texts = new Map<string, Shown>();
  for (const instant of p.screen.instants) {
    for (const shown of instant.texts) texts.set(JSON.stringify([shown.place, shown.text]), shown);
  }
  for (const shown of texts.values()) {
    if (shown.text.split(/\s+/).filter(Boolean).length > MAX_TEXT_WORDS)
      add(`text on screen over ${String(MAX_TEXT_WORDS)} words: ${quote(shown.text)}; make it shorter`, shown.place);
    if (echoes(shown.text, spoken))
      add(`text on screen repeats the narration: ${quote(shown.text)}; use other words`, shown.place);
  }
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
