// The state of the page's project (#806): the list of the videos of the module's files, the
// chosen video, and the video of the page's URL. One state, and one pure function that changes it.
//
// The app (app.ts) sends each event here: a list that comes from
// the build, a click on a video, a move back or forward in the history, and an error that stops the
// app. `next(state, event)` gives the new state and its effects. It is the only place that changes
// the state. app.ts runs the effects: the build, the page, the player and the title.
//
// The rules:
//
// - The first list chooses the video of the URL. A list that comes after it is in its place, and chooses no video: the page of
//   a host gets each other video of the playlist later.
// - The URL is a video, or a page of the list: the landing page of a library, or the page
//   of a playlist (`shownAt` of src/library.ts). On a page of the list the player hides, and no video is
//   chosen until the viewer picks one: no video builds there.
// - When the list comes, the video of the URL is chosen. A page of the list, an empty list
//   chooses no video. An id that the list does not have is chosen as it is: its
//   build shows that the list does not have it.
// - A click on a video plays it, and the app puts its URL in the history. A click on the chosen
//   video plays it, and the build does not start again.
// - Back and forward choose the video of the URL, paused. A page of the list keeps the chosen
//   video, paused.
// - The URL has a view too (#1281): the player, or another view of its video (the article). A move
//   to another view shows it (`view`): the player hides and pauses there. A click on a video opens
//   its player.
// - The title of the page follows its URL (`title`), as each page of a site has its own.
// - The first error stops the app. No event changes the state after it.

import type { Listing, ViewName } from "aula-engine";
import type { Crash } from "aula-ui/crash";
import { shownAt } from "./library.ts";
import { viewTitle } from "./views.ts";

/** The list of the videos of the module's files. */
type List = { kind: "loading" } | { kind: "listed"; listing: Listing };

/** The chosen video, and whether it plays when it is chosen. */
type Chosen = { kind: "none" } | { kind: "chosen"; name: string; play: boolean };

/** The page shows the module's files. */
export interface Open {
  kind: "open";
  list: List;
  chosen: Chosen;
  /** The id of the page's URL: a video, or a playlist of a library; null for the root. */
  url: string | null | undefined;
  /** The view of the page's URL: the player, or another view of the video of the URL. */
  view: ViewName;
  /** The site's title, from the site list: null while it is not known, or with no list. */
  site: string | null | undefined;
}

export type ProjectState =
  | Open
  /** An error stopped the app: no event changes the state. */
  | { kind: "crashed" };

export type ProjectEvent =
  /** What the site lists; and the site's title (null: not known). */
  | { type: "listed"; listing: Listing; site: string | null | undefined }
  /** The viewer clicked the video `name` in the list. */
  | { type: "chose"; name: string }
  /** The URL changed: back or forward, or a link. It has the id `name` (a video or a playlist; null:
   * the root) and the view `view`. */
  | { type: "url changed"; name: string | null | undefined; view: ViewName }
  /** An error stopped the app: the page shows `crash`. */
  | { type: "crashed"; crash: Crash };

/** What app.ts does after an event. */
export type ProjectEffect =
  /** The page shows the list that came. */
  | { kind: "show"; listing: Listing }
  /** The page highlights the video `name`, and the player watches it: it plays or stays paused. */
  | { kind: "choose"; name: string; play: boolean }
  /** The player plays the video that it watches. */
  | { kind: "play" }
  /** The title of the page is `text`. */
  | { kind: "title"; text: string }
  /** The page shows the view `view`, or a page of the list (`"list"`): the player shows only in
   * its own view. */
  | { kind: "view"; view: PageView }
  /** The first error: the app stops, and the error screen shows `crash`. */
  | { kind: "stop"; crash: Crash }
  /** An error after the first one: the bug report gets `crash`. */
  | { kind: "later"; crash: Crash };

/** The new state and the effects of an event. */
interface Step {
  state: ProjectState;
  effects: readonly ProjectEffect[];
}

/** What the page shows: a view of a video, or a page of the list (the landing page or the page
 * of a playlist). */
export type PageView = ViewName | "list";

/** The state at the start: the list loads, and the id `name` of the page's URL is chosen, paused
 * (null: no video is chosen), in the view `view`. When the list comes, a page of the list chooses
 * no video. */
export const startProject = (name: string | null | undefined, view: ViewName): Open => ({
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
export function pageView(state: Open): PageView {
  if (state.list.kind !== "listed") return state.view;
  const shown = shownAt(state.list.listing, state.url);
  return shown != null && shown.kind !== "video" ? "list" : state.view;
}

/** The title of the page in `state` (`viewTitle`, as `aula build` writes it in the page): the
 * title of the view of the video of the URL, of the playlist of the URL, or the site's title. Null
 * while the site's title or the list is not known: the page keeps its title. */
export function title(state: ProjectState, labelOf: ViewLabel): string | null | undefined {
  if (state.kind !== "open" || state.site == null || state.list.kind !== "listed") return null;
  const shown = shownAt(state.list.listing, state.url);
  if (shown?.kind === "playlist") return shown.playlist.title;
  const video = shown?.kind === "video" ? shown.video : null;
  return viewTitle(state.site, video, state.view, labelOf(state.view));
}

/** The video to choose for the URL `url` when the list `listing` comes: its video, none for a
 * page of the list, and the id as it is for an id that the list does not have. */
const choice = (listing: Listing, url: string | null | undefined): Chosen => {
  const shown = shownAt(listing, url);
  if (shown?.kind === "video") return { kind: "chosen", name: shown.video.localId, play: false };
  if (shown != null || url == null) return { kind: "none" };
  return { kind: "chosen", name: url, play: false };
};

/** The effect that sets the title of `state`, when it is known. */
const retitle = (state: ProjectState, labelOf: ViewLabel): ProjectEffect[] => {
  const text = title(state, labelOf);
  return text == null ? [] : [{ kind: "title", text }];
};

/** The effect that makes the player watch the chosen video of `state`, when one is chosen. */
const watch = (chosen: Chosen): ProjectEffect[] =>
  chosen.kind === "chosen" ? [{ kind: "choose", name: chosen.name, play: chosen.play }] : [];

/** The effect that shows what the URL of `after` shows, when it is not what `before` showed. */
const reshow = (before: Open, after: Open): ProjectEffect[] => {
  const view = pageView(after);
  return view === pageView(before) ? [] : [{ kind: "view", view }];
};

/** The state after `event`, and its effects. An event that does not apply to the state gives the
 * same state and no effect. */
export function next(state: ProjectState, event: ProjectEvent, labelOf: ViewLabel): Step {
  if (state.kind === "crashed") {
    return { state, effects: event.type === "crashed" ? [{ kind: "later", crash: event.crash }] : [] };
  }
  switch (event.type) {
    case "crashed":
      return { state: { kind: "crashed" }, effects: [{ kind: "stop", crash: event.crash }] };
    case "listed": {
      const { listing, site } = event;
      if (state.list.kind !== "loading")
        return { state: { ...state, site, list: { kind: "listed", listing } }, effects: [{ kind: "show", listing }] };
      const chosen = choice(listing, state.url);
      const after: Open = { ...state, site, list: { kind: "listed", listing }, chosen };
      return {
        state: after,
        effects: [{ kind: "show", listing }, ...reshow(state, after), ...watch(chosen), ...retitle(after, labelOf)],
      };
    }
    case "chose": {
      // A click on a video opens its player: a card or a row of the list.
      const { name } = event;
      const again = state.chosen.kind === "chosen" && state.chosen.name === name;
      const after: Open = { ...state, chosen: { kind: "chosen", name, play: true }, url: name, view: "video" };
      const play: ProjectEffect[] = again ? [{ kind: "play" }] : watch(after.chosen);
      return { state: after, effects: [...reshow(state, after), ...retitle(after, labelOf), ...play] };
    }
    default: {
      // Back or forward, or a link: the video of the URL, paused; a page of the list keeps the
      // chosen video.
      const url = event.name;
      if (state.list.kind === "loading") {
        // The list comes later, and chooses the video of the URL then.
        const after: Open = { ...startProject(url, event.view), site: state.site };
        return { state: after, effects: reshow(state, after) };
      }
      const shown = shownAt(state.list.listing, url);
      const target = shown?.kind === "video" ? shown.video.localId : shown == null ? url : null;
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
