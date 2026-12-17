// The engine's pure text rules (crates/aula-script): script, narration script, check,
// timeline items, narration estimate, and the one diagnostic text format. Each takes the engine
// client.

import type { EngineClient } from "./load.ts";
import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import { type NarrationLanguage } from "./voices.ts";
import type { ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type {
  LlmsSection,
  Narration,
  Pace,
  SayPart,
  ScriptCue,
  SpokenCue,
  TimelineEntry,
  UnclearWord,
} from "./generated/interfaces/aula-engine-engine.js";

/** The functions of the engine. */
type Engine = EngineClient["engine"];

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(client: EngineClient, title: string, texts: readonly ChapterText[]): string {
  return client.engine.scriptMarkdown(title, [...texts]);
}

/** The text of a video as Markdown (`<video>/index.md`): its notice (null for none) in a YAML
 * front matter block, its `#` title, then per chapter its numbered `##` heading and the written
 * words of each paragraph. No pictures, no notes for the author. */
export function videoMarkdown(
  client: EngineClient,
  title: string,
  texts: readonly ChapterText[],
  notice: string | null | undefined,
): string {
  return client.engine.videoMarkdown(title, [...texts], notice == null ? undefined : notice);
}

/** `llms.txt` of a site with the title `title`: a row per video linking its `index.md`, under the
 * `##` heading of its section (a series of a library), with the notices marked as notices. */
export function llmsTxt(client: EngineClient, title: string, sections: readonly LlmsSection[]): string {
  return client.engine.llmsTxt(title, [...sections]);
}

/** The written words of each paragraph of `text`: the text of its `say` items joined with one
 * space, with no notes for the author. The Markdown, the article and the slides read it. */
export const paragraphTexts = (
  client: EngineClient,
  ...args: Parameters<Engine["paragraphTexts"]>
): ReturnType<Engine["paragraphTexts"]> => client.engine.paragraphTexts(...args);

/** The narration script, one list of cues for each chapter: the title card (the title), then
 * each chapter (its heading and paragraphs). `project` is the project (`AulaVideo`), or the
 * parts of its title and the narration of its theme. The spoken text of the title has the
 * readings of its `pronounce` words and of the lexicon of the theme, as each `say` of `texts`
 * has. The spoken text of each heading is the `headingSpoken` of its chapter text. The pause
 * after each paragraph is `paragraphPauseSeconds`, and each cue has `sentencePauseSeconds` as its
 * `sentencePause`. The CLI and the browser make the script with this call. A `pronounce` word of
 * the title whose reading the narrator cannot read throws that error: no title part is spoken as
 * written or dropped. */
/** Sets the language of the narration in the engine: the text rules that read a `say`
 * (the lexicon of its language, the plain text of a text voice, the word count of a sentence,
 * the estimate's rate) follow it. `narrationScript` and `estimateNarration` set it from their
 * project; the chapter runs of `run.ts` set it from theirs. */
export function setNarrationLanguage(client: EngineClient, language: NarrationLanguage): void {
  client.engine.setNarrationLanguage(language);
}

export function narrationScript(
  client: EngineClient,
  project: {
    readonly titleParts: readonly SayPart[];
    readonly theme: {
      readonly narration: {
        readonly lexicon: Lexicon;
        readonly paragraphPauseSeconds: number;
        readonly sentencePauseSeconds: number;
      };
    };
    readonly language: NarrationLanguage;
  },
  texts: readonly ChapterText[],
): ScriptCue[][] {
  setNarrationLanguage(client, project.language);
  const { lexicon, paragraphPauseSeconds, sentencePauseSeconds } = project.theme.narration;
  return client.engine.narrationScript(
    [...project.titleParts],
    lexiconEntries(lexicon),
    [...texts],
    paragraphPauseSeconds,
    sentencePauseSeconds,
  );
}

/** The narration of a chapter from its script `cues` and the speech of each cue (`spoken[i]`
 * speaks the `words` of `cues[i]`, and has the start of each of them), at `sampleRate`. The
 * caller puts the samples of each speech at the `speechStartFrame` of its cue. A speech with
 * another number of starts than the words of its cue is an error. */
export function chapterNarration(
  client: EngineClient,
  cues: readonly ScriptCue[],
  spoken: readonly SpokenCue[],
  sampleRate: number,
): Narration {
  return client.engine.chapterNarration([...cues], [...spoken], sampleRate);
}

/** The engine's rules on the text of a chapter. */
export const check = (client: EngineClient, ...args: Parameters<Engine["check"]>): ReturnType<Engine["check"]> =>
  client.engine.check(...args);

/** The items of a chapter timeline: each paragraph, say, move and embed, in order, with its line
 * and, with a `narration`, its second. `narration` is the narration on the clock of the picture
 * (`ChapterRun.narration`), so the waits are in it. `moves` is the frame where each move started
 * in the drawing (`ChapterRun.moves`); a move that is not in it gets the second of its say. With
 * no narration (an error stopped the clock), every item is there with no second. */
export function timeline(
  client: EngineClient,
  narration: Narration | undefined | null,
  text: ChapterText,
  moves: readonly number[],
): TimelineEntry[] {
  return client.engine.timeline(narration == null ? undefined : narration, text, new Uint32Array(moves));
}

/** The frame where each paragraph of a chapter starts (its cue start), in order, up to the
 * last narrated one, on the engine's frame grid. The frame where each move starts is the
 * drawing's (`ChapterRun.moves`). */
export function paragraphFrames(client: EngineClient, narration: Narration, text: ChapterText): number[] {
  return [...client.engine.paragraphFrames(narration, text)];
}

/** The pace of a video from the pace of its chapters (`ChapterRun.pace`): the sums, and the
 * longest stretch of each kind, with the time and the item in its chapter. */
export function videoPace(client: EngineClient, chapters: readonly Pace[]): Pace {
  return client.engine.videoPace([...chapters]);
}

/** The narration of a chapter estimated from its script cues, at the rate of `language`:
 * characters a second of that language's aula voice. */
export function estimateNarration(
  client: EngineClient,
  cues: readonly ScriptCue[],
  language: NarrationLanguage,
): Narration {
  setNarrationLanguage(client, language);
  return client.engine.estimateNarration([...cues]);
}

/** The words of a narration text, as the engine splits them: its runs with no space, with
 * misaki's inline form as a part of one word. The engine's one word splitter: a cue of the
 * script has its words already (`ScriptCue.words`). */
export const words = (client: EngineClient, ...args: Parameters<Engine["words"]>): ReturnType<Engine["words"]> =>
  client.engine.words(...args);

/** The index of the paragraph that holds chapter line `line`. */
export const paragraphAt = (
  client: EngineClient,
  ...args: Parameters<Engine["paragraphAt"]>
): ReturnType<Engine["paragraphAt"]> => client.engine.paragraphAt(...args);

/** The phonemes of English text as Kokoro's British voices read it: the video lexicon
 * `lexicon` (`theme.narration.lexicon`), aula's pronunciation lexicon, then misaki 0.9.4's
 * British G2P (crates/aula-voice-g2p), with eSpeak NG for the words that its dictionaries do not
 * have. The same on every run, in Node and in the browser. Test a reading of the project
 * lexicon with it before the narration. An entry with a problem (`checkLexicon`) is left out.
 * Throws where misaki raises an error. */
export function phonemize(client: EngineClient, text: string, lexicon: Lexicon): string {
  return client.engine.phonemize(text, lexiconEntries(lexicon));
}

/** The words of one narration text whose reading is not clear, in the order of the text: each
 * use. `given` is the words of a script cue (`ScriptCue.words`), or the `words` of a plain text.
 * A word is `ambiguous` when the context decides its reading and aula's lexicon gives it one
 * reading (`sin`, `GB`, `3:00`): `reading` is that reading in words. A word is `unknown` when no
 * dictionary has it, so eSpeak NG guesses it: `reading` is the phonemes of the word alone. A
 * word that `pronounce` or the video lexicon decides is never in the list. `aula check` gives
 * a note for each word. */
export function unclearWords(client: EngineClient, given: readonly string[]): UnclearWord[] {
  return client.engine.unclearWords([...given]);
}

/** Like `unclearWords`, but the caller already has the eSpeak fallback parts of the spoken cue
 * and the alone-phonemes of each word (same order as `given`). No new G2P pass. */
export function unclearWordsFrom(
  client: EngineClient,
  given: readonly string[],
  unknowns: readonly string[],
  alonePhonemes: readonly string[],
): UnclearWord[] {
  return client.engine.unclearWordsFrom([...given], [...unknowns], [...alonePhonemes]);
}

/** The one plain-text form of a diagnostic. */
export const renderDiagnostic = (
  client: EngineClient,
  ...args: Parameters<Engine["renderDiagnostic"]>
): ReturnType<Engine["renderDiagnostic"]> => client.engine.renderDiagnostic(...args);

/** The timeline of a video (crates/aula-stage/src/timeline.rs): the start of each chapter on the
 * frame grid, the scene frame of each video frame, and the cues and the clips in video time. */
export const videoTimeline = (
  client: EngineClient,
  ...args: Parameters<Engine["videoTimeline"]>
): ReturnType<Engine["videoTimeline"]> => client.engine.videoTimeline(...args);

/** The sample of the player's sound (at `soundRate`, at `speed`) where a chapter that starts at
 * sample `start` of a video at `sampleRate` starts. */
export const soundStart = (
  client: EngineClient,
  ...args: Parameters<Engine["soundStart"]>
): ReturnType<Engine["soundStart"]> => client.engine.soundStart(...args);
