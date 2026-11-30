// The data `lonim web` exchanges with the page. src/parsers.ts builds the server's Beff
// validators; the page (packages/lonim-app) builds its own from these same types.

/** One video the page lists: a project. */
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

/** One chapter of the player's timeline: the title card or a chapter. */
export interface Chapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
  /** True once it is built. */
  ready: boolean;
}

/** The event that tells the page that a workspace file changed: the server imported the
 * entry module again, and builds again the chapters whose scenes changed. */
export interface Changed {
  type: "changed";
  /** Grows by one with each change. */
  version: number;
  /** The chapters that the build makes again, by index (0 is the title card). */
  chapters: number[];
}

/** The `/progress/<slug>` answer. Before a build starts, only `building` and `step`. */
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
  /** The lock the build waits for. */
  waiting?: string;
  /** The last lines of the log, when the build failed or the entry module did not import. */
  error?: string;
  /** The last change of the workspace files. */
  changed?: Changed;
}
