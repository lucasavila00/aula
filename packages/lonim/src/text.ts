// The engine's pure text rules (crates/lonim-project): script, narration script, storyboard
// view, check, timeline, narration estimate, and the one diagnostic text format.
import { engine } from "./generated/lonim.js";
import type { Diagnostic, Location, ChapterText } from "./generated/interfaces/lonim-engine-types.js";
import { call } from "./errors.ts";

export type { Diagnostic, Location, ChapterText };
export type { Frame, Move, ParagraphText, Related, Say, Severity } from "./generated/interfaces/lonim-engine-types.js";
export type { Theme } from "./generated/interfaces/lonim-engine-engine.js";

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(title: string, texts: readonly ChapterText[]): string {
  return engine.scriptMarkdown(title, [...texts]);
}

/** The narration script (JSON text): `{"cues": [{"text", "kind", "place"}]}`, the title, then
 * each chapter's heading and paragraphs. */
export function narrationScript(title: string, texts: readonly ChapterText[]): string {
  return engine.narrationScript(title, [...texts]);
}

export function storyboardView(header: string, texts: readonly ChapterText[]): string {
  return engine.storyboardView(header, [...texts]);
}

/** The engine's rules on the texts against a narration (JSON text). */
export function check(texts: readonly ChapterText[], narrationJson: string): Diagnostic[] {
  return call(() => engine.check([...texts], narrationJson));
}

export function narrationLength(seconds: number): string {
  return engine.narrationLength(seconds);
}

/** Each say and move of chapter `index` with its line and second. */
export function timeline(narrationJson: string, index: number, text: ChapterText): string[] {
  return call(() => engine.timeline(narrationJson, index, text));
}

/** The narration estimated from the texts (JSON text, `"estimated": true`). */
export function estimateNarration(title: string, texts: readonly ChapterText[]): string {
  return engine.estimateNarration(title, [...texts]);
}

/** The index of the paragraph that holds chapter line `line`. */
export function paragraphAt(text: ChapterText, line: number): number | undefined {
  return engine.paragraphAt(text, line);
}

/** The allowed name nearest to `got`, if it is close enough to be a misspelling. */
export function near(got: string, allowed: readonly string[]): string | undefined {
  return engine.near(got, [...allowed]);
}

/** The one plain-text form of a diagnostic. */
export function renderDiagnostic(d: Diagnostic): string {
  return engine.renderDiagnostic(d);
}
