// The data `lonim web` exchanges with the page. src/parsers.ts builds their Beff validators.

/** The query of `POST /watch/<slug>/seek?t=<seconds>`. */
export interface SeekQuery {
  t: string;
}

/** One chapter of the player's timeline: the title card or a section. */
export interface Chapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
  /** True once it is built. */
  ready: boolean;
}

/** The `/progress/<slug>` answer. Before a build starts, only `building` and `step`. */
export interface Progress {
  building: boolean;
  step: string;
  sections?: number;
  published?: number;
  chapters?: Chapter[];
  duration?: number;
  /** The built spans, in video seconds: `[start, end]`. */
  ready?: [number, number][];
  /** The page's status line: what the build does now, empty when it is idle. */
  status?: string;
  /** The lock the build waits for. */
  waiting?: string;
  /** The last lines of the log, when the build failed. */
  error?: string;
}
