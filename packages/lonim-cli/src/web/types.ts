// The data `lonim web` exchanges with the page. src/parsers.ts builds the server's Beff
// validators; the page (packages/lonim-app) builds its own from these same types.

/** One video the page lists: a recipe whose sections all have scenes. */
export interface Video {
  slug: string;
  title: string;
}

/** The `/videos` answer. */
export interface Videos {
  videos: Video[];
}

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
