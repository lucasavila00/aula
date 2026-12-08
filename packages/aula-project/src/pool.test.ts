// The state of each worker of the pool (#807, #938): every state with every event, against the rules of
// the pool.
import { describe, expect, test } from "vitest";

import {
  createPool,
  effects,
  next,
  PoolFailure,
  type PoolState,
  type TaskRequest,
  taskGroup,
  taskRef,
  type Transport,
  type WorkerEvent,
  type WorkerListener,
  type WorkerState,
} from "./pool.ts";

/** The memory limit of the pool in these tests. */
const CAP = 1024;

const states = (): WorkerState[] => [
  { kind: "warming" },
  { kind: "idle" },
  { kind: "running", job: 1 },
  { kind: "retiring", why: "recycle" },
  { kind: "retiring", why: "close" },
  { kind: "dead", reason: "the worker stopped (exit 1)" },
];

const events = (): WorkerEvent[] => [
  { type: "ready" },
  { type: "send", job: 2 },
  { type: "answer", job: 1, memory: 1, recycleAt: CAP },
  { type: "answer", job: 1, memory: CAP, recycleAt: CAP },
  { type: "answer", job: 9, memory: 1, recycleAt: CAP },
  { type: "exit", code: 1, signal: null, stderr: ["no network"] },
  { type: "exit", code: null, signal: "SIGTERM", stderr: [] },
  { type: "spawn-error", message: "ENOENT" },
  { type: "error", message: "Uncaught Error: boom" },
  { type: "retire" },
];

const pools = (): PoolState[] => [{ kind: "open" }, { kind: "closed" }, { kind: "failed", reason: "x" }];

describe("the rules of one worker", () => {
  test("a worker that ends before ready fails the pool, with its exit and its stderr", () => {
    const after = next({ kind: "warming" }, { type: "exit", code: 1, signal: null, stderr: ["no network"] });
    expect(after).toEqual({ kind: "dead", reason: "the worker did not start (exit 1)\nno network" });
    const effect = effects({ kind: "open" }, { kind: "warming" }, after);
    expect(effect.fail).toBe("the worker did not start (exit 1)\nno network");
  });

  test("a worker that ends during a job fails the job", () => {
    const before: WorkerState = { kind: "running", job: 4 };
    const after = next(before, { type: "exit", code: null, signal: "SIGSEGV", stderr: [] });
    const effect = effects({ kind: "open" }, before, after);
    expect(effect.lose).toEqual({ job: 4, message: "the worker stopped (signal SIGSEGV)" });
    expect(effect.fail).toBeUndefined();
  });

  test("a high memory after a job retires the worker; a low memory frees it", () => {
    const running: WorkerState = { kind: "running", job: 1 };
    const high = next(running, { type: "answer", job: 1, memory: CAP, recycleAt: CAP });
    expect(high).toEqual({ kind: "retiring", why: "recycle" });
    expect(effects({ kind: "open" }, running, high)).toEqual({
      free: false,
      lose: undefined,
      stop: "kill",
      fail: undefined,
    });
    const low = next(running, { type: "answer", job: 1, memory: 1, recycleAt: CAP });
    expect(low).toEqual({ kind: "idle" });
    expect(effects({ kind: "open" }, running, low).free).toBe(true);
  });

  test("close during a job loses the job and stops the worker", () => {
    const running: WorkerState = { kind: "running", job: 3 };
    const after = next(running, { type: "retire" });
    expect(effects({ kind: "closed" }, running, after)).toEqual({
      free: false,
      lose: { job: 3, message: "the task stopped: the worker pool stopped" },
      stop: "kill",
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
              effect.fail === undefined || effect.fail.startsWith("the worker did not start"),
            ],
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
                (!effect.free && effect.stop === undefined && effect.lose === undefined && effect.fail === undefined),
            ],
          ];
          for (const [rule, kept] of rules) if (!kept) broken.push(`${name}: ${rule}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

/** A transport of plain fake workers: each answers a task with `answer(arg)` when the test calls
 * `finish`, and the test sees the tasks that each worker got. */
function fakeTransport(): {
  transport: Transport;
  started: () => number;
  waiting: () => TaskRequest[];
  finish: (request: TaskRequest, value: unknown) => void;
  fail: (request: TaskRequest, message: string) => void;
  /** The number of the worker that got `request`, from 0 in the order of their start. */
  workerOf: (request: TaskRequest) => number;
  /** The worker of `request` ends with an error that no code handled. */
  crash: (request: TaskRequest, message: string) => void;
} {
  const listeners: WorkerListener[] = [];
  const tasks: { request: TaskRequest; listener: WorkerListener }[] = [];
  const transport: Transport = {
    start(listener) {
      listeners.push(listener);
      queueMicrotask(() => listener.message({ kind: "ready" }));
      return {
        send(message) {
          if (message.kind === "task") tasks.push({ request: message, listener });
          else queueMicrotask(() => listener.end({ type: "exit", code: 0, signal: null, stderr: [] }));
        },
        kill() {
          queueMicrotask(() => listener.end({ type: "exit", code: null, signal: "SIGTERM", stderr: [] }));
        },
      };
    },
  };
  return {
    transport,
    started: () => listeners.length,
    waiting: () => tasks.map((t) => t.request),
    finish(request, value) {
      const at = tasks.findIndex((t) => t.request === request);
      const [task] = tasks.splice(at, 1);
      task?.listener.message({ kind: "result", id: request.id, value, memory: 1 });
    },
    fail(request, message) {
      const at = tasks.findIndex((t) => t.request === request);
      const [task] = tasks.splice(at, 1);
      task?.listener.message({ kind: "fail", id: request.id, message, memory: 1 });
    },
    workerOf(request) {
      const task = tasks.find((t) => t.request === request);
      return task === undefined ? -1 : listeners.indexOf(task.listener);
    },
    crash(request, message) {
      const at = tasks.findIndex((t) => t.request === request);
      const [task] = tasks.splice(at, 1);
      task?.listener.end({ type: "error", message });
    },
  };
}

const TASK = taskRef<(capabilities: unknown, arg: number) => Promise<number>>(
  new URL("file:///tasks/double.js"),
  "double",
);
const options = { size: 4, recycleAt: CAP, inWorker: false, log: () => undefined };
/** Lets the fake workers send their messages. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("the pool with fake workers", () => {
  test("it starts no worker before a task, and one worker for each task up to its size", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, options);
    expect(fake.started()).toBe(0);
    const results = [1, 2].map((n) => pool.run(TASK, n));
    await settle();
    expect(fake.started()).toBe(2);
    for (const request of fake.waiting()) fake.finish(request, Number(request.arg) * 2);
    expect(await Promise.all(results)).toEqual([2, 4]);
    await pool.close();
  });

  test("the tasks wait in one queue, first in, first out", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 1 });
    const results = [1, 2, 3].map((n) => pool.run(TASK, n));
    const order: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      await settle();
      const [request] = fake.waiting();
      if (request === undefined) throw new Error("no task on the worker");
      order.push(request.arg);
      fake.finish(request, 0);
    }
    await Promise.all(results);
    expect(order).toEqual([1, 2, 3]);
    expect(fake.started()).toBe(1);
    await pool.close();
  });

  test("a stopped task leaves the queue, or its worker stops; the pool runs the next task", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 1 });
    const stop = new AbortController();
    const first = pool.run(TASK, 1, { signal: stop.signal });
    const second = pool.run(TASK, 2, { signal: stop.signal });
    const third = pool.run(TASK, 3);
    await settle();
    stop.abort(new Error("the cue 7 failed"));
    await expect(first).rejects.toThrow("the cue 7 failed");
    await expect(second).rejects.toThrow("the cue 7 failed");
    await settle();
    const [request] = fake.waiting().filter((r) => r.arg === 3);
    if (request === undefined) throw new Error("the third task did not run");
    fake.finish(request, 6);
    expect(await third).toBe(6);
    expect(fake.started()).toBe(2);
    await pool.close();
  });

  test("run in a worker throws task-in-task: a task never waits for another task", () => {
    const pool = createPool(fakeTransport().transport, { ...options, inWorker: true });
    expect(() => pool.run(TASK, 1)).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ code: "task-in-task" }) }),
    );
  });

  test("the tasks of an affinity run on one worker of their own, not counted in the size", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 1 });
    const pinned = [1, 2].map((n) => pool.run(TASK, n, { affinity: "render" }));
    const free = [3, 4].map((n) => pool.run(TASK, n));
    await settle();
    // One worker for the affinity, and one for the other tasks (the size): one task each.
    expect(fake.started()).toBe(2);
    let [one, three] = fake.waiting();
    if (one === undefined || three === undefined) throw new Error("two tasks must run");
    expect([one.arg, three.arg]).toEqual([1, 3]);
    const render = fake.workerOf(one);
    expect(fake.workerOf(three)).not.toBe(render);
    // The free worker is busy, the worker of the affinity is free: it does not take task 4.
    fake.finish(one, 2);
    await settle();
    const [two] = fake.waiting().filter((r) => r.arg === 2);
    if (two === undefined) throw new Error("task 2 must run");
    expect(fake.workerOf(two)).toBe(render);
    expect(fake.waiting().some((r) => r.arg === 4)).toBe(false);
    fake.finish(two, 4);
    fake.finish(three, 6);
    await settle();
    [three] = fake.waiting();
    if (three === undefined) throw new Error("task 4 must run");
    expect(fake.workerOf(three)).not.toBe(render);
    fake.finish(three, 8);
    expect(await Promise.all([...pinned, ...free])).toEqual([2, 4, 6, 8]);
    expect(fake.started()).toBe(2);
    await pool.close();
  });

  test("a worker that dies is replaced once, and its task fails with the reason", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 1 });
    const first = pool.run(TASK, 1, { affinity: "build" });
    await settle();
    const [request] = fake.waiting();
    if (request === undefined) throw new Error("the task must run");
    fake.crash(request, "Uncaught Error: boom");
    await expect(first).rejects.toThrow("the worker stopped (Uncaught Error: boom)");
    expect(fake.started()).toBe(1);
    const second = pool.run(TASK, 2, { affinity: "build" });
    await settle();
    const [again] = fake.waiting();
    if (again === undefined) throw new Error("the next task must run");
    fake.finish(again, 4);
    expect(await second).toBe(4);
    expect(fake.started()).toBe(2);
    await pool.close();
  });

  test("a closed pool fails a new task", async () => {
    const pool = createPool(fakeTransport().transport, options);
    await pool.close();
    await expect(pool.run(TASK, 1)).rejects.toThrow(PoolFailure);
  });
});

describe("a group of tasks", () => {
  test("a task that fails stops the other tasks of its group with its error", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 2 });
    const run = taskGroup(pool);
    const tasks = [1, 2, 3, 4].map((n) => run(TASK, n));
    await settle();
    const [first] = fake.waiting();
    if (first === undefined) throw new Error("no task runs");
    fake.fail(first, "cue 1 has no sound");
    for (const task of tasks) await expect(task).rejects.toThrow("cue 1 has no sound");
    // The next task starts a new group.
    const later = run(TASK, 5);
    await settle();
    const [request] = fake.waiting().filter((r) => r.arg === 5);
    if (request === undefined) throw new Error("the next task did not run");
    fake.finish(request, 10);
    expect(await later).toBe(10);
    await pool.close();
  });
});
