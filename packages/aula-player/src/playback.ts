// The state of the player (#772): one state, and one pure function that changes it.
//
// The player (player.ts) sends each event here: a click (choose, play, pause, toggle, seek, a
// chapter), a new state of the video, a change of the audio clock, and the place of the sound, which
// the output tells about four times a second while it plays. An animation frame is no event: it only draws the state, so a
// hidden tab, which has no animation frames, plays by the same rules.
// `next(state, event)` gives the new state. It is the only place that changes the state. It has
// no DOM and no audio: each event carries the facts that it needs (`Facts`: the audio time, the
// audio clock, the timeline and the ready part).
//
// The effects (play or pause the sound, tell the paint worker where the position is, start the audio
// clock) follow a change of state, in player.ts. The worker gets the place after each seek, when the
// position goes into another chapter, and one time for each second of play (`FOLLOW`): it loads the files and makes the sound
// in a window of seconds after the position. A paused player sends nothing. The sound output of @beff/aula-voice
// has the sound and its clock: it plays from a position, it pauses, and it stalls at the end of the ready part. The page shows what `moment` gives: the play
// button, the time, the caption and the loading indicator come only from the state.
//
// The states:
//
// - `idle`: no video is chosen.
// - `paused`: the viewer does not want playback.
// - `waiting`: the viewer wants playback, the audio clock runs, and the ready part after the
//   position is too short to play (no timeline yet, a chapter whose scene is not loaded, or sound that is not made):
//   shorter than `BUFFER`. It has the reason of its wait (`WaitReason`). The page shows the loading
//   indicator with that reason when the wait is longer than `DELAY`.
// - `held`: the viewer wants playback, and the browser does not let the page play (no click yet). A click starts it. The page shows the
//   large play button: the video stands still, so it must not look as if it plays.
// - `playing`: the sound plays from video second `at`; the position is the position of the
//   sound (`Facts.played`).
// - `ended`: playback came to the end of the video.
//
// Before the first sound of the video, a paused player shows the large play button too, over the thumbnail of
// the video (#3326). The thumbnail stays until the sound starts, so no empty picture shows between them, or until
// the viewer seeks: then the picture of that place shows.
//
// Playback starts, and starts again after a seek or a hold, when `BUFFER` seconds after the
// position are ready (or the rest of the video, when less is left). While it plays, it holds when
// less than `BUFFER` seconds after the position are ready (#1022): a slow voice or a slow
// network. The hold is the state `waiting`, with the indicator and its reason. The
// sound stops before the ready part ends. Ready means that the output has the samples: the sound that
// the page sent and the limit (feed.ts). If the page's thread stops for longer than the ready part
// (a hold could not come), the sound still stalls at the end of the ready part, and
// it waits.

import type { TimelineChapter } from "./saved/state.ts";
import { chapterAt } from "./timeline.ts";

/** Seconds of ready sound after the position, as the viewer hears them: playback starts, or starts again after a seek or
 * a hold, when this many are ready, and it holds when fewer are ready (#1022). At speed `k` they are `k` times as many
 * video seconds: a late piece has the same time to come at each speed. */
export const BUFFER = 2;
/** Seconds of a wait before the page shows the loading indicator: a chapter that is almost ready
 * does not make it flash. */
export const DELAY = 0.15;

/** The paint worker gets the place again when the position is this many seconds away from the place that
 * it got last. */
const FOLLOW = 1;

/** The place that the player gave to the paint worker last: video second `at`, in chapter `chapter`. A new object is a
 * new message to the worker. */
interface Asked {
  at: number;
  chapter: number;
}

/** The step that a wait is for: the first one that blocks the sound.
 *
 * - `video`: the times of the video load: it has no timeline yet.
 * - `picture`: the scene and the pictures of chapter `chapter` load.
 * - `sound`: the sound of chapter `chapter` loads, or the voice speaks it. */
export type WaitReason = { kind: "video" } | { kind: "picture"; chapter: number } | { kind: "sound"; chapter: number };

/** What the viewer got of the chosen video until now:
 *
 * - `nothing`: no sound, and no seek. The page shows the thumbnail of the video.
 * - `picture`: no sound, but the viewer went to a place in it. The page shows the picture there.
 * - `sound`: its sound played. */
type Seen = "nothing" | "picture" | "sound";

/** The state of the player. `at` is the position in video seconds. */
export type State =
  | { kind: "idle" }
  | { kind: "paused"; at: number; asked: Asked; seen: Seen }
  /** `since`: the audio time when the wait started. `wait`: what it waits for now. */
  | { kind: "waiting"; at: number; asked: Asked; seen: Seen; since: number; wait: WaitReason }
  | { kind: "held"; at: number; asked: Asked; seen: Seen }
  /** The sound plays from video second `at`. */
  | { kind: "playing"; at: number; asked: Asked }
  | { kind: "ended"; at: number; asked: Asked };

/** No video. */
export const IDLE: State = { kind: "idle" };

/** What an event knows of the world: the audio clock and the video. */
export interface Facts {
  /** The audio time now. */
  now: number;
  /** The position of the sound now, in video seconds: the position of a state that plays. */
  played: number;
  /** True when the audio clock runs. */
  clock: boolean;
  chapters: readonly TimelineChapter[];
  duration: number;
  /** The speed of the player. */
  speed: number;
  /** True when the scene of the last chapter is loaded: the video can end there. */
  last: boolean;
  /** Where the ready part from video second `from` ends (player.ts: `readyEnd`). */
  ready(from: number): number;
  /** What a wait at video second `at` waits for: the first step that blocks the sound there
   * (player.ts: `waitAt`). */
  wait(at: number): WaitReason;
}

export type Event =
  /** The viewer chooses a video: it plays, or it stays paused at 0:00. */
  | { type: "choose"; play: boolean; facts: Facts }
  | { type: "play"; facts: Facts }
  | { type: "pause"; facts: Facts }
  /** A click on the play button or on the picture. */
  | { type: "toggle"; facts: Facts }
  | { type: "seek"; to: number; facts: Facts }
  /** The times of the video came: it goes to the start that its link asks for. */
  | { type: "start"; to: number; facts: Facts }
  /** A click on a chapter: a seek to its start, and play. */
  | { type: "chapter"; to: number; facts: Facts }
  /** The browser stopped or started the audio clock (`facts.clock`). */
  | { type: "clock"; facts: Facts }
  /** The timeline moved (another voice): the position keeps its
   * place in its chapter, `by` seconds later. */
  | { type: "shift"; by: number }
  /** A new state of the video. */
  | { type: "changed"; facts: Facts }
  /** The viewer picked another voice: the sound of the old voice stops, and a wanted playback
   * waits at the position for the new voice. */
  | { type: "voice"; facts: Facts }
  /** The viewer picked another speed (#1151): the same, for the sound at the new speed. */
  | { type: "speed"; facts: Facts }
  /** The sound came to the end of the ready part, video second `at`, while it plays: it is 0. */
  | { type: "stalled"; at: number; facts: Facts }
  /** The sound plays, and told its place. */
  | { type: "moved"; facts: Facts };

/** The states where the viewer wants playback. */
export const wants = (state: State): boolean =>
  state.kind === "waiting" || state.kind === "held" || state.kind === "playing";

/** The position, in video seconds: `played` (the position of the sound) while it plays. */
export const positionOf = (state: State, played: number): number => {
  if (state.kind === "idle") return 0;
  if (state.kind === "playing") return played;
  return state.at;
};

/** A state that wants playback and does not play yet, at `at`: it starts when it can. */
interface Stopped {
  at: number;
  asked: Asked;
  seen: Seen;
  /** The audio time when a wait before it started. */
  since?: number | null | undefined;
}

/** True when `BUFFER` seconds of sound after video second `at` are ready, or the rest of the video. */
const enough = (at: number, facts: Facts): boolean => {
  const end = facts.ready(at);
  return at < end && end >= Math.min(at + BUFFER * facts.speed, facts.duration);
};

/** The state of a wanted playback from a stop at `stop.at`. It ends at the end of the
 * video. It waits for a click while the browser holds the clock. It starts when `BUFFER` seconds are ready. Else it
 * waits. */
const settle = (stop: Stopped, facts: Facts): Chosen => {
  const { at, asked, seen } = stop;
  if (facts.last && at >= facts.duration) return { kind: "ended", at, asked };
  if (!facts.clock) return { kind: "held", at, asked, seen };
  if (enough(at, facts)) return { kind: "playing", at, asked };
  return { kind: "waiting", at, asked, seen, since: stop.since ?? facts.now, wait: facts.wait(at) };
};

type Chosen = Exclude<State, { kind: "idle" }>;

/** What the viewer got of the chosen video until `state`. */
const seenOf = (state: Chosen): Seen => (state.kind === "playing" || state.kind === "ended" ? "sound" : state.seen);

/** True while the page shows the thumbnail in place of the picture at the position. */
export const showsThumbnail = (state: State): boolean => state.kind !== "idle" && seenOf(state) === "nothing";

/** The stop of a state that has a video, at `at`. A wait keeps its start. */
const stopAt = (state: Chosen, at: number, asked: Asked): Stopped => ({
  at,
  asked,
  seen: seenOf(state),
  ...(state.kind === "waiting" ? { since: state.since } : {}),
});

/** The new place of the paint worker when the position `at` of `state` moved into another chapter, or `FOLLOW` seconds
 * or more from the place that the worker got last. */
const follow = (state: Chosen, at: number, facts: Facts): State => {
  if (facts.chapters.length === 0) return state;
  const chapter = chapterAt(facts.chapters, at);
  if (chapter === state.asked.chapter && Math.abs(at - state.asked.at) < FOLLOW) return state;
  return { ...state, asked: { at, chapter } };
};

/** The state after `event`. While the browser holds the clock, a wanted playback is `held`, also
 * when the event that says it is not the change of the clock. */
export function next(state: State, event: Event): State {
  const after = step(state, event);
  if (event.type === "shift" || event.facts.clock || after.kind === "held" || !wants(after)) return after;
  if (after.kind === "idle" || after.kind === "paused" || after.kind === "ended") return after;
  return { kind: "held", at: positionOf(after, event.facts.played), asked: after.asked, seen: seenOf(after) };
}

/** The state after `event`, from the event alone. */
function step(state: State, event: Event): State {
  if (event.type === "choose") {
    const facts = event.facts;
    const asked = { at: 0, chapter: 0 };
    return event.play
      ? settle({ at: 0, asked, seen: "nothing" }, facts)
      : { kind: "paused", at: 0, asked, seen: "nothing" };
  }
  if (state.kind === "idle") return state;
  if (event.type === "shift") return { ...state, at: state.at + event.by };
  const facts = event.facts;
  const played = facts.played;
  switch (event.type) {
    case "play":
      // It plays already: the effect starts the clock, and the sound plays on it.
      if (wants(state)) return state;
      if (state.kind === "ended") return settle({ at: 0, asked: { at: 0, chapter: 0 }, seen: "sound" }, facts);
      return settle(stopAt(state, state.at, state.asked), facts);
    case "pause":
      // A video that ended stays at its end.
      if (state.kind === "ended" || state.kind === "paused") return state;
      return { kind: "paused", at: positionOf(state, played), asked: state.asked, seen: seenOf(state) };
    case "toggle":
      // While the browser holds the clock, a click starts it again: it does not pause.
      return next(state, { type: wants(state) && facts.clock ? "pause" : "play", facts });
    case "seek":
    case "start":
    case "chapter": {
      const at = Math.min(Math.max(event.to, 0), facts.duration);
      const asked = { at, chapter: chapterAt(facts.chapters, at) };
      const stop = stopAt(state, at, asked);
      if (event.type !== "start" && stop.seen === "nothing") stop.seen = "picture";
      // A seek starts again: it waits for the buffer after the new position.
      if (wants(state) || event.type === "chapter") return settle(stop, facts);
      return { kind: "paused", at, asked, seen: stop.seen };
    }
    case "clock":
      if (!wants(state)) return state;
      // The clock stopped: playback freezes at the position, until the clock runs.
      if (!facts.clock) return { kind: "held", at: positionOf(state, played), asked: state.asked, seen: seenOf(state) };
      return state.kind === "playing" ? state : settle(stopAt(state, state.at, state.asked), facts);
    case "voice":
    case "speed":
      if (!wants(state)) return state;
      return settle(stopAt(state, positionOf(state, played), state.asked), facts);
    case "stalled":
      // Late sound: it stalled at the end of the ready part, and the picture holds. It
      // starts again by the rule of a start. When the ready part already goes on past the stall,
      // the page sent the new limit while the stall was on its way: the processor plays on by
      // itself, and a stop here would make a gap.
      if (state.kind !== "playing" || event.facts.ready(event.at) > event.at) return state;
      return settle(stopAt(state, event.at, state.asked), facts);
    case "changed":
    case "moved":
      break;
  }
  const at = positionOf(state, played);
  // The sound plays on, and the output takes the new sound. Playback holds at the position when fewer than `BUFFER`
  // seconds after it are ready, and it waits there for them.
  if (!wants(state) || (state.kind === "playing" && enough(at, facts))) return follow(state, at, facts);
  // A start plays from `at`: `played` is still the position of the sound before it.
  return follow(settle(stopAt(state, at, state.asked), facts), at, facts);
}

/** What the page shows of the player at one animation frame. */
export interface Look {
  /** `starting`: the viewer wants playback, and the chosen video has played no sound yet. `held`: the
   * viewer wants playback, and the browser holds the sound. */
  playback: "starting" | "playing" | "paused" | "held" | "ended";
  /** What is in the middle of the picture. `start`: the large play button, before the first play and
   * while the browser holds the sound. `controls`: the buttons of touch. Null: none. */
  center: "start" | "controls" | null | undefined;
  /** True while the player waits for the video (the state `waiting`). */
  waiting: boolean;
  /** True when the page shows the loading indicator: a wait longer than `DELAY`. */
  loading: boolean;
  /** What the player waits for while `waiting`; else null. The indicator names it. */
  wait: WaitReason | null | undefined;
  /** True while the sound clock runs: a clip of an `embed` item plays. */
  running: boolean;
}

/** What the page shows of `state` at audio time `now`. */
export function shown(state: State, now: number): Look {
  const running = state.kind === "playing";
  const none = { waiting: false, loading: false, wait: null, running };
  if (state.kind === "idle") return { playback: "paused", center: null, ...none };
  const sounded = seenOf(state) === "sound";
  if (state.kind === "paused") return { playback: "paused", center: sounded ? "controls" : "start", ...none };
  if (state.kind === "held") return { playback: "held", center: "start", ...none };
  if (state.kind === "ended") return { playback: "ended", center: "controls", ...none };
  if (state.kind === "playing") return { playback: "playing", center: "controls", ...none };
  const loading = now - state.since >= DELAY - 1e-9;
  const wait = { waiting: true, loading, wait: state.wait, running };
  return sounded
    ? { playback: "playing", center: "controls", ...wait }
    : { playback: "starting", center: null, ...wait };
}
