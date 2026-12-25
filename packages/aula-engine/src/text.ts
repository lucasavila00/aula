// The engine's pure text rules (crates/aula-script): script, narration script, check,
// timeline items, narration estimate, and the one diagnostic text format. Each takes the
// capabilities bag and reads the engine that the entry loaded; only the conversions that the
// engine's generated bindings need stay here.
import type { Capabilities } from "@beff/diy";

import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import { getEngine } from "./load.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type { VideoScript } from "./generated/contract.ts";
import type { NarrationLanguage } from "./generated/site.ts";
import type {
  Narration,
  Pace,
  SayPart,
  ScriptCue,
  SpokenCue,
  TimelineEntry,
  UnclearWord,
} from "./generated/interfaces/aula-engine-engine.js";

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(
  capabilities: Capabilities<RunStorageCapability>,
  title: string,
  texts: readonly ChapterText[],
): string {
  return getEngine(capabilities).engine.scriptMarkdown(title, [...texts]);
}

/** The text of a video as Markdown (the article view makes it in the browser): its notice (null
 * for none) in a YAML front matter block, its `#` title, then per chapter its numbered `##`
 * heading and its paragraphs. `chapters` has the heading and the text of each paragraph of each
 * chapter. No pictures, no notes for the author. */
export function videoMarkdown(
  capabilities: Capabilities<RunStorageCapability>,
  title: string,
  chapters: readonly [heading: string, paragraphs: string[]][],
  notice: string | null | undefined,
): string {
  return getEngine(capabilities).engine.videoMarkdown(title, [...chapters], notice == null ? undefined : notice);
}

/** The narration script of a video: the cues of each chapter, the title card first. More than one step reads the same
 * value, so nothing changes it. */
export type NarrationScript = readonly (readonly Readonly<ScriptCue>[])[];

/** The narration script, one list of cues for each chapter: the title card (the title), then
 * each chapter (its heading and paragraphs). `project` is the project (`AulaVideo`), or the
 * parts of its title and the narration of its theme. The spoken text of the title has the
 * readings of its `pronounce` words and of the lexicon of the theme, as each `say` of `texts`
 * has. The spoken text of each heading is the `headingSpoken` of its chapter text. The pause
 * after each paragraph is `paragraphPauseSeconds`, and each cue has `sentencePauseSeconds` as its
 * `sentencePause`. The CLI and the browser make the script with this call. A `pronounce` word of
 * the title whose reading the narrator cannot read throws that error: no title part is spoken as
 * written or dropped. */
export function narrationScript(
  capabilities: Capabilities<RunStorageCapability>,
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
  const { lexicon, paragraphPauseSeconds, sentencePauseSeconds } = project.theme.narration;
  return getEngine(capabilities).engine.narrationScript(
    project.language,
    [...project.titleParts],
    lexiconEntries(lexicon),
    [...texts],
    paragraphPauseSeconds,
    sentencePauseSeconds,
  );
}

/** The narration script `chapters` of a video (`narrationScript`) as the bundle of the video has it: with no
 * pauses, which the viewer can change. */
export const videoScript = (chapters: NarrationScript): VideoScript => ({
  chapters: chapters.map((cues) =>
    cues.map(({ kind, text, words, plain, sentences }) => ({ kind, text, words, plain, sentences: [...sentences] })),
  ),
});

/** The narration script of a video from the file `script` of its bundle, with the pauses `pauses`: the cues of
 * `narrationScript`, with no `place` and no `readers`. It needs no G2P. */
export function savedScript(
  capabilities: Capabilities<RunStorageCapability>,
  script: VideoScript,
  pauses: { readonly paragraphPauseSeconds: number; readonly sentencePauseSeconds: number },
): ScriptCue[][] {
  return getEngine(capabilities).engine.savedScript(
    script.chapters.map((cues) =>
      cues.map(({ kind, text, words, plain, sentences }) => ({
        kind,
        text,
        words: [...words],
        plain: [...plain],
        sentences: new Uint32Array(sentences),
      })),
    ),
    pauses.paragraphPauseSeconds,
    pauses.sentencePauseSeconds,
  );
}

/** The narration of a chapter from its script `cues` and the speech of each cue (`spoken[i]`
 * speaks the `words` of `cues[i]`, and has the start of each of them), at `sampleRate`. The
 * caller puts the samples of each speech at the `speechStartFrame` of its cue. A speech with
 * another number of starts than the words of its cue is an error. */
export function chapterNarration(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly ScriptCue[],
  spoken: readonly SpokenCue[],
  sampleRate: number,
): Narration {
  return getEngine(capabilities).engine.chapterNarration([...cues], [...spoken], sampleRate);
}

/** The items of a chapter timeline: each paragraph, say, move and embed, in order, with its line
 * and, with a `narration`, its second. `narration` is the narration on the clock of the picture
 * (`ChapterRun.narration`), so the waits are in it. `moves` is the frame where each move started
 * in the drawing (`ChapterRun.moves`); a move that is not in it gets the second of its say. With
 * no narration (an error stopped the clock), every item is there with no second. */
export function timeline(
  capabilities: Capabilities<RunStorageCapability>,
  narration: Narration | undefined | null,
  text: ChapterText,
  moves: readonly number[],
): TimelineEntry[] {
  return getEngine(capabilities).engine.timeline(
    narration == null ? undefined : narration,
    text,
    new Uint32Array(moves),
  );
}

/** The frame where each paragraph of a chapter starts (its cue start), in order, up to the
 * last narrated one, on the engine's frame grid. The frame where each move starts is the
 * drawing's (`ChapterRun.moves`). */
export function paragraphFrames(
  capabilities: Capabilities<RunStorageCapability>,
  narration: Narration,
  text: ChapterText,
): number[] {
  return [...getEngine(capabilities).engine.paragraphFrames(narration, text)];
}

/** The pace of a video from the pace of its chapters (`ChapterRun.pace`): the sums, and the
 * longest stretch of each kind, with the time and the item in its chapter. */
export function videoPace(capabilities: Capabilities<RunStorageCapability>, chapters: readonly Pace[]): Pace {
  return getEngine(capabilities).engine.videoPace([...chapters]);
}

/** The narration of a chapter estimated from its script cues, at the rate of `language`:
 * characters a second of that language's aula voice. */
export function estimateNarration(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly ScriptCue[],
  language: NarrationLanguage,
): Narration {
  return getEngine(capabilities).engine.estimateNarration(language, [...cues]);
}

/** The phonemes of English text as the English voices of aula read it: the video lexicon
 * `lexicon` (`theme.narration.lexicon`), aula's pronunciation lexicon, then the neural G2P
 * (crates/aula-voice-g2p). The same on every run, in the commands and in the browser. Test a reading of the project
 * lexicon with it before the narration. An entry with a problem (`checkLexicon`) is left out.
 * Throws for a sentence that is too long for the G2P. */
export function phonemize(capabilities: Capabilities<RunStorageCapability>, text: string, lexicon: Lexicon): string {
  return getEngine(capabilities).engine.phonemize(text, lexiconEntries(lexicon));
}

/** The words of one narration text whose reading is not clear, in the order of the text: each
 * use. `given` is the words of a script cue (`ScriptCue.words`), or the `words` of a plain text.
 * A word is `ambiguous` when the context decides its reading and aula's lexicon gives it one
 * reading (`sin`, `GB`, `3:00`), and `unread` when it has a digit or a sign that no rule of aula reads
 * (`Ca2+`): `reading` is that reading in words. A word is `unknown` when
 * the G2P does not know it, and `unsure` when the G2P is not sure of its phonemes: `reading` is its
 * phonemes. A word that `pronounce` or the video lexicon decides is never in the list. `aula check` gives
 * a note for each word. */
export function unclearWords(
  capabilities: Capabilities<RunStorageCapability>,
  language: NarrationLanguage,
  given: readonly string[],
): UnclearWord[] {
  return getEngine(capabilities).engine.unclearWords(language, [...given]);
}

/** Like `unclearWords`, but the caller gives the words that the G2P guesses in the spoken cue
 * (`CuePhonemes.guesses`) and the alone-phonemes of each word (same order as `given`). No new G2P pass. */
export function unclearWordsFrom(
  capabilities: Capabilities<RunStorageCapability>,
  language: NarrationLanguage,
  given: readonly string[],
  guesses: readonly UnclearWord[],
  alonePhonemes: readonly string[],
): UnclearWord[] {
  return getEngine(capabilities).engine.unclearWordsFrom(language, [...given], [...guesses], [...alonePhonemes]);
}
