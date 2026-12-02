// The data of a video build that a player shows: the videos, the state of a video's build, and
// the build's interface and capabilities.

import type { Capability } from "@beff/diy";

import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";
import type { Narrator } from "@beff/aula-narration";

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
}

/** One chapter of the player's timeline: the title card or a chapter. */
export interface TimelineChapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
  /** True once all its cues are built. */
  complete: boolean;
}

/** One built chapter, or its first cues: its narration (mono samples at `rate`) and its Lottie
 * animation. The Lottie can be longer than the narration: a move that starts before the narrated
 * end runs to its end. The build replaces a chapter, and never changes one. */
export interface BuiltChapter {
  samples: Float32Array<ArrayBuffer>;
  rate: number;
  animation: LottieAnimation;
  /** True when it has all the chapter's cues. */
  complete: boolean;
  /** It grows when an edit changes the chapter. A chapter that only grows (more of its cues are
   * narrated) keeps its revision: its first frames and samples are the same. */
  revision: number;
}

/** The state of a video's build. */
export interface BuildState {
  /** True while the build runs. */
  building: boolean;
  /** The chapters, with their start seconds: estimated until they are narrated. */
  timeline: TimelineChapter[];
  duration: number;
  /** The built spans, in video seconds: `[start, end]`. A partial chapter's span ends at its
   * narrated end. */
  ready: [number, number][];
  /** The page's status line: what the build does now, empty when it is idle. */
  status: string;
  /** The diagnostics of the workspace's code that stopped the build; empty when none did. */
  errors: Diagnostic[];
  /** The warnings of the built chapters: a warning at each move that the narration waits for
   * 1 second or more. */
  warnings: Diagnostic[];
  /** Each chapter (by index) as far as it is built; undefined before its first cues are. */
  chapters: (BuiltChapter | undefined)[];
}

/** What a watch of a build gets. */
export interface BuildWatcher {
  /** Called with the build's state at once, then after each change. */
  changed(state: BuildState): void;
  /** The player's video second: the build draws a chapter after each cue only near it. */
  position(): number;
}

/** The build of the workspace's videos, which runs while a video plays. */
export interface BuildLike {
  /** The videos to list; a Left has the diagnostics of the workspace's code. */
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

/** The narrator that the person chose in the narrator setting (the web app's narrator setting). The
 * choice can change while the page runs. */
export interface ChosenNarrator {
  /** The chosen narrator now. A build reads it at the start of each pass. */
  current(): Promise<Narrator>;
  /** Calls `changed` with each step of the chosen narrator that a person sees, and with "" when
   * there is none (`Narrator.onStatus`). */
  onStatus(changed: (status: string) => void): void;
}
export type NarratorCapability = Capability<"narrator", ChosenNarrator>;
