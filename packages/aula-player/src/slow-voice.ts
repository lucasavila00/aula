// The notice of a voice that is too slow on this device (#1394). It shows only when four measured
// facts are true together at one hold. If one fact is missing, nothing shows: the rule can miss a
// slow voice, and it does not show for another cause.
//
// 1. The hold came during play, after `LEAD` seconds or more of play with no break.
// 2. The hold waits for the speech of a chapter (the wait `speak`), and not for a drawing, a
//    download, the music or the start of a voice.
// 3. The workers measured that the voice makes speech slower than playback uses it.
// 4. The workers measured that aula-voice makes the same cues fast enough to have had that chapter
//    ready.
//
// The detector uses no timer and no network time. It reads the work times that the narrator
// workers measure (`BuildState.pace`) and the states of `next(state, event)` (playback.ts).
//
// The run is the play that runs now with no break. It starts at each start of play, and at a
// `choose`, `seek`, `chapter`, `voice` or `speed` that plays on. It ends when play stops, when the
// browser stops the audio clock (`held`), at each change of the visibility of the page, and when
// the ready part gets shorter (an edit, a change of the pauses or the mix: the hold after it is
// not from the voice). A break also moves `floor`: only the measures after it count.

import type { Voice } from "@beff/aula";
import type { VoicePace, TimelineChapter } from "aula-site";
import { MEASURES } from "aula-project";
import { VOICES } from "aula-voice";

import type { Event, State } from "./playback.ts";

/** The slowest measures that the test drops: a Phonon voice has 2 workers at most, so a GC pause, a
 * sleep or a break is inside 2 cues at most. To drop the slowest can only make the voice look
 * faster. */
const DROPPED = 2;

/** The voice is slow when its workers make speech under 1 / `SLOW` (80 %) of what play uses at the
 * speed: a voice near real time gets no notice. */
const SLOW = 1.25;

/** The seconds of play with no break before a hold that counts: the lead of the build
 * (`FILL_SECONDS` of aula-project's videos.ts). It also rejects the hold after the title card and
 * the hold just after a seek. */
const LEAD = 20;

/** In the lead, aula-voice on one worker had to speak what the run played and the chapter that
 * blocks (speech is never longer than its chapter). It is slow too unless that work is at most
 * 1 / `REFERENCE` of the lead: the rest is for the drawings and the mixes. */
const REFERENCE = 4;

/** The state of the detector. */
export interface Watch {
  /** The play that runs now with no break: the audio time and the position of its start, and the
   * end of the ready part at the last step. Null: no play, or a break ended it. */
  run: { now: number; at: number; end: number } | null | undefined;
  /** The id of the newest measure at the last break. Only later measures count. */
  floor: number;
  /** True while the page is hidden. */
  hidden: boolean;
}

/** No run, and the page visible. */
export const WATCH: Watch = { run: null, floor: 0, hidden: false };

/** What the player knows at a step: the audio time, the position, the speed, the timeline, the
 * ready part, the voice of the build and its pace. */
export interface Known {
  now: number;
  played: number;
  speed: number;
  chapters: readonly TimelineChapter[];
  duration: number;
  ready(from: number): number;
  voice: Voice | null | undefined;
  pace: VoicePace | null | undefined;
}

export type Seen =
  /** One call of `next`: the state before, the event, the state after. */
  | { type: "step"; before: State; event: Event; after: State; known: Known }
  /** The page became visible or hidden. */
  | { type: "visible"; visible: boolean; pace: VoicePace | null | undefined };

/** The events that start a new run while play goes on. */
const RESTARTS: ReadonlySet<Event["type"]> = new Set(["choose", "seek", "chapter", "voice", "speed"]);

/** The id of the newest measure of `pace`: 0 with none. */
const newest = (pace: VoicePace | null | undefined): number => Math.max(0, ...(pace?.cues ?? []).map((cue) => cue.id));

/** The length of chapter `index` on the timeline. */
const lengthOf = (chapters: readonly TimelineChapter[], duration: number, index: number): number =>
  (chapters[index + 1]?.start ?? duration) - (chapters[index]?.start ?? duration);

/** The voice that is too slow, when the hold `after` proves it; else null. */
function slowAt(state: Watch, after: Extract<State, { kind: "waiting" }>, known: Known): Voice | null | undefined {
  const { run } = state;
  if (run == null || state.hidden) return null;
  if (after.wait.kind !== "speak") return null;
  const { voice, pace } = known;
  if (voice == null || VOICES[voice].provider === "aula") return null;
  if (pace == null || pace.cues.length !== MEASURES || !pace.cues.every((cue) => cue.id > state.floor)) return null;
  const lead = known.now - run.now;
  if (lead < LEAD) return null;
  // The voice is slow: its workers make speech slower than play uses it, without the slowest cues.
  const kept = pace.cues.toSorted((a, b) => a.work / a.seconds - b.work / b.seconds).slice(0, MEASURES - DROPPED);
  const work = kept.reduce((sum, cue) => sum + cue.work, 0);
  const seconds = kept.reduce((sum, cue) => sum + cue.seconds, 0);
  if (known.speed * work < SLOW * pace.workers * seconds) return null;
  // aula-voice is fast enough: on one worker it would have had the chapter that blocks.
  const reference = Math.max(...pace.cues.map((cue) => cue.reference.work / cue.reference.seconds));
  const played = after.at - run.at;
  const length = lengthOf(known.chapters, known.duration, after.wait.chapter);
  if (REFERENCE * reference * (played + length) > lead) return null;
  return voice;
}

/** The state after `seen`, and the voice that is too slow when `seen` is a hold that proves it. */
export function watch(state: Watch, seen: Seen): { state: Watch; slow: Voice | null | undefined } {
  if (seen.type === "visible")
    return { state: { run: null, floor: newest(seen.pace), hidden: !seen.visible }, slow: null };
  const { before, event, after, known } = seen;
  // The browser stopped the audio clock (a call, a sleep, a suspended tab): a break.
  if (after.kind === "held") return { state: { ...state, run: null, floor: newest(known.pace) }, slow: null };
  if (after.kind === "playing") {
    if (before.kind !== "playing" || RESTARTS.has(event.type)) {
      const run = state.hidden ? null : { now: known.now, at: after.at, end: known.ready(after.at) };
      return { state: { ...state, run }, slow: null };
    }
    const { run } = state;
    if (run == null) return { state, slow: null };
    if (event.type === "shift")
      return { state: { ...state, run: { ...run, at: run.at + event.by, end: run.end + event.by } }, slow: null };
    const end = known.ready(known.played);
    // Something took ready sound away: the next hold is not from the voice.
    return { state: { ...state, run: end < run.end ? null : { ...run, end } }, slow: null };
  }
  const hold =
    before.kind === "playing" && after.kind === "waiting" && (event.type === "frame" || event.type === "stalled");
  return { state: { ...state, run: null }, slow: hold ? slowAt(state, after, known) : null };
}
