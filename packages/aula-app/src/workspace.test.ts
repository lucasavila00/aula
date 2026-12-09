import type { Diagnostic } from "@beff/aula-core/text";
import type { Video } from "@beff/aula-project";
import { describe, expect, test } from "vitest";

import type { Crash } from "./crash.ts";
import { next, type Open, start, type Workspace, type WorkspaceEvent } from "./workspace.ts";

const video = (name: string): Video => ({ id: name, title: name, sections: [] });
const TWO = [video("a"), video("b")];
const ONE = [video("a")];
const BROKE: Diagnostic[] = [
  { severity: "error", message: "broke", location: { file: "index.ts", line: 1, col: 1 }, stack: [], related: [] },
];
const CRASH: Crash = { message: "boom", place: null, stack: [] };

const listed = (videos: readonly Video[]): WorkspaceEvent => ({
  type: "listed",
  result: { _tag: "Right", right: videos },
});

/** The state after each event, from `state`. */
const run = (state: Workspace, ...events: WorkspaceEvent[]): Workspace => events.reduce(next, state);

/** The module's files, listed with two videos, and `b` chosen. */
const chosenB = (): Open => {
  const state = run(start(), listed(TWO), { type: "chose", name: "b", play: true });
  if (state.kind !== "open") throw new Error("the app crashed");
  return state;
};

/** The open states of `states`. */
const opens = (): Open[] => states().filter((state): state is Open => state.kind === "open");

/** One state of each kind of list and choice, and the crashed state. */
const states = (): Workspace[] => {
  const opening = start();
  return [
    opening,
    { ...opening, chosen: { kind: "chosen", name: "b", play: false } },
    chosenB(),
    { ...opening, list: { kind: "failed", errors: BROKE } },
    { kind: "crashed" },
  ];
};

/** Every kind of event. */
const EVENTS: WorkspaceEvent[] = [
  { type: "module changed" },
  listed(TWO),
  listed(ONE),
  listed([]),
  { type: "listed", result: { _tag: "Left", left: BROKE } },
  { type: "chose", name: "a", play: true },
  { type: "crashed", crash: CRASH },
];

describe("the rules, for each state and each event", () => {
  test("after a crash, no event changes the state", () => {
    const crashed: Workspace = { kind: "crashed" };
    for (const event of EVENTS) expect(next(crashed, event)).toBe(crashed);
  });

  test("a crash stops the app from any state", () => {
    for (const state of states()) expect(next(state, { type: "crashed", crash: CRASH })).toEqual({ kind: "crashed" });
  });

  test("a change of the module's files changes nothing: the build makes its chapters again", () => {
    for (const state of opens()) expect(next(state, { type: "module changed" })).toBe(state);
  });

  test("a list that came already changes nothing", () => {
    for (const state of opens().filter((one) => one.list.kind !== "loading")) {
      expect(next(state, listed(ONE))).toBe(state);
    }
  });

  test("a click on a video chooses it in any open state", () => {
    for (const state of opens()) {
      expect(next(state, { type: "chose", name: "a", play: true })).toEqual({
        ...state,
        chosen: { kind: "chosen", name: "a", play: true },
      });
    }
  });
});

describe("the choice when the list comes", () => {
  test("at the start, the first video is chosen, paused", () => {
    expect(next(start(), listed(TWO))).toMatchObject({
      list: { kind: "listed", videos: TWO },
      chosen: { kind: "chosen", name: "a", play: false },
    });
  });

  test("the video of the page's URL that is in the list is chosen, paused", () => {
    expect(next(start("b"), listed(TWO))).toMatchObject({ chosen: { kind: "chosen", name: "b", play: false } });
  });

  test("a video of the page's URL that is not in the list: the first one is chosen", () => {
    expect(next(start("c"), listed(TWO))).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false } });
  });

  test("an empty list, or a list that failed, chooses no video", () => {
    expect(next(start("b"), listed([]))).toMatchObject({
      list: { kind: "listed", videos: [] },
      chosen: { kind: "none" },
    });
    expect(next(start("b"), { type: "listed", result: { _tag: "Left", left: BROKE } })).toMatchObject({
      list: { kind: "failed", errors: BROKE },
      chosen: { kind: "none" },
    });
  });
});
