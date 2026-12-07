// The state of the player (#772): one state, and one pure function that changes it.
//
// The player (player.ts) sends each event here: a click (choose, play, pause, toggle, seek, a
// chapter), a new state of the build, a change of the audio clock and each animation frame.
// `next(state, event)` gives the new state. It is the only place that changes the state. It has
// no DOM and no audio: each event carries the facts that it needs (`Facts`: the audio time, the
// audio clock, the timeline and the ready part).
//
// The effects (schedule the sound, stop it, tell the build where the position is, start the audio
// clock) follow a change of state, in player.ts. The page shows what `moment` gives: the play
// button, the time, the caption and the loading indicator come only from the state.
//
// The states:
//
// - `idle`: no video is chosen.
// - `paused`: the viewer does not want playback.
// - `loading`: the viewer wants playback, and the files that the video needs before its first
//   sound are not all loaded (`Facts.assets`): the stems of its music. The page shows the loading
//   indicator after `DELAY`, with "Loading music…".
// - `waiting`: the viewer wants playback, the audio clock runs, and the ready part after the
//   position is too short to start (a chapter with no drawing, or a cue with no sound). The page
//   shows the loading indicator when the wait is longer than `DELAY`.
// - `held`: the viewer wants playback, and the browser holds the audio clock (a page in the
//   background, or no click yet). A click or the browser starts the clock again.
// - `failed`: the viewer wants playback, the build failed, and what is ready is too short.
// - `playing`: the sound clock runs: video second `at` is at audio time `start`.
// - `ended`: playback came to the end of the video.
//
// Playback starts, and starts again after a seek, when `BUFFER` seconds after the position are
// ready (or the rest of the video, when less is left). After that it does not wait: if a cue is
// late, the clock stops at the end of the ready part, and it waits.

import type { TimelineChapter } from "@beff/aula-project";
import { chapterAt } from "./timeline.ts";

/** Seconds between scheduling and the first sample, so no cue starts late: the audio thread
 * takes the new sources before their time, also when the page's thread is a little late. */
export const LEAD = 0.1;
/** Seconds of the rise of a voice at its start and of its fall at its stop: no click. */
export const FADE = 0.01;
/** Seconds of the cross-fade when an edit replaces or moves a sound that plays. */
export const CROSS = 0.05;
/** Playback starts, or starts again after a seek, when this many seconds are ready after the
 * position. */
export const BUFFER = 1;
/** Seconds of a wait before the page shows the loading indicator: a chapter that is almost ready
 * does not make it flash. */
export const DELAY = 0.15;

/** The place that the player gave to the build last: video second `at`, in chapter `chapter`. The
 * build keeps that chapter and the next one. A new object is a new message to the build. */
interface Asked {
  at: number;
  chapter: number;
}

/** The state of the player. `at` is the position in video seconds. `sounded` is true after the
 * first sound of the chosen video. */
export type State =
  | { kind: "idle" }
  | { kind: "paused"; at: number; asked: Asked; sounded: boolean }
  /** `since`: the audio time when the wait started. */
  | { kind: "loading"; at: number; asked: Asked; sounded: boolean; since: number }
  | { kind: "waiting"; at: number; asked: Asked; sounded: boolean; since: number }
  | { kind: "held"; at: number; asked: Asked; sounded: boolean }
  | { kind: "failed"; at: number; asked: Asked; sounded: boolean }
  /** Video second `at` plays at audio time `start`. Each new voice rises in `fade` seconds, and
   * the voices of the state before fall in `fade` seconds. `run` changes at each new start of the
   * sound while it plays (an edit that changes a scheduled sound). */
  | { kind: "playing"; at: number; asked: Asked; start: number; fade: number; run: number }
  | { kind: "ended"; at: number; asked: Asked };

/** No video. */
export const IDLE: State = { kind: "idle" };

/** What an event knows of the world: the audio clock and the build's video. */
export interface Facts {
  /** The audio time now. */
  now: number;
  /** True when the audio clock runs. */
  clock: boolean;
  chapters: readonly TimelineChapter[];
  duration: number;
  /** True when the last chapter of the video is drawn. */
  last: boolean;
  /** True when the build has errors. */
  failed: boolean;
  /** True when every file that the video needs before its first sound is loaded: the stems of its
   * music. */
  assets: boolean;
  /** Where the ready part from video second `from` ends (player.ts: `readyEnd`). */
  ready(from: number): number;
}

export type Event =
  /** The viewer chooses a video: it plays, or it stays paused at 0:00. */
  | { type: "choose"; play: boolean; facts: Facts }
  | { type: "play"; facts: Facts }
  | { type: "pause"; facts: Facts }
  /** A click on the play button or on the picture. */
  | { type: "toggle"; facts: Facts }
  | { type: "seek"; to: number; facts: Facts }
  /** A click on a chapter: a seek to its start, and play. */
  | { type: "chapter"; to: number; facts: Facts }
  /** The browser stopped or started the audio clock (`facts.clock`). */
  | { type: "clock"; facts: Facts }
  /** The timeline moved (a chapter before the position got its length): the position keeps its
   * place in its chapter, `by` seconds later. */
  | { type: "shift"; by: number }
  /** A new state of the build. `stale`: a scheduled sound changed (a new sound, a new time, or no
   * sound). */
  | { type: "built"; stale: boolean; facts: Facts }
  /** An animation frame. */
  | { type: "frame"; facts: Facts };

/** The states where the viewer wants playback. */
export const wants = (state: State): boolean =>
  state.kind === "loading" ||
  state.kind === "waiting" ||
  state.kind === "held" ||
  state.kind === "failed" ||
  state.kind === "playing";

/** The position at audio time `now`, in video seconds. */
export const position = (state: State, now: number): number => {
  if (state.kind === "idle") return 0;
  if (state.kind === "playing") return state.at + Math.max(0, now - state.start);
  return state.at;
};

/** A state that wants playback and does not play yet, at `at`: it starts when it can. */
interface Stopped {
  at: number;
  asked: Asked;
  sounded: boolean;
  /** The audio time when a wait before it started. */
  since?: number;
}

/** The state of a wanted playback from a stop at `stop.at`. It ends at the end of a video that is
 * drawn. It waits for a click while the browser holds the clock, and for the files of the video
 * while they load (a build that failed does not load them: it fails). It starts when `BUFFER`
 * seconds
 * are ready (only `resume`: when the rest of the ready part is not empty). Else it fails when the
 * build failed, or it waits. */
const settle = (stop: Stopped, facts: Facts, resume = false, run = 0): State => {
  const { at, asked, sounded } = stop;
  if (facts.last && at >= facts.duration) return { kind: "ended", at, asked };
  if (!facts.clock) return { kind: "held", at, asked, sounded };
  const since = stop.since ?? facts.now;
  if (!facts.assets && !facts.failed) return { kind: "loading", at, asked, sounded, since };
  const end = facts.ready(at);
  const enough = resume ? end > at : at < end && end >= Math.min(at + BUFFER, facts.duration);
  if (enough) return { kind: "playing", at, asked, start: facts.now + LEAD, fade: resume ? CROSS : FADE, run };
  if (facts.failed) return { kind: "failed", at, asked, sounded };
  return { kind: "waiting", at, asked, sounded, since };
};

type Chosen = Exclude<State, { kind: "idle" }>;

/** True after the first sound of the chosen video. */
const sounded = (state: Chosen): boolean => state.kind === "playing" || state.kind === "ended" || state.sounded;

/** The stop of a state that has a video, at `at`. A wait keeps its start. */
const stopAt = (state: Chosen, at: number, asked = state.asked): Stopped => ({
  at,
  asked,
  sounded: sounded(state),
  ...(state.kind === "waiting" || state.kind === "loading" ? { since: state.since } : {}),
});

/** The new place of the build when the position moved into another chapter. */
const follow = (state: State, facts: Facts): State => {
  if (state.kind === "idle" || facts.chapters.length === 0) return state;
  const at = position(state, facts.now);
  const chapter = chapterAt(facts.chapters, at);
  return chapter === state.asked.chapter ? state : { ...state, asked: { at, chapter } };
};

/** The state after `event`. While the browser holds the clock, a wanted playback is `held`, also
 * when the event that says it is not the change of the clock. */
export function next(state: State, event: Event): State {
  const after = step(state, event);
  if (event.type === "shift" || event.facts.clock || after.kind === "held" || !wants(after)) return after;
  if (after.kind === "idle" || after.kind === "paused" || after.kind === "ended") return after;
  return { kind: "held", at: position(after, event.facts.now), asked: after.asked, sounded: sounded(after) };
}

/** The state after `event`, from the event alone. */
function step(state: State, event: Event): State {
  if (event.type === "choose") {
    const facts = event.facts;
    const asked = { at: 0, chapter: 0 };
    return event.play
      ? settle({ at: 0, asked, sounded: false }, facts)
      : { kind: "paused", at: 0, asked, sounded: false };
  }
  if (state.kind === "idle") return state;
  if (event.type === "shift") return { ...state, at: state.at + event.by };
  const facts = event.facts;
  const now = facts.now;
  switch (event.type) {
    case "play":
      // It plays already: the effect starts the clock, and the sound scheduled on it plays.
      if (wants(state)) return state;
      if (state.kind === "ended") return settle({ at: 0, asked: { at: 0, chapter: 0 }, sounded: true }, facts);
      return settle(stopAt(state, state.at), facts);
    case "pause":
      // A video that ended stays at its end.
      if (state.kind === "ended" || state.kind === "paused") return state;
      return { kind: "paused", at: position(state, now), asked: state.asked, sounded: sounded(state) };
    case "toggle":
      // While the browser holds the clock, a click starts it again: it does not pause.
      return next(state, { type: wants(state) && facts.clock ? "pause" : "play", facts });
    case "seek":
    case "chapter": {
      const at = Math.min(Math.max(event.to, 0), facts.duration);
      const asked = { at, chapter: chapterAt(facts.chapters, at) };
      const stop = stopAt(state, at, asked);
      // A seek starts again: it waits for the buffer after the new position.
      if (wants(state) || event.type === "chapter") return settle(stop, facts);
      return { kind: "paused", at, asked, sounded: stop.sounded };
    }
    case "clock":
      if (!wants(state)) return state;
      // The clock stopped: playback freezes at the position, until the clock runs.
      if (!facts.clock) return { kind: "held", at: position(state, now), asked: state.asked, sounded: sounded(state) };
      return state.kind === "playing" ? state : settle(stopAt(state, state.at), facts);
    case "built":
      if (state.kind === "playing") {
        // A scheduled sound that changed plays again from the position, with a cross-fade.
        if (!event.stale) return state;
        return settle(stopAt(state, position(state, now)), facts, true, state.run + 1);
      }
      return wants(state) ? settle(stopAt(state, state.at), facts) : state;
    case "frame":
      break;
  }
  // An animation frame.
  if (state.kind === "playing") {
    // A late cue: the clock stops at the end of the ready part, and the picture holds. Earlier
    // chapters may already be gone from the build's window, so the ready part counts from the
    // start of the chapter of the build's place at the earliest.
    const from = Math.max(state.at, facts.chapters[state.asked.chapter]?.start ?? 0);
    const end = facts.ready(from);
    const stopped = position(state, now) >= end ? settle(stopAt(state, end), facts) : state;
    return follow(stopped, facts);
  }
  return follow(wants(state) ? settle(stopAt(state, state.at), facts) : state, facts);
}

/** What the page shows of the player at one animation frame. */
export interface Look {
  /** `starting`: the viewer wants playback, and the chosen video has played no sound yet. */
  playback: "starting" | "playing" | "paused" | "ended";
  /** True while the player waits for the build or for the files of the video (the states
   * `waiting` and `loading`). */
  waiting: boolean;
  /** True when the page shows the loading indicator: a wait longer than `DELAY`. */
  loading: boolean;
  /** True while the wait is for the files of the video (the state `loading`): the stems of its
   * music. The indicator says "Loading music…". */
  music: boolean;
  /** True while the sound clock runs: a clip of an `embed` row plays. */
  running: boolean;
}

/** What the page shows of `state` at audio time `now`. */
export function shown(state: State, now: number): Look {
  const running = state.kind === "playing";
  const none = { waiting: false, loading: false, music: false, running };
  if (state.kind === "idle" || state.kind === "paused") return { playback: "paused", ...none };
  if (state.kind === "ended") return { playback: "ended", ...none };
  if (state.kind === "playing") return { playback: "playing", ...none };
  const playback = state.sounded ? "playing" : "starting";
  if (state.kind === "held" || state.kind === "failed") return { playback, ...none };
  const loading = now - state.since >= DELAY - 1e-9;
  return { playback, waiting: true, loading, music: state.kind === "loading", running };
}
