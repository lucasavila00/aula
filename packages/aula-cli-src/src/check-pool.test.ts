// The state of each check worker (#807): every state with every event, against the rules of the pool.
import { describe, expect, test } from "vitest";

import {
  CHECK_WORKER_RSS_CAP,
  effects,
  next,
  type PoolState,
  type WorkerEvent,
  type WorkerState,
} from "./check-pool.ts";

const states = (): WorkerState[] => [
  { kind: "warming" },
  { kind: "idle" },
  { kind: "running", job: 1 },
  { kind: "retiring", why: "recycle" },
  { kind: "retiring", why: "close" },
  { kind: "dead", reason: "the check worker stopped (exit 1)" },
];

const events = (): WorkerEvent[] => [
  { type: "ready" },
  { type: "send", job: 2 },
  { type: "answer", job: 1, rss: 1 },
  { type: "answer", job: 1, rss: CHECK_WORKER_RSS_CAP },
  { type: "answer", job: 9, rss: 1 },
  { type: "exit", code: 1, signal: null, stderr: ["no network"] },
  { type: "exit", code: null, signal: "SIGTERM", stderr: [] },
  { type: "spawn-error", message: "ENOENT" },
  { type: "retire" },
];

const pools = (): PoolState[] => [{ kind: "open" }, { kind: "closed" }, { kind: "failed", reason: "x" }];

describe("the rules of one worker", () => {
  test("a worker that ends before ready fails the pool, with its exit and its stderr", () => {
    const after = next({ kind: "warming" }, { type: "exit", code: 1, signal: null, stderr: ["no network"] });
    expect(after).toEqual({ kind: "dead", reason: "the check worker did not start (exit 1)\nno network" });
    const effect = effects({ kind: "open" }, { kind: "warming" }, after);
    expect(effect.fail).toBe("the check worker did not start (exit 1)\nno network");
    expect(effect.replace).toBe(false);
  });

  test("a worker that ends during a job fails the job and is replaced once", () => {
    const before: WorkerState = { kind: "running", job: 4 };
    const after = next(before, { type: "exit", code: null, signal: "SIGSEGV", stderr: [] });
    const effect = effects({ kind: "open" }, before, after);
    expect(effect.lose).toEqual({ job: 4, message: "error: the check worker stopped (signal SIGSEGV)" });
    expect(effect.replace).toBe(true);
    expect(effect.fail).toBeUndefined();
  });

  test("a high RSS after a job retires the worker and starts a new one; a low RSS frees it", () => {
    const running: WorkerState = { kind: "running", job: 1 };
    const high = next(running, { type: "answer", job: 1, rss: CHECK_WORKER_RSS_CAP });
    expect(high).toEqual({ kind: "retiring", why: "recycle" });
    expect(effects({ kind: "open" }, running, high)).toEqual({
      free: false,
      lose: undefined,
      stop: "kill",
      replace: true,
      fail: undefined,
    });
    const low = next(running, { type: "answer", job: 1, rss: 1 });
    expect(low).toEqual({ kind: "idle" });
    expect(effects({ kind: "open" }, running, low).free).toBe(true);
  });

  test("close during a job loses the job, stops the process and starts nothing", () => {
    const running: WorkerState = { kind: "running", job: 3 };
    const after = next(running, { type: "retire" });
    expect(effects({ kind: "closed" }, running, after)).toEqual({
      free: false,
      lose: { job: 3, message: "error: the check stopped: the check worker pool stopped" },
      stop: "kill",
      replace: false,
      fail: undefined,
    });
  });
});

describe("every state with every event", () => {
  test("each change keeps the rules of the pool", () => {
    /** Each rule that a change breaks. */
    const broken: string[] = [];
    for (const pool of pools()) {
      for (const state of states()) {
        for (const event of events()) {
          const after = next(state, event);
          const effect = effects(pool, state, after);
          const name = `${pool.kind}: ${state.kind} + ${event.type} → ${after.kind}`;
          const ends = event.type === "exit" || event.type === "spawn-error";
          const rules: [string, boolean][] = [
            ["dead stays dead", state.kind !== "dead" || after === state],
            ["an end of the process is dead", !ends || after.kind === "dead"],
            ["retire stops", event.type !== "retire" || after.kind === "retiring" || after.kind === "dead"],
            [
              "only ready warms up",
              after.kind !== "idle" || state.kind === "idle" || event.type === "ready" || state.kind === "running",
            ],
            ["ready changes only warming", event.type !== "ready" || state.kind === "warming" || after === state],
            [
              "only an idle worker takes a job",
              after.kind !== "running" || state.kind === "idle" || state.kind === "running",
            ],
            [
              "a job goes to an idle worker",
              event.type !== "send" || state.kind !== "idle" || after.kind === "running",
            ],
            ["only its own answer ends a job", event.type !== "answer" || event.job === 1 || after === state],
            ["a closed or failed pool starts nothing", pool.kind === "open" || !effect.replace],
            ["only an open pool fails", pool.kind === "open" || effect.fail === undefined],
            [
              "only a worker that did not start fails the pool",
              effect.fail === undefined || (state.kind === "warming" && after.kind === "dead"),
            ],
            [
              "a worker that did not start fails the open pool",
              pool.kind !== "open" || state.kind !== "warming" || after.kind !== "dead" || effect.fail !== undefined,
            ],
            [
              "a failure says the worker did not start",
              effect.fail === undefined || effect.fail.startsWith("the check worker did not start"),
            ],
            ["a failure is not replaced", effect.fail === undefined || !effect.replace],
            ["free only when it becomes idle", effect.free === (after.kind === "idle" && state.kind !== "idle")],
            [
              "stop when it starts to retire",
              (effect.stop !== undefined) === (after.kind === "retiring" && state.kind !== "retiring"),
            ],
            [
              "a job ends once: its answer or a loss",
              (effect.lose !== undefined) ===
                (state.kind === "running" &&
                  (after.kind === "dead" || (after.kind === "retiring" && after.why === "close"))),
            ],
            [
              "no change, no effect",
              after !== state ||
                (!effect.free &&
                  !effect.replace &&
                  effect.stop === undefined &&
                  effect.lose === undefined &&
                  effect.fail === undefined),
            ],
          ];
          for (const [rule, kept] of rules) if (!kept) broken.push(`${name}: ${rule}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});
