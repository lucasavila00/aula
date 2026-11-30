/** The editorial rules of the example videos: each paragraph names its sources, the one
 * mechanism the viewer must understand and the labels that may be on screen. lonim knows
 * none of this: `paragraph` records the notes, and reports each broken rule with `c.warn`
 * (`W-KIT-*`), which `lonim check` and `lonim lint` print. */
import type { Chapter } from "@beff/lonim";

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

/** The text that a chapter writes. */
type Text = ReturnType<Chapter["text"]>;

/** One broken rule: its code, its message and where. */
export interface Finding {
  code: string;
  message: string;
  at: Text["paragraphs"][number]["place"];
}

/** The broken rules of paragraph `index` of the finished chapter `text`. */
export function findings(
  text: Text,
  index: number,
  notes: ParagraphNotes,
  chapter: { number: number; count: number },
): Finding[] {
  const p = text.paragraphs[index];
  if (p === undefined) return [];
  const out: Finding[] = [];
  const add = (code: string, message: string, at = p.place): void => {
    out.push({ code, message, at });
  };
  if (notes.mechanism.trim() === "") add("W-KIT-NO-MECHANISM", "the paragraph has no mechanism");
  if (notes.sources.length === 0)
    add("W-KIT-NO-SOURCES", 'the paragraph has no sources (give file paths, or ["recap"])');
  const spoken = text.paragraphs.flatMap((q) => q.says.map((say) => say.text)).join(" ");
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
  const last = chapter.number === chapter.count && index === text.paragraphs.length - 1;
  if (last && !(notes.sources.length === 1 && notes.sources[0] === "recap"))
    add("W-KIT-NO-RECAP", 'the video must end with a recap paragraph (sources: ["recap"])');
  return out;
}

/** The notes of the paragraphs that a chapter started with `paragraph`, by paragraph index. */
const chapters = new WeakMap<Chapter, Map<number, ParagraphNotes>>();

/** Starts a paragraph (`c.paragraph()`) with its notes. When the chapter body ends, each broken
 * rule of each such paragraph is a warning (`c.warn`) at the paragraph's line. */
export function paragraph(c: Chapter, notes: ParagraphNotes): void {
  c.paragraph();
  let notesOf = chapters.get(c);
  if (notesOf === undefined) {
    const all = new Map<number, ParagraphNotes>();
    notesOf = all;
    chapters.set(c, all);
    c.onEnd(() => {
      for (const [index, n] of all) {
        for (const f of findings(c.text(), index, n, c.position)) c.warn(f.code, f.message, f.at);
      }
    });
  }
  notesOf.set(c.text().paragraphs.length - 1, notes);
}
