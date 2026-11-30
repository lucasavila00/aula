/** The checks of the aula method: each paragraph names its sources, the one mechanism that the
 * viewer must understand and the labels that may be on screen. RULES.md tags these rules
 * [check]. The core never imports this package: `paragraph` returns a core paragraph row whose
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

import { record } from "./sources.ts";

export { missingSources, type SourcesWorkspace } from "./sources.ts";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** The sources that support it, in the form that the project gives them (for example, paths
   * from the workspace root), or `["recap"]` for a paragraph that only repeats earlier ones. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
  /** The words that may be on screen during the paragraph. */
  labels: readonly string[];
}

/** The most words of one label. */
const MAX_LABEL_WORDS = 3;
/** Consecutive narration words that make a label an echo. */
const ECHO_WORDS = 3;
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
/** Label words that say whose view a dashed shape is. */
const ATTRIBUTION_WORDS = [
  "view",
  "claim",
  "forecast",
  "estimate",
  "proposed",
  "external",
  "schematic",
  "not measured",
  "expected",
  "alleged",
];

/** The lowercase words of `text`: runs of `[a-z0-9$%]`. */
function words(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9$%]+/g) ?? [];
}

/** True if the label repeats three or more consecutive words of the narration. */
function echoes(label: string, narration: string): boolean {
  const tokens = words(label);
  const spoken = ` ${words(narration).join(" ")} `;
  for (let i = 0; i + ECHO_WORDS <= tokens.length; i++) {
    if (spoken.includes(` ${tokens.slice(i, i + ECHO_WORDS).join(" ")} `)) return true;
  }
  return false;
}

/** True if the label says whose view a dashed shape is ("Smith's view", "IMF forecast"). */
function isAttribution(label: string): boolean {
  const lower = label.toLowerCase();
  return (
    ATTRIBUTION_WORDS.some((w) => lower.includes(w)) ||
    /(^|[^\p{L}\p{N}_])\p{Lu}[\p{L}\p{N}_.&-]*['’]s(?![\p{L}\p{N}_])/u.test(label)
  );
}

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
  const spoken = chapter.paragraphs.flatMap((q) => q.says.map((say) => say.text)).join(" ");
  for (const label of notes.labels) {
    if (label.split(/\s+/).filter(Boolean).length > MAX_LABEL_WORDS)
      add(`label over ${String(MAX_LABEL_WORDS)} words: ${quote(label)}; make it shorter`);
    if (echoes(label, spoken)) add(`label repeats the narration: ${quote(label)}; use other words`);
  }
  for (const move of p.moves) {
    const note = move.note.toLowerCase();
    for (const word of SLIDE_WORDS) {
      if (note.includes(word)) add(`slide pattern (${quote(word)}): show it, don't write it`, move.place);
    }
  }
  if (p.moves.some((move) => move.note.toLowerCase().includes("dashed")) && !notes.labels.some(isAttribution))
    add('dashed shape without an attribution label: add a label that says whose view it is, such as "Smith\'s view"');
  const last = chapter.number === chapter.count && p.index === chapter.paragraphs.length - 1;
  if (last && !(notes.sources.length === 1 && notes.sources[0] === "recap"))
    add('the video must end with a recap paragraph (sources: ["recap"])');
  return out;
}

/** A paragraph with its notes: a core paragraph row. Each finding is a warning at the
 * paragraph's line. `missingSources` reads its `sources`. The default check is `findings`. A kit gives its own check to add or remove
 * findings: `paragraph(notes, (p, chapter) => [...findings(p, chapter, notes), ...mine(p)])`. */
export function paragraph(notes: ParagraphNotes, check: Check = (p, chapter) => findings(p, chapter, notes)): Row {
  return row((p, chapter) => {
    record(p, notes);
    return check(p, chapter);
  });
}
