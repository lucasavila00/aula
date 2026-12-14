import type { Diagnostic } from "@beff/aula-core/text";
import { describe, expect, test } from "vitest";

import { building, errorsOf, type Facts, IDLE, type Loop, type LoopEvent, next } from "../src/build-loop.ts";

const broke = (message: string): Diagnostic => ({
  severity: "error",
  message,
  location: { file: "demo.ts", line: 1, col: 1 },
  stack: [],
  related: [],
});
const OLD = [broke("old")];
const NEW = [broke("new")];

const facts = (step: boolean, speaking: boolean): Facts => ({ step, speaking });

/** Every kind of event, with each value of its facts. */
const events = (): LoopEvent[] => [
  ...[true, false].flatMap((step) =>
    [true, false].flatMap((speaking): LoopEvent[] => [
      { type: "seek", facts: facts(step, speaking) },
      { type: "stepped", facts: facts(step, speaking) },
      { type: "spoken", facts: facts(step, speaking) },
    ]),
  ),
  { type: "refresh" },
  { type: "halt" },
  { type: "loaded" },
  { type: "failed", errors: NEW },
  { type: "crashed" },
];

/** One state of each kind (two of `loading`). */
const states = (): Loop[] => [
  { kind: "loading", stale: false, errors: OLD },
  { kind: "loading", stale: true, errors: OLD },
  { kind: "working", errors: OLD },
  { kind: "settling", errors: OLD },
  IDLE,
  { kind: "failed", errors: OLD },
  { kind: "halted" },
];

/** The state after each event, from `loop`. */
const run = (loop: Loop, ...sent: LoopEvent[]): Loop => sent.reduce(next, loop);

describe("the rules, for each state and each event", () => {
  test("`halted` is final", () => {
    for (const event of events()) expect(next({ kind: "halted" }, event)).toEqual({ kind: "halted" });
  });

  test("a halt or an error that went up halts the build from any state", () => {
    for (const loop of states()) {
      expect(next(loop, { type: "halt" })).toEqual({ kind: "halted" });
      expect(next(loop, { type: "crashed" })).toEqual({ kind: "halted" });
    }
  });

  test("an edit loads again from any state but `halted`, and keeps the errors on the page until the pass ends", () => {
    expect(states().map((loop) => next(loop, { type: "refresh" }))).toEqual([
      { kind: "loading", stale: true, errors: OLD },
      { kind: "loading", stale: true, errors: OLD },
      { kind: "loading", stale: false, errors: OLD },
      { kind: "loading", stale: false, errors: OLD },
      { kind: "loading", stale: false, errors: [] },
      { kind: "loading", stale: false, errors: OLD },
      { kind: "halted" },
    ]);
  });

  test("a load that ends goes to `working`; a load with an edit during it starts again", () => {
    expect(next({ kind: "loading", stale: false, errors: OLD }, { type: "loaded" })).toEqual({
      kind: "working",
      errors: OLD,
    });
    expect(next({ kind: "loading", stale: true, errors: OLD }, { type: "loaded" })).toEqual({
      kind: "loading",
      stale: false,
      errors: OLD,
    });
    expect(next({ kind: "loading", stale: false, errors: OLD }, { type: "failed", errors: NEW })).toEqual({
      kind: "failed",
      errors: NEW,
    });
    expect(next({ kind: "loading", stale: true, errors: OLD }, { type: "failed", errors: NEW })).toEqual({
      kind: "loading",
      stale: false,
      errors: OLD,
    });
  });

  test("in `loading`, a seek, a step and a speech change nothing", () => {
    for (const loop of states().filter((one) => one.kind === "loading")) {
      for (const event of events().filter((one) => ["seek", "stepped", "spoken"].includes(one.type))) {
        expect(next(loop, event)).toBe(loop);
      }
    }
  });

  test("in `working`, a step that ends goes to the next step, to the wait for the speeches, or to the end", () => {
    const working: Loop = { kind: "working", errors: OLD };
    expect(next(working, { type: "stepped", facts: facts(true, true) })).toEqual(working);
    expect(next(working, { type: "stepped", facts: facts(true, false) })).toEqual(working);
    expect(next(working, { type: "stepped", facts: facts(false, true) })).toEqual({ kind: "settling", errors: OLD });
    expect(next(working, { type: "stepped", facts: facts(false, false) })).toEqual(IDLE);
    expect(next(working, { type: "failed", errors: NEW })).toEqual({ kind: "failed", errors: NEW });
    // The loop sees a seek before its next step; a speech does not stop it.
    for (const event of events().filter((one) => one.type === "seek" || one.type === "spoken")) {
      expect(next(working, event)).toBe(working);
    }
    expect(next(working, { type: "loaded" })).toBe(working);
  });

  test("at the limit of the workers: the loop waits for a speech, and a speech that frees a worker starts the next request", () => {
    const working: Loop = { kind: "working", errors: OLD };
    // The limit is reached: no step can start, and the speeches are in work.
    const full = next(working, { type: "stepped", facts: facts(false, true) });
    expect(full).toEqual({ kind: "settling", errors: OLD });
    // A speech ends: a worker is free, and a request can start.
    expect(next(full, { type: "spoken", facts: facts(true, true) })).toEqual(working);
    // A speech ends and the window is full: the loop waits for the other speeches.
    expect(next(full, { type: "spoken", facts: facts(false, true) })).toEqual(full);
    // The same errors: the page gets no new state.
    expect(errorsOf(next(IDLE, { type: "seek", facts: facts(false, false) }))).toBe(errorsOf(IDLE));
  });

  test("in `settling`, a seek with a step left starts the steps again (#805), and only the end of the wait ends the pass", () => {
    const settling: Loop = { kind: "settling", errors: OLD };
    const working: Loop = { kind: "working", errors: OLD };
    expect(next(settling, { type: "seek", facts: facts(true, true) })).toEqual(working);
    expect(next(settling, { type: "seek", facts: facts(true, false) })).toEqual(working);
    expect(next(settling, { type: "seek", facts: facts(false, true) })).toBe(settling);
    expect(next(settling, { type: "seek", facts: facts(false, false) })).toBe(settling);
    expect(next(settling, { type: "spoken", facts: facts(true, true) })).toEqual(working);
    expect(next(settling, { type: "spoken", facts: facts(true, false) })).toEqual(working);
    expect(next(settling, { type: "spoken", facts: facts(false, true) })).toEqual(settling);
    expect(next(settling, { type: "spoken", facts: facts(false, false) })).toEqual(IDLE);
    for (const event of events().filter((one) => one.type === "stepped" || one.type === "loaded")) {
      expect(next(settling, event)).toBe(settling);
    }
    expect(next(settling, { type: "failed", errors: NEW })).toBe(settling);
  });

  test("in `idle`, only a seek with a step left starts the loop", () => {
    expect(next(IDLE, { type: "seek", facts: facts(true, false) })).toEqual({ kind: "working", errors: [] });
    expect(next(IDLE, { type: "seek", facts: facts(false, false) })).toBe(IDLE);
    for (const event of events().filter((one) => !["seek", "refresh", "halt", "crashed"].includes(one.type))) {
      expect(next(IDLE, event)).toBe(IDLE);
    }
  });

  test("`failed` waits for an edit", () => {
    const failed: Loop = { kind: "failed", errors: OLD };
    for (const event of events().filter((one) => !["refresh", "halt", "crashed"].includes(one.type))) {
      expect(next(failed, event)).toBe(failed);
    }
  });
});

describe("what comes from the state", () => {
  test("the build is building (and its loop runs) in `loading`, `working` and `settling`", () => {
    expect(states().map((loop) => [loop.kind, building(loop)])).toEqual([
      ["loading", true],
      ["loading", true],
      ["working", true],
      ["settling", true],
      ["idle", false],
      ["failed", false],
      ["halted", false],
    ]);
  });

  test("the page shows the errors of the pass before until the pass ends", () => {
    expect(states().map(errorsOf)).toEqual([OLD, OLD, OLD, OLD, [], OLD, []]);
    // An edit that fixes the code: the old errors go when the pass ends.
    const fixed = run(
      { kind: "failed", errors: OLD },
      { type: "refresh" },
      { type: "loaded" },
      { type: "stepped", facts: facts(false, false) },
    );
    expect(fixed).toEqual(IDLE);
  });
});

describe("sequences", () => {
  test("a seek during the wait for a speech, to a window with a step, starts the loop again (#805)", () => {
    const end = run(
      IDLE,
      { type: "refresh" },
      { type: "loaded" },
      // The last step: a speech is in progress.
      { type: "stepped", facts: facts(false, true) },
      // A seek to a chapter that is not drawn.
      { type: "seek", facts: facts(true, true) },
    );
    expect(end).toEqual({ kind: "working", errors: [] });
  });

  test("an edit during a load: the result of that load is dropped, and the next load counts", () => {
    const end = run(
      IDLE,
      { type: "refresh" },
      { type: "refresh" },
      { type: "failed", errors: OLD },
      { type: "loaded" },
    );
    expect(end).toEqual({ kind: "working", errors: [] });
  });
});
