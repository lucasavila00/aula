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
// - The URL is a video, or a page of the list (#1642): the landing page of a library, or the page
//   of a series (`shownAt` of aula-site). On a page of the list the player hides, and no video is
//   chosen until the viewer picks one: no video builds there.
// - When the list comes, the video of the URL is chosen. A page of the list, an empty list or a
//   list that failed chooses no video. An id that the list does not have is chosen as it is: its
//   build shows that the list does not have it.
// - A click on a video puts its URL in the history and plays it. A click on the chosen video plays
//   it, and the build does not start again.
// - Back and forward choose the video of the URL, paused. A page of the list keeps the chosen
//   video, paused.
// - The URL has a view too (#1281): the player, or another view of its video (the article). A move
//   to another view shows it (`view`): the player hides and pauses there. A click on a video opens
//   its player.
// - The title of the page follows its URL (`title`), as each page of a site has its own.
// - The first error stops the app. No event changes the state after it.
// - A stale site bundle (#1314) stops the app the same way, with the reload screen in place of
//   the error screen: the bundle did not decode as this build reads it, so a reload (a fresh
//   `index.html`) is the recovery. No event changes the state after it either, so the errors of
//   the stopped work (a closed pool, a question of the build that gets no answer) show nothing.

import type { Either } from "aula-engine";
import { type Listing, pageTitle, shownAt, type ViewName, viewTitle } from "aula-site";

import type { ShownDiagnostic } from "./build/protocol.ts";
import type { Crash } from "./crash.ts";

/** The list of the videos of the module's files. A failed list's errors are the build worker's
 * `shown` diagnostics, with their texts. */
export type List =
  | { kind: "loading" }
  | { kind: "listed"; listing: Listing }
  | { kind: "failed"; errors: ShownDiagnostic[] };

/** The chosen video, and whether it plays when it is chosen. */
type Chosen = { kind: "none" } | { kind: "chosen"; name: string; play: boolean };

/** The page shows the module's files. */
export interface Open {
  kind: "open";
  list: List;
  chosen: Chosen;
  /** The id of the page's URL: a video, or a series of a library; null for the root. */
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
  /** What the site lists, or the diagnostics of its code; and the site's title (null: not
   * known). */
  | { type: "listed"; result: Either<ShownDiagnostic[], Listing>; site: string | null | undefined }
  /** The viewer clicked the video `name`: in the list, or "Next". */
  | { type: "chose"; name: string }
  /** The URL changed: back or forward, or a link. It has the id `name` (a video or a series; null:
   * the root) and the view `view`. */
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
  /** The page shows the view `view`, or a page of the list (`"list"`): the player shows only in
   * its own view. */
  | { kind: "view"; view: PageView }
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

/** What the page shows: a view of a video, or a page of the list (the landing page or the page
 * of a series). */
export type PageView = ViewName | "list";

/** The state at the start: the list loads, and the id `name` of the page's URL is chosen, paused
 * (null: no video is chosen), in the view `view`. When the list comes, a page of the list chooses
 * no video. */
export const start = (name: string | null | undefined, view: ViewName): Open => ({
  kind: "open",
  list: { kind: "loading" },
  chosen: name == null ? { kind: "none" } : { kind: "chosen", name, play: false },
  url: name,
  view,
  site: null,
});

/** The label of a view in the language of the page (#1459), resolved by the app from its
 * strings. */
export type ViewLabel = (view: ViewName) => string;

/** What the URL of `state` shows: a page of the list (`"list"`), or its view. While the list
 * loads, the view of the URL. */
function pageView(state: Open): PageView {
  if (state.list.kind !== "listed") return state.view;
  const shown = shownAt(state.list.listing, state.url);
  return shown != null && shown.kind !== "video" ? "list" : state.view;
}

/** The title of the page in `state` (`viewTitle`, as `aula site` writes it in the page): the
 * title of the view of the video of the URL, of the series of the URL, or the site's title. Null
 * while the site's title or the list is not known: the page keeps its title. */
export function title(state: Workspace, labelOf: ViewLabel): string | null | undefined {
  if (state.kind !== "open" || state.site == null || state.list.kind !== "listed") return null;
  const shown = shownAt(state.list.listing, state.url);
  if (shown?.kind === "series") return pageTitle(state.site, shown.series);
  const video = shown?.kind === "video" ? shown.video : null;
  return viewTitle(state.site, video, state.view, labelOf(state.view));
}

/** The video to choose for the URL `url` when the list `listing` comes: its video, none for a
 * page of the list, and the id as it is for an id that the list does not have. */
const choice = (listing: Listing, url: string | null | undefined): Chosen => {
  const shown = shownAt(listing, url);
  if (shown?.kind === "video") return { kind: "chosen", name: shown.video.id, play: false };
  if (shown != null || url == null) return { kind: "none" };
  return { kind: "chosen", name: url, play: false };
};

/** The effect that sets the title of `state`, when it is known. */
const retitle = (state: Workspace, labelOf: ViewLabel): Effect[] => {
  const text = title(state, labelOf);
  return text == null ? [] : [{ kind: "title", text }];
};

/** The effect that makes the player watch the chosen video of `state`, when one is chosen. */
const watch = (chosen: Chosen): Effect[] =>
  chosen.kind === "chosen" ? [{ kind: "choose", name: chosen.name, play: chosen.play }] : [];

/** The effect that shows what the URL of `after` shows, when it is not what `before` showed. */
const reshow = (before: Open, after: Open): Effect[] => {
  const view = pageView(after);
  return view === pageView(before) ? [] : [{ kind: "view", view }];
};

/** The state after `event`, and its effects. An event that does not apply to the state gives the
 * same state and no effect. */
export function next(state: Workspace, event: WorkspaceEvent, labelOf: ViewLabel): Step {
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
        result._tag === "Left" ? { kind: "failed", errors: result.left } : { kind: "listed", listing: result.right };
      const chosen: Chosen = list.kind === "listed" ? choice(list.listing, state.url) : { kind: "none" };
      const after: Open = { ...state, site, list, chosen };
      return {
        state: after,
        effects: [{ kind: "show", list }, ...reshow(state, after), ...watch(chosen), ...retitle(after, labelOf)],
      };
    }
    case "chose": {
      // A click on a video opens its player: a card of the list, "Next" and the rows of the player.
      const { name } = event;
      const again = state.chosen.kind === "chosen" && state.chosen.name === name;
      const after: Open = { ...state, chosen: { kind: "chosen", name, play: true }, url: name, view: "video" };
      const push: Effect[] = state.url === name && state.view === "video" ? [] : [{ kind: "push", name }];
      const play: Effect[] = again ? [{ kind: "play" }] : watch(after.chosen);
      return { state: after, effects: [...reshow(state, after), ...push, ...retitle(after, labelOf), ...play] };
    }
    default: {
      // Back or forward, or a link: the video of the URL, paused; a page of the list keeps the
      // chosen video.
      const url = event.name;
      if (state.list.kind === "loading") {
        // The list comes later, and chooses the video of the URL then.
        const after: Open = { ...start(url, event.view), site: state.site };
        return { state: after, effects: reshow(state, after) };
      }
      const shown = state.list.kind === "listed" ? shownAt(state.list.listing, url) : null;
      const target = shown?.kind === "video" ? shown.video.id : shown == null ? url : null;
      const same = target == null || (state.chosen.kind === "chosen" && state.chosen.name === target);
      const chosen: Chosen = same ? state.chosen : { kind: "chosen", name: target, play: false };
      const after: Open = { ...state, chosen, url, view: event.view };
      return {
        state: after,
        effects: [...reshow(state, after), ...(same ? [] : watch(chosen)), ...retitle(after, labelOf)],
      };
    }
  }
}
