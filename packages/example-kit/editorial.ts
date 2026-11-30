/** The editorial rules of the example videos: each paragraph names its sources, the one
 * mechanism the viewer must understand and the labels that may be on screen. lonim knows
 * none of this: `paragraph` returns a paragraph row whose check returns each broken rule as a
 * finding (`W-KIT-*`), which `lonim check` and `lonim lint` print. */
import { paragraph as row, type CheckedChapter, type CheckedParagraph, type Finding, type Row } from "@beff/lonim";

/** The notes of one paragraph. */
export interface ParagraphNotes {
  /** Files that support it (paths from the workspace root), or `["recap"]` for a paragraph
   * that only repeats earlier ones. */
  sources: readonly string[];
  /** What the viewer must understand, in one sentence. */
  mechanism: string;
  /** The words that may be on screen during the paragraph. */
  labels: readonly string[];
}

/** The most words of one label. */
export const MAX_LABEL_WORDS = 3;
/** Consecutive narration words that make a label an echo. */
const ECHO_WORDS = 3;
/** Storyboard words that describe a slide, not a picture. */
export const SLIDE_WORDS = [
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
export function echoes(label: string, narration: string): boolean {
  const tokens = words(label);
  const spoken = ` ${words(narration).join(" ")} `;
  for (let i = 0; i + ECHO_WORDS <= tokens.length; i++) {
    if (spoken.includes(` ${tokens.slice(i, i + ECHO_WORDS).join(" ")} `)) return true;
  }
  return false;
}

/** True if the label says whose view a dashed shape is ("Smith's view", "IMF forecast"). */
export function isAttribution(label: string): boolean {
  const lower = label.toLowerCase();
  return (
    ATTRIBUTION_WORDS.some((w) => lower.includes(w)) ||
    /(^|[^\p{L}\p{N}_])\p{Lu}[\p{L}\p{N}_.&-]*['’]s(?![\p{L}\p{N}_])/u.test(label)
  );
}

const quote = (s: string): string => JSON.stringify(s);

/** The broken rules of paragraph `p` of the complete chapter text `chapter`. */
export function findings(p: CheckedParagraph, chapter: CheckedChapter, notes: ParagraphNotes): Finding[] {
  const out: Finding[] = [];
  const add = (code: Finding["code"], message: string, at = p.place): void => {
    out.push({ code, message, ...(at === undefined ? {} : { at }) });
  };
  if (notes.mechanism.trim() === "") add("W-KIT-NO-MECHANISM", "the paragraph has no mechanism");
  if (notes.sources.length === 0)
    add("W-KIT-NO-SOURCES", 'the paragraph has no sources (give file paths, or ["recap"])');
  const spoken = chapter.paragraphs.flatMap((q) => q.says.map((say) => say.text)).join(" ");
  for (const label of notes.labels) {
    if (label.split(/\s+/).filter(Boolean).length > MAX_LABEL_WORDS)
      add("W-KIT-LONG-LABEL", `label over ${String(MAX_LABEL_WORDS)} words: ${quote(label)}`);
    if (echoes(label, spoken)) add("W-KIT-LABEL-ECHO", `label repeats the narration: ${quote(label)}`);
  }
  for (const move of p.moves) {
    const note = move.note.toLowerCase();
    for (const word of SLIDE_WORDS) {
      if (note.includes(word))
        add("W-KIT-SLIDE-PATTERN", `slide pattern (${quote(word)}): show it, don't write it`, move.place);
    }
  }
  if (p.moves.some((move) => move.note.toLowerCase().includes("dashed")) && !notes.labels.some(isAttribution))
    add(
      "W-KIT-UNATTRIBUTED-DASHES",
      'dashed shape without an attribution label, such as "Smith\'s view" (whose view?)',
    );
  const last = chapter.number === chapter.count && p.index === chapter.paragraphs.length - 1;
  if (last && !(notes.sources.length === 1 && notes.sources[0] === "recap"))
    add("W-KIT-NO-RECAP", 'the video must end with a recap paragraph (sources: ["recap"])');
  return out;
}

/** A paragraph with its notes. Each broken rule is a warning at the paragraph's line. */
export function paragraph(notes: ParagraphNotes): Row {
  return row((p, chapter) => findings(p, chapter, notes));
}
