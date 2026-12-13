// The state of the page's workspace (#806): the list of the videos of the module's files, the
// chosen video, and the video of the page's URL. One state, and one pure function that changes it.
//
// `runApp` (app.ts) sends each event here: a change of the module's files, a list that comes from
// the build, a click on a video, a move back or forward in the history, and an error that stops the
// app. `next(state, event)` gives the new state and its effects. It is the only place that changes
// the state. app.ts runs the effects: the build, the page, the player, the history and the title.
//
// The rules:
//
// - Only the first list counts: a list that comes after it is dropped.
// - When the list comes, the chosen video is chosen again if it is in the list. Else the first
//   video is chosen. An empty list or a list that failed chooses no video.
// - A click on a video puts its URL in the history and plays it. A click on the chosen video plays
//   it, and the build does not start again.
// - Back and forward choose the video of the URL, paused (the first video for the list).
// - The URL has a view too (#1281): the player, or another view of its video (the article). A move
//   to another view shows it (`view`): the player hides and pauses there. A click on a video opens
//   its player.
// - The title of the page follows its URL (`title`), as each page of a site has its own.
// - The first error stops the app. No event changes the state after it.
// - A stale site bundle (#1314) stops the app the same way, with the reload screen in place of
//   the error screen: the bundle did not decode as this build reads it, so a reload (a fresh
//   `index.html`) is the recovery. No event changes the state after it either, so the errors of
//   the stopped work (a closed pool, a question of the build that gets no answer) show nothing.

import type { Either } from "@beff/aula-core/errors";
import { type Video, type ViewName, viewOf, viewTitle } from "@beff/aula-video";

import type { ShownDiagnostic } from "./build/protocol.ts";
import type { Crash } from "./crash.ts";

/** The list of the videos of the module's files. A failed list's errors are the build worker's
 * `shown` diagnostics, with their texts. */
export type List =
  | { kind: "loading" }
  | { kind: "listed"; videos: readonly Video[] }
  | { kind: "failed"; errors: ShownDiagnostic[] };

/** The chosen video, and whether it plays when it is chosen. */
type Chosen = { kind: "none" } | { kind: "chosen"; name: string; play: boolean };

/** The page shows the module's files. */
export interface Open {
  kind: "open";
  list: List;
  chosen: Chosen;
  /** The video of the page's URL: null for the list. */
  url: string | null | undefined;
  /** The view of the page's URL: the player, or another view of the video of the URL. */
  view: ViewName;
  /** The site's title, from the site bundle: null while it is not known, or with no bundle. */
  site: string | null | undefined;
}

export type Workspace =
  | Open
  /** An error stopped the app: no event changes the state. */
  | { kind: "crashed" }
  /** A stale site bundle stopped the app (#1314): no event changes the state, and a later error
   * shows nothing (the reload screen has no bug report to add it to). */
  | { kind: "stale" };

export type WorkspaceEvent =
  /** The module's files changed. */
  | { type: "module changed" }
  /** The list of the videos: its videos, or the diagnostics of its code; and the site's title
   * (null: not known). */
  | { type: "listed"; result: Either<ShownDiagnostic[], readonly Video[]>; site: string | null | undefined }
  /** The viewer clicked the video `name`: in the list, or "Next". */
  | { type: "chose"; name: string }
  /** The URL changed: back or forward, or a link of a view. It has the video `name` (null: the list)
   * and the view `view`. */
  | { type: "url changed"; name: string | null | undefined; view: ViewName }
  /** An error stopped the app: the page shows `crash`. */
  | { type: "crashed"; crash: Crash }
  /** The site bundle did not decode as this build reads it (#1314): the page shows the reload
   * screen. */
  | { type: "stale" };

/** What app.ts does after an event. */
export type Effect =
  /** The build makes its chapters again, from the chapter that plays. */
  | { kind: "refresh" }
  /** The page shows the list that came. */
  | { kind: "show"; list: Exclude<List, { kind: "loading" }> }
  /** The page highlights the video `name`, and the player watches it: it plays or stays paused. */
  | { kind: "choose"; name: string; play: boolean }
  /** The player plays the video that it watches. */
  | { kind: "play" }
  /** The URL of the video `name` goes in the history. */
  | { kind: "push"; name: string }
  /** The title of the page is `text`. */
  | { kind: "title"; text: string }
  /** The page shows the view `view`: the player shows only in its own view. */
  | { kind: "view"; view: ViewName }
  /** The first error: the app stops, and the error screen shows `crash`. */
  | { kind: "stop"; crash: Crash }
  /** The site bundle is stale: the app stops, and the reload screen shows (#1314). */
  | { kind: "stale" }
  /** An error after the first one: the bug report gets `crash`. */
  | { kind: "later"; crash: Crash };

/** The new state and the effects of an event. */
interface Step {
  state: Workspace;
  effects: readonly Effect[];
}

/** The state at the start: the list loads, and the video `name` of the page's URL is chosen,
 * paused (null: no video is chosen), in the view `view`. When the list comes without it, the first
 * video is chosen. */
export const start = (name: string | null | undefined = null, view: ViewName = "video"): Open => ({
  kind: "open",
  list: { kind: "loading" },
  chosen: name == null ? { kind: "none" } : { kind: "chosen", name, play: false },
  url: name,
  view,
  site: null,
});

/** The title of the page in `state` (`viewTitle`, as `aula site` writes it in the page): the title
 * of the view of the video of the URL, or the site's title. Null while the site's title or the
 * list is not known: the page keeps its title. */
/** The label of a view in the language of the page (#1459), resolved by the app from its
 * strings; the English label of the view by default. */
export type ViewLabel = (view: ViewName) => string;

export function title(state: Workspace, labelOf: ViewLabel = (view) => viewOf(view).label): string | null | undefined {
  if (state.kind !== "open" || state.site == null || state.list.kind !== "listed") return null;
  const { url } = state;
  const video = state.list.videos.find((one) => one.id === url) ?? null;
  return viewTitle(state.site, video, state.view, labelOf(state.view));
}

/** The video to choose when the list `videos` comes. */
const choice = (videos: readonly Video[], chosen: Chosen): Chosen => {
  const [first] = videos;
  if (first == null) return { kind: "none" };
  if (chosen.kind === "chosen" && videos.some((video) => video.id === chosen.name)) {
    return { kind: "chosen", name: chosen.name, play: false };
  }
  return { kind: "chosen", name: first.id, play: false };
};

/** The effect that sets the title of `state`, when it is known. */
const retitle = (state: Workspace, labelOf: ViewLabel): Effect[] => {
  const text = title(state, labelOf);
  return text == null ? [] : [{ kind: "title", text }];
};

/** The effect that makes the player watch the chosen video of `state`, when one is chosen. */
const watch = (chosen: Chosen): Effect[] =>
  chosen.kind === "chosen" ? [{ kind: "choose", name: chosen.name, play: chosen.play }] : [];

/** The state after `event`, and its effects. An event that does not apply to the state gives the
 * same state and no effect. */
export function next(state: Workspace, event: WorkspaceEvent, labelOf: ViewLabel = (view) => viewOf(view).label): Step {
  if (state.kind === "crashed") {
    return { state, effects: event.type === "crashed" ? [{ kind: "later", crash: event.crash }] : [] };
  }
  if (state.kind === "stale") return { state, effects: [] };
  switch (event.type) {
    case "crashed":
      return { state: { kind: "crashed" }, effects: [{ kind: "stop", crash: event.crash }] };
    case "stale":
      return { state: { kind: "stale" }, effects: [{ kind: "stale" }] };
    case "module changed":
      // The build makes its chapters again, and the list stays.
      return { state, effects: [{ kind: "refresh" }] };
    case "listed": {
      if (state.list.kind !== "loading") return { state, effects: [] };
      const { result, site } = event;
      const list: Exclude<List, { kind: "loading" }> =
        result._tag === "Left" ? { kind: "failed", errors: result.left } : { kind: "listed", videos: result.right };
      const chosen: Chosen = list.kind === "listed" ? choice(list.videos, state.chosen) : { kind: "none" };
      const after: Open = { ...state, site, list, chosen };
      return { state: after, effects: [{ kind: "show", list }, ...watch(chosen), ...retitle(after, labelOf)] };
    }
    case "chose": {
      // A click on a video opens its player: "Next" and the rows of the player.
      const { name } = event;
      const again = state.chosen.kind === "chosen" && state.chosen.name === name;
      const after: Open = { ...state, chosen: { kind: "chosen", name, play: true }, url: name, view: "video" };
      const push: Effect[] = state.url === name && state.view === "video" ? [] : [{ kind: "push", name }];
      const play: Effect[] = again ? [{ kind: "play" }] : watch(after.chosen);
      return { state: after, effects: [...push, ...retitle(after, labelOf), ...play] };
    }
    default: {
      // Back or forward, or a link: the video of the URL, or the first video for the list, paused.
      const url = event.name;
      const shown: Effect[] = event.view === state.view ? [] : [{ kind: "view", view: event.view }];
      if (state.list.kind === "loading") {
        // The list comes later, and chooses the video of the URL then.
        return { state: { ...start(url, event.view), site: state.site }, effects: shown };
      }
      const videos = state.list.kind === "listed" ? state.list.videos : [];
      const target = videos.some((video) => video.id === url) ? url : (videos[0]?.id ?? null);
      const same = target == null || (state.chosen.kind === "chosen" && state.chosen.name === target);
      const chosen: Chosen = same ? state.chosen : { kind: "chosen", name: target, play: false };
      const after: Open = { ...state, chosen, url, view: event.view };
      return { state: after, effects: [...shown, ...(same ? [] : watch(chosen)), ...retitle(after, labelOf)] };
    }
  }
}
