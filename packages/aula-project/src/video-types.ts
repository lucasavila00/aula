// The data of a video build that a player shows: the videos, the state of a video's build, and
// the build's interface and capabilities.

import type { Capability } from "@beff/diy";

import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";
import type { Speech } from "@beff/aula-narration";

import type { Clock } from "./check.ts";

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
  /** True once it is built. */
  complete: boolean;
}

/** One built chapter: its narration (mono samples at `rate`) and its Lottie
 * animation. The Lottie can be longer than the narration: a move that starts before the narrated
 * end runs to its end. The build replaces a chapter, and never changes one. */
export interface BuiltChapter {
  samples: Float32Array<ArrayBuffer>;
  rate: number;
  animation: LottieAnimation;
  /** It grows when an edit changes the chapter. */
  revision: number;
}

/** The state of a video's build. */
export interface BuildState {
  /** True while the build runs. */
  building: boolean;
  /** The chapters, with their start seconds: estimated until they are narrated. */
  timeline: TimelineChapter[];
  duration: number;
  /** The built spans, in video seconds: `[start, end]`. */
  ready: [number, number][];
  /** The page's status line: what the build does now, empty when it is idle. */
  status: string;
  /** The diagnostics of the workspace's code that stopped the build; empty when none did. */
  errors: Diagnostic[];
  /** The warnings of the built chapters: a warning at each move that the narration waits for
   * 1 second or more. */
  warnings: Diagnostic[];
  /** Each built chapter, by index; undefined before it is built. */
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
  /** Builds `name`, unless its build runs, and gives its state to `watcher` until the next
   * watch, also after the build ends: after an edit, the build makes the changed chapters
   * again. The builds of other videos stop after their current cue: the narrator speaks for the
   * video being watched. */
  watch(name: string, watcher: BuildWatcher): void;
  /** The viewer sought to video second `seconds`: the build makes that chapter next. */
  seek(name: string, seconds: number): void;
}
export type BuildCapability = Capability<"build", BuildLike>;

/** The narrator of the build: aula-voice in a worker of the page (aula-app's narrator/port.ts).
 * `time` is the clock of a cue before its speech. */
export interface VoiceLike extends Clock {
  /** The audio and the word times of `words` (the words of a cue, `ScriptCue.words`) at
   * `speed` (1 is normal). */
  speak(words: readonly string[], speed: number): Promise<Speech>;
  /** Calls `changed` with each step of the model's download on first use ("downloading the
   * narrator, 12 of 34 MB"), and with "" when the model is ready. */
  onDownload(changed: (step: string) => void): void;
}
export type VoiceCapability = Capability<"voice", VoiceLike>;
