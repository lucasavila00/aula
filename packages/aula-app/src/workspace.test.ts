import { type Video, uiStrings, viewOf } from "@beff/aula-video";
import { describe, expect, test } from "vitest";

import type { ShownDiagnostic } from "./build/protocol.ts";
import type { Crash } from "./crash.ts";
import { type Effect, next, type Open, start, title, type Workspace, type WorkspaceEvent } from "./workspace.ts";

const video = (name: string): Video => ({ id: name, title: `The ${name}`, sections: [], views: ["video"] });
const TWO = [video("a"), video("b")];
const ONE = [video("a")];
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
const SITE = "The site";

const listed = (videos: readonly Video[], site: string | null | undefined): WorkspaceEvent => ({
  type: "listed",
  result: { _tag: "Right", right: videos },
  site,
});
const FAILED: WorkspaceEvent = { type: "listed", result: { _tag: "Left", left: BROKE }, site: null };

/** The state after each event, from `state`. */
const run = (state: Workspace, ...events: WorkspaceEvent[]): Workspace =>
  events.reduce((now, event) => next(now, event, (view) => viewOf(view).label).state, state);

/** The effects of `event` in `state`. */
const effects = (state: Workspace, event: WorkspaceEvent): readonly Effect[] => next(state, event, (view) => viewOf(view).label).effects;

/** `state`, which must be open. */
const open = (state: Workspace): Open => {
  if (state.kind !== "open") throw new Error("the app crashed");
  return state;
};

/** The module's files, listed with two videos, and `b` chosen by a click. */
const chosenB = (): Open => open(run(start(null, "video"), listed(TWO, SITE), { type: "chose", name: "b" }));

/** One state of each kind of list and choice, and the crashed state. */
const states = (): Workspace[] => {
  const opening = start(null, "video");
  return [opening, start("b", "video"), chosenB(), { ...opening, list: { kind: "failed", errors: BROKE } }, { kind: "crashed" }];
};

/** The open states of `states`. */
const opens = (): Open[] => states().filter((state): state is Open => state.kind === "open");

/** Every kind of event. */
const EVENTS: WorkspaceEvent[] = [
  { type: "module changed" },
  listed(TWO, SITE),
  listed(ONE, SITE),
  listed([], SITE),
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
      const step = next(crashed, event, (view) => viewOf(view).label);
      expect(step.state).toBe(crashed);
      expect(step.effects).toEqual(event.type === "crashed" ? [{ kind: "later", crash: CRASH }] : []);
    }
  });

  test("a crash stops the app from any open state", () => {
    for (const state of opens()) {
      expect(next(state, { type: "crashed", crash: CRASH }, (view) => viewOf(view).label)).toEqual({
        state: { kind: "crashed" },
        effects: [{ kind: "stop", crash: CRASH }],
      });
    }
  });

  // A stale site bundle (#1314): the reload screen, not the error screen, and the errors of the
  // stopped work after it (a closed pool) change nothing.
  test("a stale bundle stops the app with the stale screen, and no later event changes it", () => {
    for (const state of opens()) {
      expect(next(state, { type: "stale" }, (view) => viewOf(view).label)).toEqual({ state: { kind: "stale" }, effects: [{ kind: "stale" }] });
    }
    const stale: Workspace = { kind: "stale" };
    for (const event of [...EVENTS, { type: "stale" } as WorkspaceEvent]) {
      expect(next(stale, event, (view) => viewOf(view).label)).toEqual({ state: stale, effects: [] });
    }
  });

  test("a change of the module's files keeps the state: the build makes its chapters again", () => {
    for (const state of opens()) {
      expect(next(state, { type: "module changed" }, (view) => viewOf(view).label)).toEqual({ state, effects: [{ kind: "refresh" }] });
    }
  });

  test("a list that came already changes nothing", () => {
    for (const state of opens().filter((one) => one.list.kind !== "loading")) {
      const step = next(state, listed(ONE, SITE), (view) => viewOf(view).label);
      expect(step.state).toBe(state);
      expect(step.effects).toEqual([]);
    }
  });

  test("a click on a video chooses it, to play, and its URL is the page's URL", () => {
    for (const state of opens()) {
      expect(next(state, { type: "chose", name: "a" }, (view) => viewOf(view).label).state).toEqual({
        ...state,
        chosen: { kind: "chosen", name: "a", play: true },
        url: "a",
        view: "video",
      });
    }
  });
});

describe("the choice when the list comes", () => {
  test("at the start, the first video is chosen, paused, and the page shows the list", () => {
    const step = next(start(null, "video"), listed(TWO, SITE), (view) => viewOf(view).label);
    expect(step.state).toMatchObject({
      list: { kind: "listed", videos: TWO },
      chosen: { kind: "chosen", name: "a", play: false },
    });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", videos: TWO } },
      { kind: "choose", name: "a", play: false },
      { kind: "title", text: SITE },
    ]);
  });

  test("the URL of a video opens it, paused, with its title, and the URL stays", () => {
    const step = next(start("b", "video"), listed(TWO, SITE), (view) => viewOf(view).label);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "b", play: false }, url: "b" });
    expect(step.effects).toEqual([
      { kind: "show", list: { kind: "listed", videos: TWO } },
      { kind: "choose", name: "b", play: false },
      { kind: "title", text: "The b" },
    ]);
  });

  test("a video of the page's URL that is not in the list: the first one is chosen", () => {
    expect(next(start("c", "video"), listed(TWO, SITE), (view) => viewOf(view).label).state).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false } });
  });

  test("an empty list, or a list that failed, chooses no video", () => {
    const empty = next(start("b", "video"), listed([], SITE), (view) => viewOf(view).label);
    expect(empty.state).toMatchObject({ list: { kind: "listed", videos: [] }, chosen: { kind: "none" } });
    expect(empty.effects).toEqual([
      { kind: "show", list: { kind: "listed", videos: [] } },
      { kind: "title", text: SITE },
    ]);
    const failed = next(start("b", "video"), FAILED, (view) => viewOf(view).label);
    expect(failed.state).toMatchObject({ list: { kind: "failed", errors: BROKE }, chosen: { kind: "none" } });
    expect(failed.effects).toEqual([{ kind: "show", list: { kind: "failed", errors: BROKE } }]);
  });
});

describe("the URL and the title", () => {
  test("a click on another video puts its URL in the history, and its title, and plays it", () => {
    const listedAtRoot = run(start(null, "video"), listed(TWO, SITE));
    expect(effects(listedAtRoot, { type: "chose", name: "b" })).toEqual([
      { kind: "push", name: "b" },
      { kind: "title", text: "The b" },
      { kind: "choose", name: "b", play: true },
    ]);
  });

  test("a click on the chosen video plays it, and the build does not start again", () => {
    // At the list, the first video is chosen: a click on it puts its URL in the history.
    expect(effects(run(start(null, "video"), listed(TWO, SITE)), { type: "chose", name: "a" })).toEqual([
      { kind: "push", name: "a" },
      { kind: "title", text: "The a" },
      { kind: "play" },
    ]);
    // At its own URL, the URL stays.
    expect(effects(chosenB(), { type: "chose", name: "b" })).toEqual([
      { kind: "title", text: "The b" },
      { kind: "play" },
    ]);
  });

  test("back to the list chooses the first video, paused, with the site's title", () => {
    const step = next(chosenB(), { type: "url changed", name: null, view: "video" }, (view) => viewOf(view).label);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false }, url: null });
    expect(step.effects).toEqual([
      { kind: "choose", name: "a", play: false },
      { kind: "title", text: SITE },
    ]);
  });

  test("back and forward to a video choose it, paused, with its title", () => {
    const atRoot = run(chosenB(), { type: "url changed", name: null, view: "video" });
    const step = next(atRoot, { type: "url changed", name: "b", view: "video" }, (view) => viewOf(view).label);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "b", play: false }, url: "b" });
    expect(step.effects).toEqual([
      { kind: "choose", name: "b", play: false },
      { kind: "title", text: "The b" },
    ]);
  });

  test("a URL of the chosen video keeps it: the player does not start it again", () => {
    // At the list, the first video is chosen: its own URL keeps it.
    const step = next(run(start(null, "video"), listed(TWO, SITE)), { type: "url changed", name: "a", view: "video" }, (view) => viewOf(view).label);
    expect(step.state).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false }, url: "a" });
    expect(step.effects).toEqual([{ kind: "title", text: "The a" }]);
  });

  test("a URL of a video that is not in the list chooses the first video", () => {
    expect(effects(chosenB(), { type: "url changed", name: "c", view: "video" })).toEqual([
      { kind: "choose", name: "a", play: false },
      { kind: "title", text: SITE },
    ]);
  });

  test("a URL change before the list comes: the list chooses the video of the new URL", () => {
    const moved = next(start("b", "video"), { type: "url changed", name: "a", view: "video" }, (view) => viewOf(view).label);
    expect(moved.effects).toEqual([]);
    expect(next(moved.state, listed(TWO, SITE), (view) => viewOf(view).label).state).toMatchObject({ chosen: { kind: "chosen", name: "a" }, url: "a" });
  });

  test("with no site title (no site bundle), the page keeps its title", () => {
    const state = run(start("b", "video"), listed(TWO, null));
    expect(title(state, (view) => viewOf(view).label)).toBeNull();
    expect(effects(state, { type: "chose", name: "a" })).toEqual([
      { kind: "push", name: "a" },
      { kind: "choose", name: "a", play: true },
    ]);
  });
});

describe("the title of the page", () => {
  test("is the title of the video of the URL, or the site's title for the list", () => {
    expect(title(run(start("b", "video"), listed(TWO, SITE)), (view) => viewOf(view).label)).toBe("The b");
    expect(title(run(start(null, "video"), listed(TWO, SITE)), (view) => viewOf(view).label)).toBe(SITE);
    // A URL of no video in the list: the site's title.
    expect(title(run(start("c", "video"), listed(TWO, SITE)), (view) => viewOf(view).label)).toBe(SITE);
  });

  test("is not known while the list loads, after a list that failed, and after a crash", () => {
    expect(title(start("b", "video"), (view) => viewOf(view).label)).toBeNull();
    expect(title(run(start("b", "video"), FAILED), (view) => viewOf(view).label)).toBeNull();
    expect(title({ kind: "crashed" }, (view) => viewOf(view).label)).toBeNull();
  });
});

describe("the views of a video (#1281)", () => {
  test("a move to the article of the chosen video shows the article and keeps the video; back shows the player", () => {
    const listedB = run(start("b", "video"), listed(TWO, SITE));
    const step = next(listedB, { type: "url changed", name: "b", view: "article" }, (view) => viewOf(view).label);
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
    const article = run(run(start("b", "video"), listed(TWO, SITE)), { type: "url changed", name: "a", view: "article" });
    expect(article).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false }, view: "article" });
    expect(effects(article, { type: "chose", name: "a" })).toEqual([
      { kind: "push", name: "a" },
      { kind: "title", text: "The a" },
      { kind: "play" },
    ]);
  });

  test("a page that opens on an article shows it while the list loads", () => {
    const opening = start("b", "article");
    expect(next(opening, listed(TWO, SITE), (view) => viewOf(view).label).state).toMatchObject({ url: "b", view: "article" });
    expect(title(run(opening, listed(TWO, SITE)), (view) => viewOf(view).label)).toBe("The b · Article");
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
    expect(title(step.state, (view) => viewOf(view).label)).toBe("The b · Article");
  });
});
