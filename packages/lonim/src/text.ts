// The engine's pure text rules (crates/lonim-project): script, narration script, storyboard
// view, check, timeline, narration estimate, and the one diagnostic text format.
import { engine } from "./generated/lonim.js";
import type { Diagnostic, Location, ChapterText } from "./generated/interfaces/lonim-engine-types.js";
import type { ScriptCue } from "./generated/interfaces/lonim-engine-engine.js";
import { type Either, LonimError } from "./errors.ts";

export type { Diagnostic, Location, ChapterText };
export type { Frame, Move, ParagraphText, Related, Say, Severity } from "./generated/interfaces/lonim-engine-types.js";

export type { CueKind, ScriptCue, Theme } from "./generated/interfaces/lonim-engine-engine.js";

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

/** The engine's rules on the texts against a narration (JSON text): the findings, or the error
 * of a narration that does not parse. */
export function check(texts: readonly ChapterText[], narrationJson: string): Either<LonimError, Diagnostic[]> {
  const r = engine.check([...texts], narrationJson);
  return r.tag === "findings" ? { _tag: "Right", right: r.val } : { _tag: "Left", left: new LonimError(r.val) };
}

export function narrationLength(seconds: number): string {
  return engine.narrationLength(seconds);
}

/** Each say and move of chapter `index` with its line and second. */
export function timeline(narrationJson: string, index: number, text: ChapterText): Either<LonimError, string[]> {
  const r = engine.timeline(narrationJson, index, text);
  return r.tag === "lines" ? { _tag: "Right", right: r.val } : { _tag: "Left", left: new LonimError(r.val) };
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
