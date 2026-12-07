// The loading indicator of the player (#764). When the viewer wants playback and the player waits
// for the build (the chapter at the position has no drawing, or its first cue has no sound), the
// page shows a spinner on the player and marks the chapter as loading. A wait shorter than
// `DELAY` shows nothing, so a chapter that is almost ready does not make the indicator flash. The
// indicator goes at once when the wait ends.
//
// The app calls `loading` on each animation frame, with the time of the frame. It is pure: the
// tests give it the times.

/** Milliseconds of a wait before the indicator shows. */
export const DELAY = 150;

/** The state of the indicator. */
export interface Loading {
  /** The time of the frame where the wait started; null when there is no wait. */
  since: number | null;
  /** True when the page shows the indicator. */
  shown: boolean;
}

/** No wait, no indicator. */
export const IDLE: Loading = { since: null, shown: false };

/** The state after a frame at `time` (milliseconds), where the player `waiting` or not. */
export function loading(state: Loading, waiting: boolean, time: number): Loading {
  if (!waiting) return IDLE;
  const since = state.since ?? time;
  return { since, shown: time - since >= DELAY };
}
