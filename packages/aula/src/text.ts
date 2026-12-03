// The engine's pure text rules (crates/aula-project): script, narration script, check,
// timeline, narration estimate, and the one diagnostic text format.
import { engine } from "./load.ts";
import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import type { Diagnostic, Location, ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type {
  Narration,
  ParagraphFrames,
  SayPart,
  ScriptCue,
  SpokenCue,
  UnclearWord,
} from "./generated/interfaces/aula-engine-engine.js";

export type { Diagnostic, Location, ChapterText };
export type { Frame, Move, ParagraphText, Related, Say, Severity } from "./generated/interfaces/aula-engine-types.js";

export type {
  CueKind,
  Narration,
  NarrationCue,
  NarrationWait,
  NarrationWord,
  ParagraphFrames,
  SayPart,
  ScriptCue,
  SpokenCue,
  SpokenWord,
  UnclearKind,
  UnclearWord,
} from "./generated/interfaces/aula-engine-engine.js";
export type { Theme } from "./theme.ts";
export type { Lexicon } from "./lexicon.ts";

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(title: string, texts: readonly ChapterText[]): string {
  return engine.scriptMarkdown(title, [...texts]);
}

/** The narration script, one list of cues for each chapter: the title card (the title), then
 * each chapter (its heading and paragraphs). `project` is the project (`defineProject`), or its
 * title, the parts of its title and its lexicon. The spoken text of the title has the readings of
 * its `pronounce` words and of the project lexicon, as each `say` of `texts` has; without
 * `titleParts`, the title is one plain part. The spoken text of each heading is the
 * `headingSpoken` of its chapter text. The CLI and the browser make the script with this call. */
export function narrationScript(
  project: { readonly title: string; readonly titleParts?: readonly SayPart[]; readonly lexicon?: Lexicon },
  texts: readonly ChapterText[],
): ScriptCue[][] {
  const title = project.titleParts ?? [{ text: project.title }];
  return engine.narrationScript([...title], lexiconEntries(project.lexicon ?? {}), [...texts]);
}

/** The narration of a chapter from its script `cues` and the speech of each cue (`spoken[i]`
 * speaks `cues[i]`), at `sampleRate`. The caller puts the
 * samples of each speech at the `speechStartFrame` of its cue. */
export function chapterNarration(
  cues: readonly ScriptCue[],
  spoken: readonly SpokenCue[],
  sampleRate: number,
): Narration {
  return engine.chapterNarration([...cues], [...spoken], sampleRate);
}

/** The engine's rules on the text of a chapter. */
export function check(text: ChapterText): Diagnostic[] {
  return engine.check(text);
}

/** Each say and move of a chapter with its line and second, on `narration`: the narration on
 * the clock of the picture (`ChapterRun.narration`), so the waits are in it. */
export function timeline(narration: Narration, text: ChapterText): string[] {
  return engine.timeline(narration, text);
}

/** The frames of each paragraph of a chapter, in order, up to the last narrated one: where it
 * starts (its cue start, the lead-in included) and where each of its moves starts, on the
 * engine's frame grid. */
export function moveFrames(narration: Narration, text: ChapterText): ParagraphFrames[] {
  return engine.moveFrames(narration, text);
}

/** The narration of a chapter estimated from its script cues. */
export function estimateNarration(cues: readonly ScriptCue[]): Narration {
  return engine.estimateNarration([...cues]);
}

/** The index of the paragraph that holds chapter line `line`. */
export function paragraphAt(text: ChapterText, line: number): number | undefined {
  return engine.paragraphAt(text, line);
}

/** The phonemes of English text as Kokoro's British voices read it: the project lexicon
 * `lexicon` (`defineProject({ lexicon })`), aula's pronunciation lexicon, then misaki 0.9.4's
 * British G2P (crates/aula-g2p), with eSpeak NG for the words that its dictionaries do not
 * have. The same on every run, in Node and in the browser. Test a reading of the project
 * lexicon with it before the narration. An entry with a problem (`checkLexicon`) is left out.
 * Throws where misaki raises an error. */
export function phonemize(text: string, lexicon: Lexicon = {}): string {
  return engine.phonemize(text, lexiconEntries(lexicon));
}

/** The words of one narration text whose reading is not clear, in the order of the text: each
 * use. `spoken` is the spoken text of a script cue (`ScriptCue.spoken`), or a plain text. A word
 * is `ambiguous` when the context decides its reading and aula's lexicon gives it one reading
 * (`sin`, `GB`, `3:00`): `reading` is that reading in words. A word is `unknown` when no
 * dictionary has it, so eSpeak NG guesses it: `reading` is the phonemes of the word alone. A
 * word that `pronounce` or the project lexicon decides is never in the list. `aula check` gives
 * a note for each word. */
export function unclearWords(spoken: string): UnclearWord[] {
  return engine.unclearWords(spoken);
}

/** The one plain-text form of a diagnostic. */
export function renderDiagnostic(d: Diagnostic): string {
  return engine.renderDiagnostic(d);
}
