/** The editorial rules of the example videos: each paragraph names its sources, the one
 * mechanism the viewer must understand and the labels that may be on screen. lonim knows
 * none of this: `paragraph` records the notes, and `lonim lint` reports each broken rule
 * as `W-LINT-COMPONENT` through `setCheck`. */
import { m } from "@beff/lonim";
import type { Scene } from "@beff/lonim";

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

/** The broken rules of paragraph `index` of the chapter `text`. */
export function problems(
  text: ReturnType<Scene["text"]>,
  index: number,
  notes: ParagraphNotes,
  chapter: { number: number; count: number },
): string[] {
  const p = text.paragraphs[index];
  if (p === undefined) return [];
  const out: string[] = [];
  if (notes.mechanism.trim() === "") out.push("the paragraph has no mechanism");
  if (notes.sources.length === 0) out.push('the paragraph has no sources (give file paths, or ["recap"])');
  const spoken = text.paragraphs.flatMap((q) => q.says.map((say) => say.text)).join(" ");
  for (const label of notes.labels) {
    if (label.split(/\s+/).filter(Boolean).length > MAX_LABEL_WORDS)
      out.push(`label over ${String(MAX_LABEL_WORDS)} words: ${quote(label)}`);
    if (echoes(label, spoken)) out.push(`label repeats the narration: ${quote(label)}`);
  }
  for (const move of p.moves) {
    const note = move.note.toLowerCase();
    for (const word of SLIDE_WORDS) {
      if (note.includes(word))
        out.push(`line ${String(move.place.line)}: slide pattern (${quote(word)}): show it, don't write it`);
    }
  }
  if (p.moves.some((move) => move.note.toLowerCase().includes("dashed")) && !notes.labels.some(isAttribution))
    out.push('dashed shape without an attribution label, such as "Smith\'s view" (whose view?)');
  const last = chapter.number === chapter.count && index === text.paragraphs.length - 1;
  if (last && !(notes.sources.length === 1 && notes.sources[0] === "recap"))
    out.push('the video must end with a recap paragraph (sources: ["recap"])');
  const line = p.place?.line ?? 0;
  return out.map((problem) => `paragraph at line ${String(line)}: ${problem}`);
}

/** The paragraphs a scene started with `paragraph`, and the marks that carry their checks. */
const scenes = new WeakMap<Scene, { count: number; marks: m.Mobject[] }>();

/** Starts a paragraph (`s.paragraph()`) with its notes. Each broken rule is a mark: an
 * empty group whose `setCheck` reports it at the next held still. Each call adds the marks
 * of the scene again, so they stay on stage after `s.fadeAll`. Use it for every paragraph
 * of a scene. */
export function paragraph(s: Scene, notes: ParagraphNotes): void {
  s.paragraph();
  const state = scenes.get(s) ?? { count: 0, marks: [] };
  scenes.set(s, state);
  const found = problems(s.text(), state.count, notes, s.chapter);
  state.count += 1;
  state.marks.push(...found.map((problem) => m.VGroup().setCheck(() => problem)));
  for (const mark of state.marks) s.add(mark);
}
