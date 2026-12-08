// The state of the page's workspace (#806): which files the page shows, their list of videos, and
// the chosen video. One state, and one pure function that changes it.
//
// `runApp` (app.ts) sends each event here: a zip that opens, a change of the module's files, a
// list that comes from the build, a click on a video, and an error that stops the app.
// `next(state, event)` gives the new state. It is the only place that changes the state. It has no
// effects: the effects follow a change of state, in app.ts:
//
// - A new source halts the build and lists the videos of the new files.
// - A change of the module's files while the module's files show: the build makes its chapters
//   again (`refresh`).
// - A list: the page shows it, and the chosen video is chosen again in the player (#772): its
//   build starts on the new files.
// - A choice: the player watches the video.
//
// The rules:
//
// - A zip takes the place of the module's files, until the module's files change: then the page
//   goes back to them. So `aula web` shows each edit on disk, also after a zip opened.
// - A list for a source that is not the current one is dropped.
// - When the list comes, the chosen video is chosen again if it is in the list. Else the first
//   video is chosen. A zip that opens and has one video plays it. An empty list or a list that
//   failed chooses no video.

import type { Either } from "@beff/aula-core/errors";
import type { Video } from "@beff/aula-project";
import type { Diagnostic } from "@beff/aula-core/text";

import type { Crash } from "./crash.ts";

/** Where the files come from: the module of the entry (`aula web`, `aula site`), or a zip that the
 * viewer opened. Each zip that opens is a new source, also the same zip again. */
export type Source<Files> = { kind: "module" } | { kind: "zip"; name: string; files: Files };

/** The list of the videos of the source. `loading.play`: the source is a zip that the viewer
 * opened, and it plays when it has one video. */
export type List =
  | { kind: "loading"; play: boolean }
  | { kind: "listed"; videos: readonly Video[] }
  | { kind: "failed"; errors: Diagnostic[] };

/** The chosen video, and whether it plays when it is chosen. */
export type Chosen = { kind: "none" } | { kind: "chosen"; name: string; play: boolean };

/** The page shows the files of `source`. */
export interface Open<Files> {
  kind: "open";
  source: Source<Files>;
  list: List;
  chosen: Chosen;
}

export type Workspace<Files> =
  | Open<Files>
  /** An error stopped the app: no event changes the state. */
  | { kind: "crashed" };

export type WorkspaceEvent<Files> =
  /** The viewer opened a zip (the file button, a drop, or a `?src=` link). */
  | { type: "opened"; source: Source<Files> }
  /** The module's files changed. */
  | { type: "module changed" }
  /** The list of the videos of `source`: its videos, or the diagnostics of its code. */
  | { type: "listed"; source: Source<Files>; result: Either<Diagnostic[], readonly Video[]> }
  /** The viewer chose a video in the list. */
  | { type: "chose"; name: string; play: boolean }
  /** An error stopped the app: the page shows `crash`. */
  | { type: "crashed"; crash: Crash };

/** The state at the start: the module's files, their list loads, and the video `name` of the
 * page's URL is chosen, paused (null: no video is chosen). When the list comes without it, the
 * first video is chosen. */
export const start = <Files>(name: string | null = null): Open<Files> => ({
  kind: "open",
  source: { kind: "module" },
  list: { kind: "loading", play: false },
  chosen: name === null ? { kind: "none" } : { kind: "chosen", name, play: false },
});

/** The video to choose when the list `videos` comes: `play` when a zip opened with one video. */
const choice = (videos: readonly Video[], chosen: Chosen, play: boolean): Chosen => {
  const [first, ...more] = videos;
  if (first === undefined) return { kind: "none" };
  if (play && more.length === 0) return { kind: "chosen", name: first.name, play: true };
  if (chosen.kind === "chosen" && videos.some((video) => video.name === chosen.name)) {
    return { kind: "chosen", name: chosen.name, play: false };
  }
  return { kind: "chosen", name: first.name, play: false };
};

/** The state after `event`. An event that does not apply to the state gives the same state. */
export function next<Files>(state: Workspace<Files>, event: WorkspaceEvent<Files>): Workspace<Files> {
  if (state.kind === "crashed") return state;
  switch (event.type) {
    case "crashed":
      return { kind: "crashed" };
    case "opened":
      return { ...state, source: event.source, list: { kind: "loading", play: true } };
    case "module changed":
      // The module's files show: the build makes its chapters again, and the list stays.
      if (state.source.kind === "module") return state;
      return { ...state, source: { kind: "module" }, list: { kind: "loading", play: false } };
    case "listed": {
      if (event.source !== state.source || state.list.kind !== "loading") return state;
      const { result } = event;
      if (result._tag === "Left")
        return { ...state, list: { kind: "failed", errors: result.left }, chosen: { kind: "none" } };
      const videos = result.right;
      return { ...state, list: { kind: "listed", videos }, chosen: choice(videos, state.chosen, state.list.play) };
    }
    default:
      // The viewer chose a video.
      return { ...state, chosen: { kind: "chosen", name: event.name, play: event.play } };
  }
}
