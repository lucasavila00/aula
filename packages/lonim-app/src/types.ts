// The data the player shows: the videos, and a build's timeline and status.

/** One video the page lists: a project. */
export interface Video {
  slug: string;
  title: string;
}

/** One chapter of the player's timeline: the title card or a chapter. */
export interface TimelineChapter {
  title: string;
  /** Its start, in video seconds. */
  start: number;
  /** True once it is built. */
  ready: boolean;
}

/** The event that tells the player that the files of chapters changed: after an edit, the
 * build runs the chapters again and builds again the chapters whose narration or picture
 * differs. */
export interface Changed {
  type: "changed";
  /** Each chapter's revision, by index (0 is the title card): it grows when the chapter's
   * files change. The player loads again each chapter whose revision is new. */
  revisions: number[];
}

/** A build's state. Before a build starts, only `building` and `step`. */
export interface Progress {
  building: boolean;
  step: string;
  published?: number;
  chapters?: TimelineChapter[];
  duration?: number;
  /** The built spans, in video seconds: `[start, end]`. */
  ready?: [number, number][];
  /** The page's status line: what the build does now, empty when it is idle. */
  status?: string;
  /** The last lines of the log, when the build failed. */
  error?: string;
  /** Present once a change has made chapters again. */
  changed?: Changed;
}
