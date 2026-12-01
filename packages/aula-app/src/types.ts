// The data the player shows: the videos, and the state of a video's build.

import type { Diagnostic } from "@beff/aula/text";

import type { LottieAnimation } from "./capabilities.ts";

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
