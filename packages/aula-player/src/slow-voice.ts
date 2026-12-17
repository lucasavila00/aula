// The notice of a voice that is too slow on this device. The player adds up the seconds that it
// waits for the speech of a chapter (the wait `speak` of playback.ts) while the viewer plays and
// the page is visible. A pause, a hidden page and a wait for a drawing, a download or the music do
// not count. The total is kept for each video id for this page load: it adds up over holds, seeks
// and chapters. When the total of a video gets to `LIMIT` seconds, the notice shows one time.

import type { State } from "./playback.ts";

/** The seconds of wait for speech in one video before the notice shows. */
const LIMIT = 30;

/** The state of the detector. */
export interface Watch {
  /** The seconds of wait for speech of each video id. */
  waited: ReadonlyMap<string, number>;
  /** The wait that counts now: its video id and the time of its start. Null: none. */
  since: { video: string; now: number } | null | undefined;
  /** True while the page is hidden. */
  hidden: boolean;
}

/** No wait, and the page visible. */
export const WATCH: Watch = { waited: new Map(), since: null, hidden: false };

/** What the detector sees, at the time `now` of the player's clock, in seconds: the state of the
 * player after a step of video `video`, or a change of the visibility of the page. */
export type Seen =
  | { type: "step"; video: string; state: State; now: number }
  | { type: "visible"; visible: boolean; now: number };

/** The state after `seen`, and the id of the video whose total got to `LIMIT` with it (else null). */
export function watch(state: Watch, seen: Seen): { state: Watch; slow: string | null | undefined } {
  const waited = new Map(state.waited);
  let slow: string | null | undefined = null;
  if (state.since != null) {
    const { video, now } = state.since;
    const before = waited.get(video) ?? 0;
    const after = before + seen.now - now;
    waited.set(video, after);
    if (before < LIMIT && after >= LIMIT) slow = video;
  }
  const hidden = seen.type === "visible" ? !seen.visible : state.hidden;
  const counts = seen.type === "step" && !hidden && seen.state.kind === "waiting" && seen.state.wait.kind === "speak";
  const since = counts ? { video: seen.video, now: seen.now } : null;
  return { state: { waited, since, hidden }, slow };
}
