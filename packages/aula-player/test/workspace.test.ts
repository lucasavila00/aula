import { type Listing, type Series, type Video, type ViewName, uiStrings } from "aula-site";
import { describe, expect, test } from "vitest";

import type { ShownDiagnostic } from "../src/build/protocol.ts";
import type { Crash } from "../src/crash.ts";
import { type Effect, next, type Open, start, title, type Workspace, type WorkspaceEvent } from "../src/workspace.ts";

const video = (name: string): Video => ({
  id: name,
  title: `The ${name}`,
  description: null,
  chapters: 2,
  views: ["video"],
});
const series = (id: string, videos: Video[]): Series => ({ id, title: `The ${id} series`, description: null, videos });
const SITE = "The site";
const listing = (root: Listing["root"], ...all: Series[]): Listing => ({
  root,
  title: SITE,
  description: null,
  series: all,
});
/** A root series of two videos. */
const TWO = listing("series", series("s", [video("a"), video("b")]));
/** A root video. */
const ONE = listing("video", series("a", [video("a")]));
/** A library of two series: `s` (`a`, `b`) and `t` (`d`). */
const LIBRARY = listing("library", series("s", [video("a"), video("b")]), series("t", [video("d")]));
const EMPTY = listing("series");
const BROKE: ShownDiagnostic[] = [
  {
    severity: "error",
    message: "broke",
    location: { file: "index.ts", line: 1, col: 1 },
    stack: [],
    related: [],
    text: "error broke",
  },
];
const CRASH: Crash = { message: "boom", place: null, stack: [] };
const EN_LABELS = (view: ViewName): string => uiStrings("en").views[view];

const listed = (right: Listing, site: string | null | undefined): WorkspaceEvent => ({
  type: "listed",
  result: { _tag: "Right", right },
  site,
});
const FAILED: WorkspaceEvent = { type: "listed", result: { _tag: "Left", left: BROKE }, site: null };

/** The state after each event, from `state`. */
const run = (state: Workspace, ...events: WorkspaceEvent[]): Workspace =>
  events.reduce((now, event) => next(now, event, EN_LABELS).state, state);

/** The effects of `event` in `state`. */
const effects = (state: Workspace, event: WorkspaceEvent): readonly Effect[] => next(state, event, EN_LABELS).effects;

/** `state`, which must be open. */
const open = (state: Workspace): Open => {
  if (state.kind !== "open") throw new Error("the app crashed");
  return state;
};

/** The module's files, listed as a library, and `b` chosen by a click on the landing page. */
const chosenB = (): Open => open(run(start(null, "video"), listed(LIBRARY, SITE), { type: "chose", name: "b" }));

/** One state of each kind of list and choice, and the crashed state. */
const states = (): Workspace[] => {
  const opening = start(null, "video");
  return [
    opening,
    start("b", "video"),
    chosenB(),
    { ...opening, list: { kind: "failed", errors: BROKE } },
    { kind: "crashed" },
  ];
};

/** The open states of `states`. */
const opens = (): Open[] => states().filter((state): state is Open => state.kind === "open");

/** Every kind of event. */
const EVENTS: WorkspaceEvent[] = [
  { type: "module changed" },
  listed(TWO, SITE),
  listed(ONE, SITE),
  listed(LIBRARY, SITE),
  listed(EMPTY, SITE),
  FAILED,
  { type: "chose", name: "a" },
  { type: "url changed", name: "b", view: "video" },
  { type: "url changed", name: null, view: "video" },
  { type: "crashed", crash: CRASH },
];

describe("the rules, for each state and each event", () => {
  test("after a crash, no event changes the state; a later error goes to the bug report", () => {
    const crashed: Workspace = { kind: "crashed" };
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

  // A stale site bundle (#1314): the reload screen, not the error screen, and the errors of the
  // stopped work after it (a closed pool) change nothing.
  test("a stale bundle stops the app with the stale screen, and no later event changes it", () => {
    for (const state of opens()) {
      expect(next(state, { type: "stale" }, EN_LABELS)).toEqual({
        state: { kind: "stale" },
        effects: [{ kind: "stale" }],
      });
    }
    const stale: Workspace = { kind: "stale" };
    for (const event of [...EVENTS, { type: "stale" } as WorkspaceEvent]) {
      expect(next(stale, event, EN_LABELS)).toEqual({ state: stale, effects: [] });
    }
  });

  test("a change of the module's files keeps the state: the build makes its chapters again", () => {
    for (const state of opens()) {
      expect(next(state, { type: "module changed" }, EN_LABELS)).toEqual({ state, effects: [{ kind: "refresh" }] });
    }
  });

  test("a list that came already changes nothing", () => {
    for (const state of opens().filter((one) => one.list.kind !== "loading")) {
      const step = next(state, listed(ONE, SITE), EN_LABELS);
      expect(step.state).toBe(state);
      expect(step.effects).toEqual([]);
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
  test("at the root of a library, the landing page shows: no video is chosen, and the title is the site's", () => {
    const step = next(start(null, "video"), listed(LIBRARY, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ list: { kind: "listed", listing: LIBRARY }, chosen: { kind: "none" } });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", listing: LIBRARY } },
      { kind: "view", view: "list" },
      { kind: "title", text: SITE },
    ]);
  });

  test("at the root of a series, its page shows with its title, and no video is chosen", () => {
    const step = next(start(null, "video"), listed(TWO, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "none" } });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", listing: TWO } },
      { kind: "view", view: "list" },
      { kind: "title", text: "The s series" },
    ]);
  });

  test("the URL of a series of a library shows its page, and no video is chosen", () => {
    const step = next(start("t", "video"), listed(LIBRARY, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "none" }, url: "t" });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", listing: LIBRARY } },
      { kind: "view", view: "list" },
      { kind: "title", text: "The t series" },
    ]);
  });

  test("at the root of a root video, the video is chosen, paused, in the player", () => {
    const step = next(start(null, "video"), listed(ONE, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false } });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", listing: ONE } },
      { kind: "choose", name: "a", play: false },
      { kind: "title", text: "The a" },
    ]);
  });

  test("the URL of a video opens it, paused, with its title, and the URL stays", () => {
    const step = next(start("d", "video"), listed(LIBRARY, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "d", play: false }, url: "d" });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", listing: LIBRARY } },
      { kind: "choose", name: "d", play: false },
      { kind: "title", text: "The d" },
    ]);
  });

  test("an id of the page's URL that is not in the list is chosen as it is: its build shows it", () => {
    const step = next(start("c", "video"), listed(LIBRARY, SITE), EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "c", play: false } });
    expect(step.effects).toContainEqual({ kind: "choose", name: "c", play: false });
  });

  test("an empty list at the root, or a list that failed, chooses no video", () => {
    const empty = next(start(null, "video"), listed(EMPTY, SITE), EN_LABELS);
    expect(empty.state).toMatchObject({ list: { kind: "listed", listing: EMPTY }, chosen: { kind: "none" } });
    expect(empty.effects).toEqual([
      { kind: "show", list: { kind: "listed", listing: EMPTY } },
      { kind: "title", text: SITE },
    ]);
    const failed = next(start("b", "video"), FAILED, EN_LABELS);
    expect(failed.state).toMatchObject({ list: { kind: "failed", errors: BROKE }, chosen: { kind: "none" } });
    expect(failed.effects).toEqual([{ kind: "show", list: { kind: "failed", errors: BROKE } }]);
  });
});

describe("the URL and the title", () => {
  test("a click on a card of the landing page shows the player, puts its URL in the history, and plays it", () => {
    const landing = run(start(null, "video"), listed(LIBRARY, SITE));
    expect(effects(landing, { type: "chose", name: "b" })).toEqual([
      { kind: "view", view: "video" },
      { kind: "push", name: "b" },
      { kind: "title", text: "The b" },
      { kind: "choose", name: "b", play: true },
    ]);
  });

  test("a click on another video in the player puts its URL in the history, and plays it", () => {
    expect(effects(chosenB(), { type: "chose", name: "a" })).toEqual([
      { kind: "push", name: "a" },
      { kind: "title", text: "The a" },
      { kind: "choose", name: "a", play: true },
    ]);
  });

  test("a click on the chosen video plays it, and the build does not start again", () => {
    // At its own URL, the URL stays.
    expect(effects(chosenB(), { type: "chose", name: "b" })).toEqual([
      { kind: "title", text: "The b" },
      { kind: "play" },
    ]);
    // On the landing page, the chosen video stays: a click on it shows the player and its URL.
    const landing = run(chosenB(), { type: "url changed", name: null, view: "video" });
    expect(effects(landing, { type: "chose", name: "b" })).toEqual([
      { kind: "view", view: "video" },
      { kind: "push", name: "b" },
      { kind: "title", text: "The b" },
      { kind: "play" },
    ]);
  });

  test("back to the landing page shows it and keeps the chosen video, with the site's title", () => {
    const step = next(chosenB(), { type: "url changed", name: null, view: "video" }, EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "b" }, url: null });
    expect(step.effects).toEqual([
      { kind: "view", view: "list" },
      { kind: "title", text: SITE },
    ]);
  });

  test("a link to the page of a series shows it, with its title, and keeps the chosen video", () => {
    const step = next(chosenB(), { type: "url changed", name: "t", view: "video" }, EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "b" }, url: "t" });
    expect(step.effects).toEqual([
      { kind: "view", view: "list" },
      { kind: "title", text: "The t series" },
    ]);
  });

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
    const moved = next(start("b", "video"), { type: "url changed", name: "a", view: "video" }, EN_LABELS);
    expect(moved.effects).toEqual([]);
    expect(next(moved.state, listed(LIBRARY, SITE), EN_LABELS).state).toMatchObject({
      chosen: { kind: "chosen", name: "a" },
      url: "a",
    });
  });

  test("with no site title (no site bundle), the page keeps its title", () => {
    const state = run(start("b", "video"), listed(LIBRARY, null));
    expect(title(state, EN_LABELS)).toBeNull();
    expect(effects(state, { type: "chose", name: "a" })).toEqual([
      { kind: "push", name: "a" },
      { kind: "choose", name: "a", play: true },
    ]);
  });
});

describe("the title of the page", () => {
  test("is the title of the video or the series of the URL, or the site's title for the landing page", () => {
    expect(title(run(start("b", "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe("The b");
    expect(title(run(start(null, "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe(SITE);
    expect(title(run(start("t", "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe("The t series");
    expect(title(run(start(null, "video"), listed(TWO, SITE)), EN_LABELS)).toBe("The s series");
    // A URL of no video in the list: the site's title.
    expect(title(run(start("c", "video"), listed(LIBRARY, SITE)), EN_LABELS)).toBe(SITE);
  });

  test("is not known while the list loads, after a list that failed, and after a crash", () => {
    expect(title(start("b", "video"), EN_LABELS)).toBeNull();
    expect(title(run(start("b", "video"), FAILED), EN_LABELS)).toBeNull();
    expect(title({ kind: "crashed" }, EN_LABELS)).toBeNull();
  });
});

describe("the views of a video (#1281)", () => {
  test("a move to the article of the chosen video shows the article and keeps the video; back shows the player", () => {
    const listedB = run(start("b", "video"), listed(TWO, SITE));
    const step = next(listedB, { type: "url changed", name: "b", view: "article" }, EN_LABELS);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "b" }, url: "b", view: "article" });
    expect(step.effects).toEqual([
      { kind: "view", view: "article" },
      { kind: "title", text: "The b · Article" },
    ]);
    expect(effects(step.state, { type: "url changed", name: "b", view: "video" })).toEqual([
      { kind: "view", view: "video" },
      { kind: "title", text: "The b" },
    ]);
  });

  test("the article of another video chooses that video, paused; a click on a video opens its player", () => {
    const article = run(run(start("b", "video"), listed(LIBRARY, SITE)), {
      type: "url changed",
      name: "a",
      view: "article",
    });
    expect(article).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false }, view: "article" });
    expect(effects(article, { type: "chose", name: "a" })).toEqual([
      { kind: "view", view: "video" },
      { kind: "push", name: "a" },
      { kind: "title", text: "The a" },
      { kind: "play" },
    ]);
  });

  test("a page that opens on an article shows it while the list loads", () => {
    const opening = start("b", "article");
    expect(next(opening, listed(TWO, SITE), EN_LABELS).state).toMatchObject({ url: "b", view: "article" });
    expect(title(run(opening, listed(TWO, SITE)), EN_LABELS)).toBe("The b · Article");
  });
});

describe("the title of the page in Portuguese (#1459)", () => {
  test("a pt-BR root titles another view with its Portuguese label; English is the default", () => {
    const strings = uiStrings("pt-BR");
    const labelOf = (view: typeof strings.views extends never ? never : keyof typeof strings.views) =>
      strings.views[view];
    const atB = run(start("b", "video"), listed(TWO, SITE));
    expect(title(atB, labelOf)).toBe("The b");
    const step = next(atB, { type: "url changed", name: "b", view: "article" }, labelOf);
    expect(step.effects).toContainEqual({ kind: "title", text: "The b · Artigo" });
    expect(title(step.state, labelOf)).toBe("The b · Artigo");
    expect(title(step.state, EN_LABELS)).toBe("The b · Article");
  });
});
