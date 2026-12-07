// The data of a video build that a player shows: the videos, the state of a video's build, and
// the build's interface and capabilities.

import type { Capability } from "@beff/diy";

import type { Either } from "@beff/aula-core/errors";
import type { Diagnostic } from "@beff/aula-core/text";
import type { Speech, StemFile, Subtitle } from "@beff/aula-narration";

import type { Clock } from "./check.ts";

export type { Subtitle };

/** The part of a chapter's Lottie file that the player reads; lottie-web reads the rest. */
export interface LottieAnimation {
  /** Frames per second. */
  fr: number;
  layers: unknown[];
}

/** One video the page lists: a project. */
export interface Video {
  name: string;
  title: string;
  /** The heading of its section, when it is in one. */
  section?: string;
}

/** One chapter of the player's timeline: the title card or a chapter. */
export interface TimelineChapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
}

/** A place in the video: a chapter and the seconds from its start. */
export interface Place {
  chapter: number;
  seconds: number;
}

/** One cue of a drawn chapter: its place, and its sound when it is spoken. */
export interface Cue {
  /** The sample of the chapter where its sound starts. */
  at: number;
  /** The samples of its sound, with the waits inside it. */
  length: number;
  /** Mono samples at the rate of the chapter; undefined until the cue is spoken. */
  samples: Float32Array<ArrayBuffer> | undefined;
  /** Set for the music bed of the chapter: playback does not wait for it. It starts at sample 0
   * and is 1 second longer than the chapter (the crossfade into the next chapter), except in the
   * last chapter. `fadeIn`: the seconds over which a player raises it from silence, the engine's
   * fade in (`musicFadeIn`). */
  music?: { fadeIn: number };
}

/** A clip of an `embed` row in a drawn chapter: it plays from sample `at` of the chapter (the
 * silence of its wait) for `seconds`. */
export interface BuiltEmbed {
  /** The file, a path from the workspace root. */
  path: string;
  /** The picture of a sound. */
  image?: string;
  kind: "video" | "sound";
  /** The background of the theme, around the clip. */
  background: string;
  at: number;
  seconds: number;
}

/** One drawn chapter: its Lottie animation, drawn on the narrator's clock, and its cues. The
 * Lottie can be longer than the narration: a move that starts before the narrated end runs to its
 * end. The build replaces these objects and never changes one. */
export interface BuiltChapter {
  animation: LottieAnimation;
  rate: number;
  /** The samples of the chapter, with its waits. */
  length: number;
  cues: Cue[];
  embeds: BuiltEmbed[];
  /** Caption blocks for this chapter, on the picture clock (waits included). */
  captions: Subtitle[];
}

/** The state of a video's build. */
export interface BuildState {
  /** True while the build runs. */
  building: boolean;
  /** The chapters, with their start seconds: a chapter that is not drawn has the length of the
   * engine's estimate from its text. */
  timeline: TimelineChapter[];
  duration: number;
  /** The diagnostics of the workspace's code that stopped the build; empty when none did. */
  errors: Diagnostic[];
  /** The warnings of the built chapters: a warning at each move that the narration waits for
   * 1 second or more. */
  warnings: Diagnostic[];
  /** Each drawn chapter, by index; undefined before it is drawn. */
  chapters: (BuiltChapter | undefined)[];
}

/** What a watch of a build gets. */
export interface BuildWatcher {
  /** Called with the build's state at once, then after each change. */
  changed(state: BuildState): void;
}

/** The build of the workspace's videos, which runs while a video plays. */
export interface BuildLike {
  /** The videos to list; a Left has the diagnostics of the workspace's code. It loads the
   * projects from the files: call it each time the set of files changes. The builds use this load
   * until an edit. */
  list(): Promise<Either<Diagnostic[], Video[]>>;
  /** Builds `name`, and gives its state to `watcher` until the next watch, also after the build
   * ends: after an edit, the build draws the chapters again and speaks the changed cues. The build
   * keeps one video: the build of another video stops after its request in progress, and its
   * drawings and sounds are dropped. */
  watch(name: string, watcher: BuildWatcher): void;
  /** The viewer sought to `place`, on the timeline of the player: the build makes the cue there
   * next. */
  seek(name: string, place: Place): void;
}
export type BuildCapability = Capability<"build", BuildLike>;

/** The narrator of the build: aula-voice in a worker of the page (aula-app's narrator/port.ts).
 * `time` is the clock of a cue with no audio: the length and the word times of its speech. */
export interface VoiceLike extends Clock {
  /** The audio and the word times of `words` (the words of a cue, `ScriptCue.words`). */
  speak(words: readonly string[]): Promise<Speech>;
}
export type VoiceCapability = Capability<"voice", VoiceLike>;

/** The stems of the music library for the build: the samples of each file (`stemSamples` of
 * @beff/aula-narration), fetched from the server or the site. A Left is why a file is not there
 * (for example an HTTP status): the build shows it as an error. */
export interface MusicLike {
  stems(files: readonly StemFile[]): Promise<Either<string, Int16Array[]>>;
}
export type MusicCapability = Capability<"music", MusicLike>;
