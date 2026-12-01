// The engine's pure text rules (crates/aula-project): script, narration script, storyboard
// view, check, timeline, narration estimate, and the one diagnostic text format.
import { engine } from "./generated/aula.js";
import type { Diagnostic, Location, ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type { ScriptCue } from "./generated/interfaces/aula-engine-engine.js";

export type { Diagnostic, Location, ChapterText };
export type { Frame, Move, ParagraphText, Related, Say, Severity } from "./generated/interfaces/aula-engine-types.js";

export type { CueKind, ScriptCue, Theme } from "./generated/interfaces/aula-engine-engine.js";

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(title: string, texts: readonly ChapterText[]): string {
  return engine.scriptMarkdown(title, [...texts]);
}

/** The narration script: the title, then each chapter's heading and paragraphs. */
export function narrationScript(title: string, texts: readonly ChapterText[]): ScriptCue[] {
  return engine.narrationScript(title, [...texts]);
}

export function storyboardView(header: string, texts: readonly ChapterText[]): string {
  return engine.storyboardView(header, [...texts]);
}

/** The engine's rules on the texts against a narration (JSON text). A narration that does not
 * parse throws the engine's diagnostic (a jco ComponentError). */
export function check(texts: readonly ChapterText[], narrationJson: string): Diagnostic[] {
  return engine.check([...texts], narrationJson);
}

export function narrationLength(seconds: number): string {
  return engine.narrationLength(seconds);
}

/** Each say and move of chapter `index` with its line and second. */
export function timeline(narrationJson: string, index: number, text: ChapterText): string[] {
  return engine.timeline(narrationJson, index, text);
}

/** The Lottie frame where each move of chapter `index` starts, from the chapter start, on the
 * engine's frame grid, paragraph by paragraph. A paragraph that is not narrated has none. */
export function moveFrames(narrationJson: string, index: number, text: ChapterText): number[] {
  return engine.moveFrames(narrationJson, index, text);
}

/** The narration estimated from the texts (JSON text, `"estimated": true`). */
export function estimateNarration(title: string, texts: readonly ChapterText[]): string {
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
