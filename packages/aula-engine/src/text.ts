// The engine's pure text rules (crates/aula-script): script,
// timeline items, narration estimate, and the one diagnostic text format. Each takes the
// capabilities bag and reads the engine that the entry loaded; only the conversions that the
// engine's generated bindings need stay here.
import type { Capabilities } from "@beff/diy";

import { fault } from "./errors.ts";
import { type Lexicon, lexiconEntries } from "./lexicon.ts";
import { getEngine } from "./load.ts";
import { definedAt, type Host, type StackFrame } from "./run.ts";
import type { RunStorageCapability } from "./run-storage.ts";
import type { ChapterText, SayPart } from "./generated/interfaces/aula-engine-types.js";
import type { Script, VideoText } from "./generated/narration.ts";
import type { NarrationLanguage } from "./generated/site.ts";
import type {
  Narration,
  Pace,
  ScriptCue,
  SpokenCue,
  TimelineEntry,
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

/** The narration script of a video (`voice.script` of the program makes it): the cues of each chapter, the title card first. More than one step reads the same
 * value, so nothing changes it. */
export type NarrationScript = readonly (readonly Readonly<ScriptCue>[])[];

/** The fields of a video (`ResolvedVideo` of `@beff/aula`) that the narrator reads. */
export interface NarratedVideo {
  readonly titleParts: readonly SayPart[];
  /** The `say` of the title. */
  readonly titleCall: Error;
  /** The `AulaVideo` call. */
  readonly call: Error;
  readonly theme: {
    readonly narration: {
      readonly lexicon: Lexicon;
      readonly paragraphPauseSeconds: number;
      readonly sentencePauseSeconds: number;
    };
  };
}

/** The written text of `video`, whose chapters have the texts `chapters`: what the narrator makes the narration
 * script from. */
export function videoText(video: NarratedVideo, chapters: readonly ChapterText[], host: Host): VideoText {
  const { lexicon, paragraphPauseSeconds, sentencePauseSeconds } = video.theme.narration;
  const call = definedAt(video, host);
  // The line of the `say` of the title, or of the `AulaVideo` call.
  const title = host.frames(video.titleCall).find((frame) => frame.file === call.file) ?? call;
  const place = ({ file, line, col }: StackFrame) => ({ file: host.name(file) ?? file, line, col });
  return {
    title: { place: place(title), parts: [...video.titleParts] },
    lexicon: { place: place(call), entries: lexiconEntries(lexicon) },
    paragraphPauseSeconds,
    sentencePauseSeconds,
    chapters: [...chapters],
  };
}

/** The cues of a chapter of a script of the program, in the form of the engine. */
export const engineCues = (cues: Script["cues"][number]): ScriptCue[] =>
  cues.map(({ place, words, plain, sentences, ...cue }) => ({
    ...cue,
    ...(place == null ? {} : { place }),
    words: [...words],
    plain: [...plain],
    sentences: Uint32Array.from(sentences),
  }));

/** The cues of a script of the program, in the form of the engine. */
export const scriptCues = ({ cues }: Pick<Script, "cues">): ScriptCue[][] => cues.map(engineCues);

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

/** The estimated narration of chapter `chapter` of `project` (0 is the title card), from the written texts of its
 * chapters and with no narrator: at the rate of its language, in characters a second of that language's aula voice. For the tests. */
export function estimateNarration(
  capabilities: Capabilities<RunStorageCapability>,
  project: {
    readonly title: string;
    readonly theme: {
      readonly narration: { readonly paragraphPauseSeconds: number; readonly sentencePauseSeconds: number };
    };
    readonly language: NarrationLanguage;
  },
  texts: readonly ChapterText[],
  chapter: number,
): Narration {
  const { paragraphPauseSeconds, sentencePauseSeconds } = project.theme.narration;
  const all = getEngine(capabilities).engine.estimateNarration(
    project.language,
    project.title,
    [...texts],
    paragraphPauseSeconds,
    sentencePauseSeconds,
  );
  return all[chapter] ?? fault(`no text of chapter ${String(chapter)}`);
}
