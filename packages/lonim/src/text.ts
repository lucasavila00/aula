// The engine's pure text rules (crates/lonim-project, lonim-narrate): script, storyboard
// view, check, timeline, narration estimate, and the one diagnostic text format.
import { engine } from "./generated/lonim.js";
import type { Diagnostic, Location, SectionText } from "./generated/interfaces/lonim-engine-types.js";
import { call } from "./errors.ts";

export type { Diagnostic, Location, SectionText };
export type { Frame, Move, ParagraphText, Related, Say, Severity } from "./generated/interfaces/lonim-engine-types.js";
export type { Theme } from "./generated/interfaces/lonim-engine-engine.js";

/** `# <title>` and each section's Markdown; with `places`, the scene line of each heading and paragraph. */
export function scriptMarkdown(title: string, texts: readonly SectionText[], places: boolean): string {
  return engine.scriptMarkdown(title, [...texts], places);
}

export function storyboardView(header: string, texts: readonly SectionText[]): string {
  return engine.storyboardView(header, [...texts]);
}

/** The GUIDE.md rules on the texts against a narration (JSON text). */
export function check(texts: readonly SectionText[], narrationJson: string): Diagnostic[] {
  return call(() => engine.check([...texts], narrationJson));
}

export function narrationLength(seconds: number): string {
  return engine.narrationLength(seconds);
}

/** Each say and move of section `index` with its line and second. */
export function timeline(narrationJson: string, index: number, text: SectionText): string[] {
  return call(() => engine.timeline(narrationJson, index, text));
}

/** The narration estimated from a script (JSON text, `"estimated": true`). */
export function estimateNarration(markdown: string, readingsJson: string | undefined): string {
  return call(() => engine.estimateNarration(markdown, readingsJson));
}

/** The index of the paragraph that holds scene line `line`. */
export function paragraphAt(text: SectionText, line: number): number | undefined {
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
