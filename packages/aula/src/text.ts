// The engine's pure text rules (crates/aula-project): script, narration script, check,
// timeline, narration estimate, and the one diagnostic text format.
import { engine } from "./generated/aula.js";
import type { Diagnostic, Location, ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type { Narration, ScriptCue } from "./generated/interfaces/aula-engine-engine.js";

export type { Diagnostic, Location, ChapterText };
export type { Frame, Move, ParagraphText, Related, Say, Severity } from "./generated/interfaces/aula-engine-types.js";

export type {
  CueKind,
  Narration,
  NarrationChapter,
  NarrationCue,
  NarrationWord,
  ScriptCue,
  Theme,
} from "./generated/interfaces/aula-engine-engine.js";

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(title: string, texts: readonly ChapterText[]): string {
  return engine.scriptMarkdown(title, [...texts]);
}

/** The narration script: the title, then each chapter's heading and paragraphs. */
export function narrationScript(title: string, texts: readonly ChapterText[]): ScriptCue[] {
  return engine.narrationScript(title, [...texts]);
}

/** The engine's rules on the texts against a narration. */
export function check(texts: readonly ChapterText[], narration: Narration): Diagnostic[] {
  return engine.check([...texts], narration);
}

/** Each say and move of chapter `index` with its line and second. */
export function timeline(narration: Narration, index: number, text: ChapterText): string[] {
  return engine.timeline(narration, index, text);
}

/** Where a paragraph starts (its cue start, the lead-in included) and where each of its moves
 * starts: Lottie frames from the chapter start, on the engine's frame grid. */
export interface ParagraphFrames {
  start: number;
  moves: number[];
}

/** The frames of each paragraph of chapter `index`, in order, up to the last narrated one. */
export function moveFrames(narration: Narration, index: number, text: ChapterText): ParagraphFrames[] {
  return engine.moveFrames(narration, index, text).map((p) => ({ start: p.start, moves: Array.from(p.moves) }));
}

/** The narration estimated from the texts. */
export function estimateNarration(title: string, texts: readonly ChapterText[]): Narration {
  return engine.estimateNarration(title, [...texts]);
}

/** The index of the paragraph that holds chapter line `line`. */
export function paragraphAt(text: ChapterText, line: number): number | undefined {
  return engine.paragraphAt(text, line);
}

/** The one plain-text form of a diagnostic. */
export function renderDiagnostic(d: Diagnostic): string {
  return engine.renderDiagnostic(d);
}
