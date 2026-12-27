// The engine's pure text rules (crates/aula-script): the narration of a chapter and its estimate. Each takes the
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
import type { Narration, ScriptCue, SpokenCue } from "./generated/interfaces/aula-engine-engine.js";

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
