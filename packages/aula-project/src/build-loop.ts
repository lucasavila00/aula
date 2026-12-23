// The state of the build loop of the web app (#805): one state, and one pure function that
// changes it.
//
// The build of the chosen video (videos.ts, `Build`) sends each event here: a seek, a new setting, a
// halt, the end of a load, of a step or of a speech, a pass that failed, and an error that stopped
// the build. `next(state, event)` gives the new state. It is the only place that changes the
// state. It has no effects: each event carries the facts that it needs (`Facts`: is a step left,
// is a speech in progress).
//
// The effects follow a change of state, in videos.ts: the loop runs while the build is building
// (`loading`, `working` and `settling`), and starts when the state comes into one of them. It runs
// the effect of the state (it loads the project and the script, makes one step, or waits for the
// speeches) and sends its end as an event. Only the loop leaves these states for `idle` or
// `failed`, so one loop at most runs. `building` and the errors in the build's state come only
// from this state.
//
// The states:
//
// - `loading`: the project and the script load. `stale`: a new setting came during the load, so its
//   result is dropped and the load starts again.
// - `working`: a step is in progress, or the loop looks for the next step.
// - `settling`: no step is left, and speeches are in progress. A seek to a window with a step
//   starts the steps again (#805).
// - `idle`: the build is done.
// - `failed`: the code of the repository has errors. The build waits for a new setting.
// - `halted`: the viewer chose another video, or the app stopped. It is final.
//
// `loading`, `working` and `settling` keep the errors of the pass before: the page shows them
// until this pass ends, so a new setting does not make them flash.

import type { Diagnostic } from "aula-engine";

export type Loop =
  | { kind: "loading"; stale: boolean; errors: Diagnostic[] }
  | { kind: "working"; errors: Diagnostic[] }
  | { kind: "settling"; errors: Diagnostic[] }
  | { kind: "idle" }
  | { kind: "failed"; errors: Diagnostic[] }
  | { kind: "halted" };

/** The state of a build that did not start: `refresh` starts it. */
export const IDLE: Loop = { kind: "idle" };

/** What an event knows of the build. */
export interface Facts {
  /** True when a step can start now: a drawing, or a request to the narrator under the limit of
   * the phase of the build (videos.ts). Else the loop waits for a speech or a seek. */
  step: boolean;
  /** True when a speech is in progress. */
  speaking: boolean;
}

export type LoopEvent =
  /** The viewer moved the position (the build pruned its window before this event), or the player
   * started or stopped to play (a new limit of the requests). */
  | { type: "seek"; facts: Facts }
  /** The setting of the voice, the pauses or the mix changed, or the build starts: the script loads
   * again. */
  | { type: "refresh" }
  /** The viewer chose another video, or the app stopped. */
  | { type: "halt" }
  /** The project and the script loaded. */
  | { type: "loaded" }
  /** A step ended. */
  | { type: "stepped"; facts: Facts }
  /** The wait for the speeches ended: a speech ended, or a seek came. */
  | { type: "spoken"; facts: Facts }
  /** The load or a drawing failed with the diagnostics of the repository's code. */
  | { type: "failed"; errors: Diagnostic[] }
  /** An error that is not a diagnostic stopped the build (it goes up to the app). */
  | { type: "crashed" };

/** True while the build makes something: the loop runs, and `building` in the build's state is
 * true. */
export const building = (loop: Loop): boolean =>
  loop.kind === "loading" || loop.kind === "working" || loop.kind === "settling";

/** No errors: one array, so the same state gives the same errors. */
const NONE: Diagnostic[] = [];

/** The errors that the page shows. */
export const errorsOf = (loop: Loop): Diagnostic[] =>
  loop.kind === "idle" || loop.kind === "halted" ? NONE : loop.errors;

/** The state after the end of a step or of a speech: the next step, the wait for the speeches,
 * or the end of the pass. */
const onward = (facts: Facts, errors: Diagnostic[]): Loop => {
  if (facts.step) return { kind: "working", errors };
  if (facts.speaking) return { kind: "settling", errors };
  return IDLE;
};

/** The state after `event`. An event that does not apply to the state gives the same state. */
export function next(loop: Loop, event: LoopEvent): Loop {
  if (loop.kind === "halted") return loop;
  if (event.type === "halt" || event.type === "crashed") return { kind: "halted" };
  if (event.type === "refresh") {
    // A new setting during a load: the load in progress is dropped when it ends.
    if (loop.kind === "loading") return { ...loop, stale: true };
    return { kind: "loading", stale: false, errors: errorsOf(loop) };
  }
  switch (loop.kind) {
    case "loading":
      if (event.type === "loaded")
        return loop.stale ? { ...loop, stale: false } : { kind: "working", errors: loop.errors };
      if (event.type === "failed")
        return loop.stale ? { ...loop, stale: false } : { kind: "failed", errors: event.errors };
      // A seek changes only the place that the load uses; a step or a speech of the pass before
      // changes nothing.
      return loop;
    case "working":
      if (event.type === "stepped") return onward(event.facts, loop.errors);
      if (event.type === "failed") return { kind: "failed", errors: event.errors };
      // A seek: the loop sees the new place before its next step. A speech: the loop goes on.
      return loop;
    case "settling":
      // A seek can give the window a new step: the loop makes it, and waits for the speeches
      // after. Only the loop ends the wait.
      if (event.type === "seek" && event.facts.step) return { kind: "working", errors: loop.errors };
      if (event.type === "spoken") return onward(event.facts, loop.errors);
      return loop;
    case "idle":
      if (event.type === "seek" && event.facts.step) return { kind: "working", errors: [] };
      return loop;
    default:
      // `failed` waits for a new setting.
      return loop;
  }
}
