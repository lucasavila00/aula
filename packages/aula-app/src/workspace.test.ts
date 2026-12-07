import type { Diagnostic } from "@beff/aula-core/text";
import type { Video } from "@beff/aula-project";
import { describe, expect, test } from "vitest";

import type { Crash } from "./crash.ts";
import { next, type Open, type Source, start, type Workspace, type WorkspaceEvent } from "./workspace.ts";

/** The files of a source: a name is enough here. */
type Files = string;

const video = (name: string): Video => ({ name, title: name });
const TWO = [video("a"), video("b")];
const ONE = [video("a")];
const BROKE: Diagnostic[] = [
  { severity: "error", message: "broke", location: { file: "index.ts", line: 1, col: 1 }, stack: [], related: [] },
];
const CRASH: Crash = { message: "boom", place: null, stack: [] };

const zip = (files: Files): Source<Files> => ({ kind: "zip", name: files, files });
const listed = (source: Source<Files>, videos: readonly Video[]): WorkspaceEvent<Files> => ({
  type: "listed",
  source,
  result: { _tag: "Right", right: videos },
});

/** The state after each event, from `state`. */
const run = (state: Workspace<Files>, ...events: WorkspaceEvent<Files>[]): Workspace<Files> =>
  events.reduce(next, state);

/** The source of an open state. */
const sourceOf = (state: Workspace<Files>): Source<Files> => {
  if (state.kind !== "open") throw new Error("the app crashed");
  return state.source;
};

/** The module's files, listed with two videos, and `b` chosen. */
const chosenB = (): Open<Files> => {
  const opening = start<Files>();
  const state = run(opening, listed(opening.source, TWO), { type: "chose", name: "b", play: true });
  if (state.kind !== "open") throw new Error("the app crashed");
  return state;
};

/** The open states of `states`. */
const opens = (): Open<Files>[] => states().filter((state): state is Open<Files> => state.kind === "open");

/** One state of each kind of list and choice, and the crashed state. */
const states = (): Workspace<Files>[] => {
  const opening = start<Files>();
  const other = zip("z");
  return [
    opening,
    { ...opening, chosen: { kind: "chosen", name: "b", play: false } },
    chosenB(),
    { ...chosenB(), source: other, list: { kind: "loading", play: true } },
    { ...opening, list: { kind: "failed", errors: BROKE } },
    { kind: "crashed" },
  ];
};

/** Every kind of event, for `state`: a list for its own source and for another one. */
const events = (state: Workspace<Files>): WorkspaceEvent<Files>[] => {
  const own = state.kind === "open" ? state.source : zip("own");
  return [
    { type: "opened", source: zip("new") },
    { type: "module changed" },
    listed(own, TWO),
    listed(own, ONE),
    listed(own, []),
    { type: "listed", source: own, result: { _tag: "Left", left: BROKE } },
    listed(zip("old"), TWO),
    { type: "chose", name: "a", play: true },
    { type: "crashed", crash: CRASH },
  ];
};

describe("the rules, for each state and each event", () => {
  test("after a crash, no event changes the state", () => {
    const crashed: Workspace<Files> = { kind: "crashed" };
    for (const event of events(crashed)) expect(next(crashed, event)).toBe(crashed);
  });

  test("a crash stops the app from any state", () => {
    for (const state of states()) expect(next(state, { type: "crashed", crash: CRASH })).toEqual({ kind: "crashed" });
  });

  test("a zip that opens is the new source in any open state: its list loads, and the choice stays", () => {
    for (const state of opens()) {
      const source = zip("new");
      expect(next(state, { type: "opened", source })).toEqual({
        kind: "open",
        source,
        list: { kind: "loading", play: true },
        chosen: state.chosen,
      });
    }
  });

  test("a change of the module's files: the page goes back to them from a zip, and else nothing changes", () => {
    for (const state of opens().filter((one) => one.source.kind === "module")) {
      expect(next(state, { type: "module changed" })).toBe(state);
    }
    for (const state of opens().filter((one) => one.source.kind === "zip")) {
      expect(next(state, { type: "module changed" })).toEqual({
        ...state,
        source: { kind: "module" },
        list: { kind: "loading", play: false },
      });
    }
  });

  test("a list for another source, or a list that came already, changes nothing", () => {
    for (const state of opens()) expect(next(state, listed(zip("old"), TWO))).toBe(state);
    for (const state of opens().filter((one) => one.list.kind !== "loading")) {
      expect(next(state, listed(state.source, ONE))).toBe(state);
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
    const opening = start<Files>();
    expect(next(opening, listed(opening.source, TWO))).toMatchObject({
      list: { kind: "listed", videos: TWO },
      chosen: { kind: "chosen", name: "a", play: false },
    });
  });

  test("a zip with one video plays it", () => {
    const source = zip("one");
    expect(run(chosenB(), { type: "opened", source }, listed(source, ONE))).toMatchObject({
      chosen: { kind: "chosen", name: "a", play: true },
    });
  });

  test("the chosen video that is in the new list is chosen again (#806)", () => {
    const source = zip("two");
    expect(run(chosenB(), { type: "opened", source }, listed(source, TWO))).toMatchObject({
      chosen: { kind: "chosen", name: "b", play: false },
    });
  });

  test("a chosen video that is not in the new list: the first one is chosen", () => {
    const source = zip("other");
    const others = [video("c"), video("d")];
    expect(run(chosenB(), { type: "opened", source }, listed(source, others))).toMatchObject({
      chosen: { kind: "chosen", name: "c", play: false },
    });
  });

  test("an empty list, or a list that failed, chooses no video", () => {
    const source = zip("empty");
    expect(run(chosenB(), { type: "opened", source }, listed(source, []))).toMatchObject({
      list: { kind: "listed", videos: [] },
      chosen: { kind: "none" },
    });
    expect(
      run(chosenB(), { type: "opened", source }, { type: "listed", source, result: { _tag: "Left", left: BROKE } }),
    ).toMatchObject({ list: { kind: "failed", errors: BROKE }, chosen: { kind: "none" } });
  });
});

describe("sequences", () => {
  test("the same zip opened again: the chosen video is chosen again on the new files (#806)", () => {
    const first = zip("demo");
    const again = zip("demo");
    let state = run(start<Files>(), { type: "opened", source: first }, listed(first, TWO));
    state = run(state, { type: "chose", name: "b", play: true }, { type: "opened", source: again });
    expect(sourceOf(state)).toBe(again);
    // The list of the first open is late: it is dropped.
    expect(next(state, listed(first, TWO))).toBe(state);
    expect(next(state, listed(again, TWO))).toMatchObject({ chosen: { kind: "chosen", name: "b", play: false } });
  });

  test("an old list that comes after a new open is dropped", () => {
    const opening = start<Files>();
    const source = zip("new");
    const state = run(opening, { type: "opened", source });
    expect(next(state, listed(opening.source, TWO))).toBe(state);
  });

  test("an edit of the module's files after a zip opened: the page lists the module's files again", () => {
    const source = zip("z");
    const state = run(chosenB(), { type: "opened", source }, listed(source, ONE), { type: "module changed" });
    const back = sourceOf(state);
    expect(back).toEqual({ kind: "module" });
    expect(next(state, listed(back, TWO))).toMatchObject({ chosen: { kind: "chosen", name: "a", play: false } });
  });
});
