// The data the player shows: the videos, and a build's timeline and status.

/** One video the page lists: a project. */
export interface Video {
  slug: string;
  title: string;
}

/** One chapter of the player's timeline: the title card or a chapter. */
export interface Chapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
  /** True once it is built. */
  ready: boolean;
}

/** A build's state. Before a build starts, only `building` and `step`. */
export interface Progress {
  building: boolean;
  step: string;
  published?: number;
  chapters?: Chapter[];
  duration?: number;
  /** The built spans, in video seconds: `[start, end]`. */
  ready?: [number, number][];
  /** The page's status line: what the build does now, empty when it is idle. */
  status?: string;
  /** The last lines of the log, when the build failed. */
  error?: string;
}
