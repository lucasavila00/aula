// The engine's pure text rules (crates/aula-script): script, narration script, check,
// timeline items, narration estimate, and the one diagnostic text format.
import { engine } from "./load.ts";
import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import { type NarrationLanguage } from "./voices.ts";
import type { ChapterText } from "./generated/interfaces/aula-engine-types.js";
import type {
  CaptionBlock,
  CaptionColors,
  CaptionSize,
  CaptionText,
  Narration,
  Overlay,
  Pace,
  SayPart,
  ScriptCue,
  SpokenCue,
  TimelineEntry,
  UnclearWord,
} from "./generated/interfaces/aula-engine-engine.js";

/** `# <title>` and each chapter's Markdown, with the chapter line of each heading and paragraph:
 * for people to read. */
export function scriptMarkdown(title: string, texts: readonly ChapterText[]): string {
  return engine.scriptMarkdown(title, [...texts]);
}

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
export function setNarrationLanguage(language: NarrationLanguage): void {
  engine.setNarrationLanguage(language);
}

export function narrationScript(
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
  setNarrationLanguage(project.language);
  const { lexicon, paragraphPauseSeconds, sentencePauseSeconds } = project.theme.narration;
  return engine.narrationScript(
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
  cues: readonly ScriptCue[],
  spoken: readonly SpokenCue[],
  sampleRate: number,
): Narration {
  return engine.chapterNarration([...cues], [...spoken], sampleRate);
}

/** The engine's rules on the text of a chapter. A rest forwarder, not an alias: `engine` cannot
 * be captured at module load, when it is still the unloaded proxy that throws on access. */
export const check = (...args: Parameters<typeof engine.check>): ReturnType<typeof engine.check> =>
  engine.check(...args);

/** The items of a chapter timeline: each paragraph, say, move and embed, in order, with its line
 * and, with a `narration`, its second. `narration` is the narration on the clock of the picture
 * (`ChapterRun.narration`), so the waits are in it. `moves` is the frame where each move started
 * in the drawing (`ChapterRun.moves`); a move that is not in it gets the second of its say. With
 * no narration (an error stopped the clock), every item is there with no second. */
export function timeline(
  narration: Narration | undefined | null,
  text: ChapterText,
  moves: readonly number[],
): TimelineEntry[] {
  return engine.timeline(narration == null ? undefined : narration, text, new Uint32Array(moves));
}

/** The frame where each paragraph of a chapter starts (its cue start), in order, up to the
 * last narrated one, on the engine's frame grid. The frame where each move starts is the
 * drawing's (`ChapterRun.moves`). */
export function paragraphFrames(narration: Narration, text: ChapterText): number[] {
  return [...engine.paragraphFrames(narration, text)];
}

/** The pace of a video from the pace of its chapters (`ChapterRun.pace`): the sums, and the
 * longest stretch of each kind, with the time and the item in its chapter. */
export function videoPace(chapters: readonly Pace[]): Pace {
  return engine.videoPace([...chapters]);
}

/** The narration of a chapter estimated from its script cues, at the rate of `language`:
 * characters a second of that language's aula voice. */
export function estimateNarration(cues: readonly ScriptCue[], language: NarrationLanguage): Narration {
  setNarrationLanguage(language);
  return engine.estimateNarration([...cues]);
}

/** The words of a narration text, as the engine splits them: its runs with no space, with
 * misaki's inline form as a part of one word. The engine's one word splitter: a cue of the
 * script has its words already (`ScriptCue.words`). */
export const words = (...args: Parameters<typeof engine.words>): ReturnType<typeof engine.words> =>
  engine.words(...args);

/** The index of the paragraph that holds chapter line `line`. */
export const paragraphAt = (...args: Parameters<typeof engine.paragraphAt>): ReturnType<typeof engine.paragraphAt> =>
  engine.paragraphAt(...args);

/** The phonemes of English text as Kokoro's British voices read it: the video lexicon
 * `lexicon` (`theme.narration.lexicon`), aula's pronunciation lexicon, then misaki 0.9.4's
 * British G2P (crates/aula-voice-g2p), with eSpeak NG for the words that its dictionaries do not
 * have. The same on every run, in Node and in the browser. Test a reading of the project
 * lexicon with it before the narration. An entry with a problem (`checkLexicon`) is left out.
 * Throws where misaki raises an error. */
export function phonemize(text: string, lexicon: Lexicon): string {
  return engine.phonemize(text, lexiconEntries(lexicon));
}

/** The phonemes of Brazilian Portuguese as Kokoro's `pt-br` voice reads it: the video lexicon
 * `lexicon`, aula's Portuguese lexicon rules, then misaki 0.9.4 `EspeakG2P("pt-br")` on eSpeak
 * NG, version left unset. No English tagger. The engine must be loaded (`loadEngine`). */
export function phonemizePtBr(text: string, lexicon: Lexicon): string {
  return engine.phonemizePtBr(text, lexiconEntries(lexicon));
}

/** The phonemes of Spanish as Kokoro's `es-419` voice reads it: the video lexicon `lexicon`,
 * aula's Spanish lexicon rules, then misaki 0.9.4 `EspeakG2P("es-419")` on eSpeak NG, version
 * left unset. No English tagger. The engine must be loaded (`loadEngine`). */
export function phonemizeEs(text: string, lexicon: Lexicon): string {
  return engine.phonemizeEs(text, lexiconEntries(lexicon));
}

/** The phonemes of many independent texts, in input order. Each string equals `phonemize` of
 * that text alone. The tagger batches its matrix products across the documents. */
export function phonemizeMany(texts: readonly string[], lexicon: Lexicon): string[] {
  return engine.phonemizeMany([...texts], lexiconEntries(lexicon));
}

/** One G2P pass of English text: its phonemes and the words that went to eSpeak NG. The caller
 * keeps this value and passes it (no process-wide store). The project lexicon `lexicon` is
 * applied as for `phonemize`. */
export function phonemizeWithUnknowns(text: string, lexicon: Lexicon): { phonemes: string; unknowns: string[] } {
  return engine.phonemizeWithUnknowns(text, lexiconEntries(lexicon));
}

/** The words of one narration text whose reading is not clear, in the order of the text: each
 * use. `given` is the words of a script cue (`ScriptCue.words`), or the `words` of a plain text.
 * A word is `ambiguous` when the context decides its reading and aula's lexicon gives it one
 * reading (`sin`, `GB`, `3:00`): `reading` is that reading in words. A word is `unknown` when no
 * dictionary has it, so eSpeak NG guesses it: `reading` is the phonemes of the word alone. A
 * word that `pronounce` or the video lexicon decides is never in the list. `aula check` gives
 * a note for each word. */
export function unclearWords(given: readonly string[]): UnclearWord[] {
  return engine.unclearWords([...given]);
}

/** Like `unclearWords`, but the caller already has the eSpeak fallback parts of the spoken cue
 * and the alone-phonemes of each word (same order as `given`). No new G2P pass. */
export function unclearWordsFrom(
  given: readonly string[],
  unknowns: readonly string[],
  alonePhonemes: readonly string[],
): UnclearWord[] {
  return engine.unclearWordsFrom([...given], [...unknowns], [...alonePhonemes]);
}

/** The one plain-text form of a diagnostic. */
export const renderDiagnostic = (
  ...args: Parameters<typeof engine.renderDiagnostic>
): ReturnType<typeof engine.renderDiagnostic> => engine.renderDiagnostic(...args);

/** The draw commands of a caption over the frame (crates/aula-engine/src/caption.rs). */
export type CaptionOverlay = Overlay;

/** The caption block of `lines` (as `chapterCaptions` breaks them) as the player and the export
 * draw it over the frame: the engine's draw commands, in the pixels of the scene, in the size and
 * the colours of `captions` (`theme.captions`, or the viewer's), with the word of index `mark` as
 * the spoken word. The engine does the whole layout and look. */
export function caption(
  lines: readonly string[],
  captions: { size: CaptionSize; colors: CaptionColors },
  mark?: number | null | undefined,
): CaptionOverlay {
  return engine.caption([...lines], captions.size, captions.colors, mark == null ? undefined : mark);
}

/** The caption blocks of the narration of a chapter (its waits in it, `delayNarration`), in
 * seconds of the chapter (crates/aula-engine/src/caption.rs). */
export const chapterCaptions = (
  ...args: Parameters<typeof engine.chapterCaptions>
): ReturnType<typeof engine.chapterCaptions> => engine.chapterCaptions(...args);

/** The caption blocks of a video from the narrations of its chapters (their waits in them), in
 * seconds of the video. */
export function videoCaptions(narrations: readonly Narration[]): CaptionBlock[] {
  return engine.videoCaptions([...narrations]);
}

/** The caption blocks of the cues of a chapter from their texts alone, before any speech. */
export function captionTexts(cues: readonly { text: string }[]): CaptionText[] {
  return engine.captionTexts(cues.map((cue) => cue.text));
}

/** The SRT file of `blocks`. */
export function srtText(blocks: readonly CaptionBlock[]): string {
  return engine.srtText([...blocks]);
}

/** The ISO 639-2 code of the BCP 47 tag `tag`, for the subtitle track of an MP4. */
export const subtitleLanguage = (
  ...args: Parameters<typeof engine.subtitleLanguage>
): ReturnType<typeof engine.subtitleLanguage> => engine.subtitleLanguage(...args);

/** The predicted clock of a cue from the sound of each of its sentences, with no audio
 * (crates/aula-script/src/pace.rs): the margins and the pauses of the engine. */
export const paceCue = (...args: Parameters<typeof engine.paceCue>): ReturnType<typeof engine.paceCue> =>
  engine.paceCue(...args);

/** The speech of a cue from the audio of each sentence as the voice gave it (and the start of each
 * of its words in it): the engine finds the sound, keeps the margins, fades them and puts the
 * pauses. A sentence with no sound throws. */
export const paceSpeech = (...args: Parameters<typeof engine.paceSpeech>): ReturnType<typeof engine.paceSpeech> =>
  engine.paceSpeech(...args);

/** The timeline of a video (crates/aula-stage/src/timeline.rs): the start of each chapter on the
 * frame grid, the scene frame of each video frame, and the cues and the clips in video time. */
export const videoTimeline = (
  ...args: Parameters<typeof engine.videoTimeline>
): ReturnType<typeof engine.videoTimeline> => engine.videoTimeline(...args);

/** The sample of the player's sound (at `soundRate`, at `speed`) where a chapter that starts at
 * sample `start` of a video at `sampleRate` starts. */
export const soundStart = (...args: Parameters<typeof engine.soundStart>): ReturnType<typeof engine.soundStart> =>
  engine.soundStart(...args);
