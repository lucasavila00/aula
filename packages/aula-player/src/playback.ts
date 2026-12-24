// The state of the player (#772): one state, and one pure function that changes it.
//
// The player (player.ts) sends each event here: a click (choose, play, pause, toggle, seek, a
// chapter), a new state of the build, a change of the audio clock and each animation frame.
// `next(state, event)` gives the new state. It is the only place that changes the state. It has
// no DOM and no audio: each event carries the facts that it needs (`Facts`: the audio time, the
// audio clock, the timeline and the ready part).
//
// The effects (play or pause the sound, tell the build where the position is, start the audio
// clock) follow a change of state, in player.ts. The build gets the place after each seek, when the
// position goes into another chapter, and one time for each second of play (`FOLLOW`): it makes the
// video in a window of seconds after the position. A paused player sends nothing. The sound and its clock are in an audio worklet
// (worklet.ts): it plays from a position, it pauses, and it stalls at the end of the ready part. The page shows what `moment` gives: the play
// button, the time, the caption and the loading indicator come only from the state.
//
// The states:
//
// - `idle`: no video is chosen.
// - `paused`: the viewer does not want playback.
// - `loading`: the viewer wants playback, and the files that the video needs before its first
//   sound are not all loaded (`Facts.stems`): the stems of its music.
// - `waiting`: the viewer wants playback, the audio clock runs, and the ready part after the
//   position is too short to play (no build yet, a chapter with no drawing, or a cue with no
//   sound): shorter than `BUFFER`.
//
// A state that waits (`loading` and `waiting`) has the reason of its wait (`WaitReason`): the step that
// the player waits for, with its progress when the player knows it. The page shows the loading
// indicator with that reason when the wait is longer than `DELAY`.
// - `held`: the viewer wants playback, and the browser holds the audio clock (a page in the
//   background, or no click yet). A click or the browser starts the clock again.
// - `failed`: the viewer wants playback, the build failed, and what is ready is too short.
// - `playing`: the sound plays from video second `at`; the position is the position of the
//   sound (`Facts.played`).
// - `ended`: playback came to the end of the video.
//
// Playback starts, and starts again after a seek or a hold, when `BUFFER` seconds after the
// position are ready (or the rest of the video, when less is left). While it plays, it holds when
// less than `BUFFER` seconds after the position are ready (#1022): a slow narrator or a chapter
// that is not drawn yet. The hold is the state `waiting`, with the indicator and its reason. The
// sound falls to 0 in `FADE` (worklet.ts) where it plays, before the ready part ends, so it never
// plays up to a gap. Ready means that the worklet has the samples: the audio of the chapters that
// the page sent and the limit (feed.ts). If the page's thread stops for longer than the ready part
// (a hold could not come), the sound still stalls at the end of the ready part, with its fade, and
// it waits.

import type { TimelineChapter } from "aula-project";
import { chapterAt } from "./timeline.ts";

/** Seconds of ready sound after the position: playback starts, or starts again after a seek or a
 * hold, when this many are ready, and it holds when fewer are ready (#1022). */
export const BUFFER = 2;
/** Seconds of a wait before the page shows the loading indicator: a chapter that is almost ready
 * does not make it flash. */
export const DELAY = 0.15;

/** The build gets the place again when the position is this many seconds away from the place that
 * it got last. */
const FOLLOW = 1;

/** The place that the player gave to the build last: video second `at`, in chapter `chapter`. The
 * build makes the video in a window after it. A new object is a new message to the build. */
interface Asked {
  at: number;
  chapter: number;
}

/** `done` of `total` parts of a step. */
export interface Progress {
  done: number;
  total: number;
}

/** The step that a wait is for: the first one that blocks the sound.
 *
 * - `build`: the build has no timeline yet (it loads the project).
 * - `voice`: the page loads the files of the voice named `name` (a voice that is not aula-voice):
 *   `received` of `total` bytes.
 * - `start`: the files of the voice named `name` are here, and a worker starts it: it loads the runtime and the
 *   model, and makes the first answer.
 * - `music`: the stems of the music load.
 * - `speak`: chapter `chapter` has no drawing, and the narrator makes the speech of its cues,
 *   which the drawing needs for their clocks (a voice whose clock is its speech: Phonon): `done`
 *   of `total` cues.
 * - `draw`: chapter `chapter` has no drawing (the engine draws it).
 * - `sound`: chapter `chapter` is drawn, and the build mixes its sound, or loads the file of its sound (a prebuilt
 *   voice), or changes the sound to the speed.
 * - `speech`: the narrator makes the speech of the cues that playback needs: `done` of `total`
 *   sentences. */
export type WaitReason =
  | { kind: "build" }
  | { kind: "voice"; name: string; received: number; total: number }
  | { kind: "start"; name: string }
  | ({ kind: "music" } & Progress)
  | ({ kind: "speak"; chapter: number } & Progress)
  | { kind: "draw"; chapter: number }
  | { kind: "sound"; chapter: number }
  | ({ kind: "speech" } & Progress);

/** The state of the player. `at` is the position in video seconds. `sounded` is true after the
 * first sound of the chosen video. */
export type State =
  | { kind: "idle" }
  | { kind: "paused"; at: number; asked: Asked; sounded: boolean }
  /** `since`: the audio time when the wait started. `wait`: what it waits for now. */
  | { kind: "loading"; at: number; asked: Asked; sounded: boolean; since: number; wait: WaitReason }
  | { kind: "waiting"; at: number; asked: Asked; sounded: boolean; since: number; wait: WaitReason }
  | { kind: "held"; at: number; asked: Asked; sounded: boolean }
  | { kind: "failed"; at: number; asked: Asked; sounded: boolean }
  /** The sound plays from video second `at`. */
  | { kind: "playing"; at: number; asked: Asked }
  | { kind: "ended"; at: number; asked: Asked };

/** No video. */
export const IDLE: State = { kind: "idle" };

/** What an event knows of the world: the audio clock and the build's video. */
export interface Facts {
  /** The audio time now. */
  now: number;
  /** The position of the sound now, in video seconds: the position of a state that plays. */
  played: number;
  /** True when the audio clock runs. */
  clock: boolean;
  chapters: readonly TimelineChapter[];
  duration: number;
  /** True when the last chapter of the video is drawn: the video can end there. */
  last: boolean;
  /** True when the build has errors. */
  failed: boolean;
  /** The files that the video needs before its first sound and that are not all loaded: the
   * stems of its music; null when every one is loaded. */
  stems: Progress | null | undefined;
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
  /** A click on a chapter: a seek to its start, and play. */
  | { type: "chapter"; to: number; facts: Facts }
  /** The browser stopped or started the audio clock (`facts.clock`). */
  | { type: "clock"; facts: Facts }
  /** The timeline moved (a chapter before the position got its length): the position keeps its
   * place in its chapter, `by` seconds later. */
  | { type: "shift"; by: number }
  /** A new state of the build. */
  | { type: "built"; facts: Facts }
  /** The viewer picked another voice: the sound of the old voice stops, and a wanted playback
   * waits at the position for the new voice. */
  | { type: "voice"; facts: Facts }
  /** The viewer picked another speed (#1151): the same, for the sound at the new speed. */
  | { type: "speed"; facts: Facts }
  /** The sound came to the end of the ready part, video second `at`, while it plays: it is 0. */
  | { type: "stalled"; at: number; facts: Facts }
  /** An animation frame. */
  | { type: "frame"; facts: Facts };

/** The states where the viewer wants playback. */
export const wants = (state: State): boolean =>
  state.kind === "loading" ||
  state.kind === "waiting" ||
  state.kind === "held" ||
  state.kind === "failed" ||
  state.kind === "playing";

/** The states where the screen stays on (#931): the viewer wants playback, and it can come. A
 * failed build shows its error: the screen can sleep. */
export const awake = (state: State): boolean => wants(state) && state.kind !== "failed";

/** The position, in video seconds: `played` (the position of the sound) while it plays. */
export const position = (state: State, played: number): number => {
  if (state.kind === "idle") return 0;
  if (state.kind === "playing") return played;
  return state.at;
};

/** A state that wants playback and does not play yet, at `at`: it starts when it can. */
interface Stopped {
  at: number;
  asked: Asked;
  sounded: boolean;
  /** The audio time when a wait before it started. */
  since?: number | null | undefined;
}

/** True when `BUFFER` seconds after video second `at` are ready, or the rest of the video. */
const enough = (at: number, facts: Facts): boolean => {
  const end = facts.ready(at);
  return at < end && end >= Math.min(at + BUFFER, facts.duration);
};

/** The state of a wanted playback from a stop at `stop.at`. It ends at the end of a video that is
 * drawn. It waits for a click while the browser holds the clock, and for the files of the video
 * while they load (a build that failed does not load them: it fails). It starts when `BUFFER`
 * seconds are ready. Else it fails when the build failed, or it waits. */
const settle = (stop: Stopped, facts: Facts): State => {
  const { at, asked, sounded } = stop;
  if (facts.last && at >= facts.duration) return { kind: "ended", at, asked };
  if (!facts.clock) return { kind: "held", at, asked, sounded };
  const since = stop.since ?? facts.now;
  if (facts.stems != null && !facts.failed) return { kind: "loading", at, asked, sounded, since, wait: facts.wait(at) };
  if (enough(at, facts)) return { kind: "playing", at, asked };
  if (facts.failed) return { kind: "failed", at, asked, sounded };
  return { kind: "waiting", at, asked, sounded, since, wait: facts.wait(at) };
};

type Chosen = Exclude<State, { kind: "idle" }>;

/** True after the first sound of the chosen video. */
const sounded = (state: Chosen): boolean => state.kind === "playing" || state.kind === "ended" || state.sounded;

/** The stop of a state that has a video, at `at`. A wait keeps its start. */
const stopAt = (state: Chosen, at: number, asked: Asked): Stopped => ({
  at,
  asked,
  sounded: sounded(state),
  ...(state.kind === "waiting" || state.kind === "loading" ? { since: state.since } : {}),
});

/** The new place of the build when the position moved into another chapter, or `FOLLOW` seconds
 * or more from the place that the build got last. */
const follow = (state: State, facts: Facts): State => {
  if (state.kind === "idle" || facts.chapters.length === 0) return state;
  const at = position(state, facts.played);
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
  return { kind: "held", at: position(after, event.facts.played), asked: after.asked, sounded: sounded(after) };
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
  const played = facts.played;
  switch (event.type) {
    case "play":
      // It plays already: the effect starts the clock, and the sound plays on it.
      if (wants(state)) return state;
      if (state.kind === "ended") return settle({ at: 0, asked: { at: 0, chapter: 0 }, sounded: true }, facts);
      return settle(stopAt(state, state.at, state.asked), facts);
    case "pause":
      // A video that ended stays at its end.
      if (state.kind === "ended" || state.kind === "paused") return state;
      return { kind: "paused", at: position(state, played), asked: state.asked, sounded: sounded(state) };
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
      if (!facts.clock)
        return { kind: "held", at: position(state, played), asked: state.asked, sounded: sounded(state) };
      return state.kind === "playing" ? state : settle(stopAt(state, state.at, state.asked), facts);
    case "voice":
    case "speed":
      if (!wants(state)) return state;
      return settle(stopAt(state, position(state, played), state.asked), facts);
    case "built":
      // The sound plays on: the worklet takes the new audio, and it stalls if the ready part ends.
      if (state.kind === "playing") return state;
      return wants(state) ? settle(stopAt(state, state.at, state.asked), facts) : state;
    case "stalled":
      // A late cue: the sound stalled at the end of the ready part, and the picture holds. It
      // starts again by the rule of a start. When the ready part already goes on past the stall,
      // the page sent the new limit while the stall was on its way: the processor plays on by
      // itself, and a stop here would make a gap.
      if (state.kind !== "playing" || event.facts.ready(event.at) > event.at) return state;
      return settle(stopAt(state, event.at, state.asked), facts);
    case "frame":
      break;
  }
  // An animation frame. Playback holds at the position when fewer than `BUFFER` seconds after it
  // are ready, and it waits there for them.
  if (state.kind === "playing") {
    if (!enough(played, facts)) return settle(stopAt(state, played, state.asked), facts);
    return follow(state, facts);
  }
  return follow(wants(state) ? settle(stopAt(state, state.at, state.asked), facts) : state, facts);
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
  /** What the player waits for while `waiting`; else null. The indicator names it. */
  wait: WaitReason | null | undefined;
  /** True while playback waits on a build that failed (the state `failed`): the indicator shows
   * the error in place of a wait. */
  failed: boolean;
  /** True while the sound clock runs: a clip of an `embed` item plays. */
  running: boolean;
}

/** What the page shows of `state` at audio time `now`. */
export function shown(state: State, now: number): Look {
  const running = state.kind === "playing";
  const none = { waiting: false, loading: false, wait: null, failed: false, running };
  if (state.kind === "idle" || state.kind === "paused") return { playback: "paused", ...none };
  if (state.kind === "ended") return { playback: "ended", ...none };
  if (state.kind === "playing") return { playback: "playing", ...none };
  const playback = state.sounded ? "playing" : "starting";
  if (state.kind === "held") return { playback, ...none };
  if (state.kind === "failed") return { playback, ...none, failed: true };
  const loading = now - state.since >= DELAY - 1e-9;
  return { playback, waiting: true, loading, wait: state.wait, failed: false, running };
}
