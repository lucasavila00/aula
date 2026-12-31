import type { Listing, SiteListPlaylist, SiteListVideo, ViewName } from "aula-engine";
import { uiStrings } from "../src/ui-catalog/index.ts";
import { describe, expect, test } from "vitest";

import type { Crash } from "aula-ui/crash";
import {
  type ProjectEffect,
  next,
  type Open,
  startProject,
  title,
  type ProjectState,
  type ProjectEvent,
} from "../src/project-state.ts";

const video = (name: string): SiteListVideo => ({
  localId: name,
  title: `The ${name}`,
  description: null,
  chapters: 2,
  thumbnail: `https://site.example/aula-mix/${name}.png`,
});
const playlist = (id: string, videos: SiteListVideo[]): SiteListPlaylist => ({
  id,
  title: `The ${id} playlist`,
  description: null,
  videos,
});
const SITE = "The site";
const listing = (...all: SiteListPlaylist[]): Listing => ({
  title: SITE,
  description: null,
  playlists: all,
  pages: true,
});
/** A site of one playlist with two videos. */
const TWO = listing(playlist("s", [video("a"), video("b")]));
/** The list of the page of a host. */
const ONE: Listing = { ...listing(playlist("a", [video("a")])), pages: false };
/** A site of two playlists: `s` (`a`, `b`) and `t` (`d`). */
const LIBRARY = listing(playlist("s", [video("a"), video("b")]), playlist("t", [video("d")]));
/** The list of a page with no files. */
const EMPTY: Listing = { ...listing(), pages: false };
const CRASH: Crash = { message: "boom", place: null, stack: [] };
const EN_LABELS = (view: ViewName): string => uiStrings("en").views[view];

const listed = (all: Listing, site: string | null | undefined): ProjectEvent => ({
  type: "listed",
  listing: all,
  site,
});

/** The state after each event, from `state`. */
const run = (state: ProjectState, ...events: ProjectEvent[]): ProjectState =>
  events.reduce((now, event) => next(now, event, EN_LABELS).state, state);

/** The effects of `event` in `state`. */
const effects = (state: ProjectState, event: ProjectEvent): readonly ProjectEffect[] =>
  next(state, event, EN_LABELS).effects;

/** `state`, which must be open. */
const open = (state: ProjectState): Open => {
  if (state.kind !== "open") throw new Error("the app crashed");
  return state;
};

/** The module's files, listed, and `b` chosen by a click on the landing page. */
const chosenB = (): Open => open(run(startProject(null, "video"), listed(LIBRARY, SITE), { type: "chose", name: "b" }));

/** One state of each kind of list and choice, and the crashed state. */
const states = (): ProjectState[] => {
  const opening = startProject(null, "video");
  return [opening, startProject("b", "video"), chosenB(), { kind: "crashed" }];
};

/** The open states of `states`. */
const opens = (): Open[] => states().filter((state): state is Open => state.kind === "open");

/** Every kind of event. */
const EVENTS: ProjectEvent[] = [
  listed(TWO, SITE),
  listed(ONE, SITE),
  listed(LIBRARY, SITE),
  listed(EMPTY, SITE),
  { type: "chose", name: "a" },
  { type: "url changed", name: "b", view: "video" },
  { type: "url changed", name: null, view: "video" },
  { type: "crashed", crash: CRASH },
];

describe("the rules, for each state and each event", () => {
  test("after a crash, no event changes the state; a later error goes to the bug report", () => {
    const crashed: ProjectState = { kind: "crashed" };
    for (const event of EVENTS) {
      const step = next(crashed, event, EN_LABELS);
      expect(step.state).toBe(crashed);
      expect(step.effects).toEqual(event.type === "crashed" ? [{ kind: "later", crash: CRASH }] : []);
    }
  });

  test("a crash stops the app from any open state", () => {
    for (const state of opens()) {
      expect(next(state, { type: "crashed", crash: CRASH }, EN_LABELS)).toEqual({
        state: { kind: "crashed" },
        effects: [{ kind: "stop", crash: CRASH }],
      });
    }
  });

  test("a later list is in the place of the first one, and chooses no video", () => {
    for (const state of opens().filter((one) => one.list.kind !== "loading")) {
      const step = next(state, listed(ONE, SITE), EN_LABELS);
      expect(step.state).toEqual({ ...state, site: SITE, list: { kind: "listed", listing: ONE } });
      expect(step.effects).toEqual([{ kind: "show", listing: ONE }]);
    }
  });

  test("a click on a video chooses it, to play, and its URL is the page's URL", () => {
    for (const state of opens()) {
      expect(next(state, { type: "chose", name: "a" }, EN_LABELS).state).toEqual({
        ...state,
        chosen: { kind: "chosen", name: "a", play: true },
        url: "a",
        view: "video",
      });
    }
  });
});

describe("the choice when the list comes", () => {
  test("an id of the page's URL that is not in the list is chosen as it is: its build shows it", () => {
    const step = next(startProject("c", "video"), listed(LIBRARY, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "c", play: false } });
    expect(step.effects).toContainEqual({ kind: "choose", name: "c", play: false });
  });

  test("an empty list at the root chooses no video", () => {
    const empty = next(startProject(null, "video"), listed(EMPTY, SITE), EN_LABELS);
    expect(empty.state).toMatchObject({ list: { kind: "listed", listing: EMPTY }, chosen: { kind: "none" } });
    expect(empty.effects).toEqual([
      { kind: "show", listing: EMPTY },
      { kind: "title", text: SITE },
    ]);
  });
});

describe("the URL and the title", () => {
  test("back and forward from a page of the list to a video show the player and choose it, paused", () => {
    const landing = run(chosenB(), { type: "url changed", name: null, view: "video" });
    const step = next(landing, { type: "url changed", name: "a", view: "video" }, EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false }, url: "a" });
    expect(step.effects).toEqual([
      { kind: "view", view: "video" },
      { kind: "choose", name: "a", play: false },
      { kind: "title", text: "The a" },
    ]);
  });

  test("a URL of the chosen video keeps it: the player does not start it again", () => {
    const step = next(chosenB(), { type: "url changed", name: "b", view: "video" }, EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "b" }, url: "b" });
    expect(step.effects).toEqual([{ kind: "title", text: "The b" }]);
  });

  test("a URL of an id that is not in the list chooses it as it is, with the site's title", () => {
    expect(effects(chosenB(), { type: "url changed", name: "c", view: "video" })).toEqual([
      { kind: "choose", name: "c", play: false },
      { kind: "title", text: SITE },
    ]);
  });

  test("a URL change before the list comes: the list chooses the video of the new URL", () => {
    const moved = next(startProject("b", "video"), { type: "url changed", name: "a", view: "video" }, EN_LABELS);
    expect(moved.effects).toEqual([]);
    expect(next(moved.state, listed(LIBRARY, SITE), EN_LABELS).state).toMatchObject({
      chosen: { kind: "chosen", name: "a" },
      url: "a",
    });
  });

  test("with no site title (no site bundle), the page keeps its title", () => {
    const state = run(startProject("b", "video"), listed(LIBRARY, null));
    expect(title(state, EN_LABELS)).toBeNull();
    expect(effects(state, { type: "chose", name: "a" })).toEqual([{ kind: "choose", name: "a", play: true }]);
  });
});

describe("the title of the page", () => {
  test("is the title of the video or the playlist of the URL, or the site's title for the landing page", () => {
    expect(title(run(startProject("b", "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe("The b");
    expect(title(run(startProject(null, "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe(SITE);
    expect(title(run(startProject("t", "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe("The t playlist");
    expect(title(run(startProject(null, "video"), listed(TWO, SITE)), EN_LABELS)).toBe(SITE);
    // The page of a host has no other page: its playlist has the `localId` of its video.
    expect(title(run(startProject("a", "video"), listed(ONE, SITE)), EN_LABELS)).toBe("The a");
    // A URL of no video in the list: the site's title.
    expect(title(run(startProject("c", "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe(SITE);
  });

  test("is not known while the list loads, and after a crash", () => {
    expect(title(startProject("b", "video"), EN_LABELS)).toBeNull();
    expect(title({ kind: "crashed" }, EN_LABELS)).toBeNull();
  });
});

describe("the title of the page in Portuguese (#1459)", () => {
  test("a pt-BR project titles another view with its Portuguese label; English is the default", () => {
    const strings = uiStrings("pt-BR");
    const labelOf = (view: typeof strings.views extends never ? never : keyof typeof strings.views) =>
      strings.views[view];
    const atB = run(startProject("b", "video"), listed(TWO, SITE));
    expect(title(atB, labelOf)).toBe("The b");
    const step = next(atB, { type: "url changed", name: "b", view: "article" }, labelOf);
    expect(step.effects).toContainEqual({ kind: "title", text: "The b · Artigo" });
    expect(title(step.state, labelOf)).toBe("The b · Artigo");
    expect(title(step.state, EN_LABELS)).toBe("The b · Article");
  });

  test("the first title of a page of another view has its label: the host writes only the video's title (#1943)", () => {
    const strings = uiStrings("pt-BR");
    const step = next(startProject("b", "article"), listed(TWO, SITE), (view) => strings.views[view]);
    expect(step.effects).toContainEqual({ kind: "title", text: "The b · Artigo" });
  });
});
