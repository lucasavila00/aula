// The state of the page's workspace (#806): the list of the videos of the module's files, and the
// chosen video. One state, and one pure function that changes it.
//
// `runApp` (app.ts) sends each event here: a change of the module's files, a list that comes from
// the build, a click on a video, and an error that stops the app. `next(state, event)` gives the
// new state. It is the only place that changes the state. It has no effects: the effects follow a
// change of state, in app.ts:
//
// - A change of the module's files: the build makes its chapters again (`refresh`).
// - A list: the page shows it, and the chosen video is chosen in the player (#772): its build
//   starts.
// - A choice: the player watches the video.
//
// The rules:
//
// - Only the first list counts: a list that comes after it is dropped.
// - When the list comes, the chosen video is chosen again if it is in the list. Else the first
//   video is chosen. An empty list or a list that failed chooses no video.

import type { Either } from "@beff/aula-core/errors";
import type { Video } from "@beff/aula-project";
import type { Diagnostic } from "@beff/aula-core/text";

import type { Crash } from "./crash.ts";

/** The list of the videos of the module's files. */
export type List =
  | { kind: "loading" }
  | { kind: "listed"; videos: readonly Video[] }
  | { kind: "failed"; errors: Diagnostic[] };

/** The chosen video, and whether it plays when it is chosen. */
export type Chosen = { kind: "none" } | { kind: "chosen"; name: string; play: boolean };

/** The page shows the module's files. */
export interface Open {
  kind: "open";
  list: List;
  chosen: Chosen;
}

export type Workspace =
  | Open
  /** An error stopped the app: no event changes the state. */
  | { kind: "crashed" };

export type WorkspaceEvent =
  /** The module's files changed. */
  | { type: "module changed" }
  /** The list of the videos: its videos, or the diagnostics of its code. */
  | { type: "listed"; result: Either<Diagnostic[], readonly Video[]> }
  /** The viewer chose a video in the list. */
  | { type: "chose"; name: string; play: boolean }
  /** An error stopped the app: the page shows `crash`. */
  | { type: "crashed"; crash: Crash };

/** The state at the start: the list loads, and the video `name` of the page's URL is chosen,
 * paused (null: no video is chosen). When the list comes without it, the first video is chosen. */
export const start = (name: string | null = null): Open => ({
  kind: "open",
  list: { kind: "loading" },
  chosen: name === null ? { kind: "none" } : { kind: "chosen", name, play: false },
});

/** The video to choose when the list `videos` comes. */
const choice = (videos: readonly Video[], chosen: Chosen): Chosen => {
  const [first] = videos;
  if (first === undefined) return { kind: "none" };
  if (chosen.kind === "chosen" && videos.some((video) => video.name === chosen.name)) {
    return { kind: "chosen", name: chosen.name, play: false };
  }
  return { kind: "chosen", name: first.name, play: false };
};

/** The state after `event`. An event that does not apply to the state gives the same state. */
export function next(state: Workspace, event: WorkspaceEvent): Workspace {
  if (state.kind === "crashed") return state;
  switch (event.type) {
    case "crashed":
      return { kind: "crashed" };
    case "module changed":
      // The build makes its chapters again, and the list stays.
      return state;
    case "listed": {
      if (state.list.kind !== "loading") return state;
      const { result } = event;
      if (result._tag === "Left")
        return { ...state, list: { kind: "failed", errors: result.left }, chosen: { kind: "none" } };
      const videos = result.right;
      return { ...state, list: { kind: "listed", videos }, chosen: choice(videos, state.chosen) };
    }
    default:
      // The viewer chose a video.
      return { ...state, chosen: { kind: "chosen", name: event.name, play: event.play } };
  }
}
