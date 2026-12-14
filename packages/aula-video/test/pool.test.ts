// The state of each worker of the pool (#807, #938): every state with every event, against the rules of
// the pool.
import { describe, expect, test } from "vitest";

import {
  createPool,
  effects,
  next,
  type Pool,
  PoolFailure,
  poolSize,
  type PoolState,
  type TaskRequest,
  taskGroup,
  taskRef,
  transferables,
  type Transport,
  type WorkerEvent,
  type WorkerListener,
  type WorkerState,
  memoryHolds,
  workersToStart,
} from "../src/pool.ts";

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
            ["only an open pool fails", pool.kind === "open" || effect.fail == null],
            [
              "only a worker that did not start fails the pool",
              effect.fail == null || (state.kind === "warming" && after.kind === "dead"),
            ],
            [
              "a worker that did not start fails the open pool",
              pool.kind !== "open" || state.kind !== "warming" || after.kind !== "dead" || effect.fail != null,
            ],
            [
              "a failure says the worker did not start",
              effect.fail == null || effect.fail.startsWith("the worker did not start"),
            ],
            ["free only when it becomes idle", effect.free === (after.kind === "idle" && state.kind !== "idle")],
            [
              "stop when it starts to retire",
              (effect.stop != null) === (after.kind === "retiring" && state.kind !== "retiring"),
            ],
            [
              "a job ends once: its answer or a loss",
              (effect.lose != null) ===
                (state.kind === "running" &&
                  (after.kind === "dead" || (after.kind === "retiring" && after.why === "close"))),
            ],
            [
              "no change, no effect",
              after !== state || (!effect.free && effect.stop == null && effect.lose == null && effect.fail == null),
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
  /** For each start: the workers that loaded and the workers that were ready before it. */
  starts: () => { loading: number; ready: number }[];
  /** The workers that ended. */
  ended: () => number;
} {
  let ends = 0;
  const starts: { loading: number; ready: number }[] = [];
  let readied = 0;
  const listeners: WorkerListener[] = [];
  const tasks: { request: TaskRequest; listener: WorkerListener }[] = [];
  const transport: Transport = {
    start(listener) {
      starts.push({ loading: listeners.length - readied, ready: readied });
      listeners.push(listener);
      queueMicrotask(() => {
        readied += 1;
        listener.message({ kind: "ready" });
      });
      const end: WorkerListener["end"] = (event) => {
        ends += 1;
        listener.end(event);
      };
      return {
        send(message) {
          if (message.kind === "task") tasks.push({ request: message, listener });
          else queueMicrotask(() => end({ type: "exit", code: 0, signal: null, stderr: [] }));
        },
        kill() {
          queueMicrotask(() => end({ type: "exit", code: null, signal: "SIGTERM", stderr: [] }));
        },
      };
    },
  };
  return {
    transport,
    started: () => listeners.length,
    waiting: () => tasks.map((t) => t.request),
    starts: () => starts,
    ended: () => ends,
    workerOf: (request) => {
      const task = tasks.find((t) => t.request === request);
      return task == null ? -1 : listeners.indexOf(task.listener);
    },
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
  test("it starts no worker before a task", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, options);
    await settle();
    expect(fake.started()).toBe(0);
    const result = pool.run(TASK, 3, {});
    await settle();
    const [request] = fake.waiting();
    if (request == null) throw new Error("no task on the worker");
    fake.finish(request, 6);
    expect(await result).toBe(6);
    expect(fake.started()).toBe(1);
    await pool.close();
  });

  test.each([
    [13, 8],
    [3, 3],
    [1, 1],
  ])(
    "%i tasks on a pool of 8 start %i workers at once, and no more; it never shrinks (#1171)",
    async (tasks, workers) => {
      const fake = fakeTransport();
      const pool = createPool(fake.transport, { ...options, size: 8 });
      const results = Array.from({ length: tasks }, (_, n) => pool.run(TASK, n, {}));
      await settle();
      expect(fake.started()).toBe(workers);
      // All of them load at the same time: none waits for another to be ready.
      expect(fake.starts().map((s) => s.ready)).toEqual(Array(workers).fill(0));
      expect(fake.waiting()).toHaveLength(workers);
      while (fake.waiting().length > 0) {
        for (const request of fake.waiting()) fake.finish(request, Number(request.arg) * 2);
        await settle();
      }
      expect(await Promise.all(results)).toEqual(Array.from({ length: tasks }, (_, n) => n * 2));
      expect(fake.started()).toBe(workers);
      expect(fake.ended()).toBe(0);
      await pool.close();
    },
  );

  test("warm starts workers before the tasks, and each runs prepare first", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, options);
    const PREPARE = taskRef<(capabilities: unknown) => Promise<void>>(new URL("file:///tasks/double.js"), "prepare");
    pool.warm(2, PREPARE);
    expect(fake.started()).toBe(2);
    await settle();
    expect(fake.waiting().map((r) => r.name)).toEqual(["prepare", "prepare"]);
    for (const request of fake.waiting()) fake.fail(request, "no model");
    const result = pool.run(TASK, 1, {});
    await settle();
    for (const request of fake.waiting()) fake.finish(request, 2);
    expect(await result).toBe(2);
    expect(fake.started()).toBe(2);
    await pool.close();
  });

  test("a task goes to an idle worker that already ran a task of its module", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, options);
    const OTHER = taskRef<(capabilities: unknown, arg: number) => Promise<number>>(
      new URL("file:///tasks/other.js"),
      "other",
    );
    pool.warm(2);
    await settle();
    const first = pool.run(OTHER, 1, {});
    const second = pool.run(TASK, 2, {});
    await settle();
    const [other, task] = fake.waiting();
    if (other == null || task == null) throw new Error("the tasks did not run");
    const otherWorker = fake.workerOf(other);
    const taskWorker = fake.workerOf(task);
    fake.finish(other, 1);
    fake.finish(task, 2);
    await Promise.all([first, second]);
    // The worker of OTHER is the first idle worker in the list: TASK must still go back to its own.
    const again = pool.run(TASK, 3, {});
    await settle();
    const [third] = fake.waiting();
    if (third == null) throw new Error("the task did not run");
    expect(fake.workerOf(third)).toBe(taskWorker);
    expect(taskWorker).not.toBe(otherWorker);
    fake.finish(third, 3);
    await again;
    await pool.close();
  });

  test("the tasks wait in one queue, first in, first out", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 1 });
    const results = [1, 2, 3].map((n) => pool.run(TASK, n, {}));
    const order: unknown[] = [];
    for (let i = 0; i < 3; i++) {
      await settle();
      const [request] = fake.waiting();
      if (request == null) throw new Error("no task on the worker");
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
    const third = pool.run(TASK, 3, {});
    await settle();
    stop.abort(new Error("the cue 7 failed"));
    await expect(first).rejects.toThrow("the cue 7 failed");
    await expect(second).rejects.toThrow("the cue 7 failed");
    await settle();
    const [request] = fake.waiting().filter((r) => r.arg === 3);
    if (request == null) throw new Error("the third task did not run");
    fake.finish(request, 6);
    expect(await third).toBe(6);
    expect(fake.started()).toBe(2);
    await pool.close();
  });

  test("run in a worker throws task-in-task: a task never waits for another task", () => {
    const pool = createPool(fakeTransport().transport, { ...options, inWorker: true });
    expect(() => pool.run(TASK, 1, {})).toThrow(
      expect.objectContaining({ diagnostic: expect.objectContaining({ code: "task-in-task" }) }),
    );
  });

  test("the tasks of an affinity run on one worker of their own, not counted in the size", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, { ...options, size: 1 });
    const pinned = [1, 2].map((n) => pool.run(TASK, n, { affinity: "render" }));
    const free = [3, 4].map((n) => pool.run(TASK, n, {}));
    await settle();
    // One worker for the affinity, and one for the other tasks (the size): one task each.
    expect(fake.started()).toBe(2);
    let [one, three] = fake.waiting();
    if (one == null || three == null) throw new Error("two tasks must run");
    expect([one.arg, three.arg]).toEqual([1, 3]);
    const render = fake.workerOf(one);
    expect(fake.workerOf(three)).not.toBe(render);
    // The free worker is busy, the worker of the affinity is free: it does not take task 4.
    fake.finish(one, 2);
    await settle();
    const [two] = fake.waiting().filter((r) => r.arg === 2);
    if (two == null) throw new Error("task 2 must run");
    expect(fake.workerOf(two)).toBe(render);
    expect(fake.waiting().some((r) => r.arg === 4)).toBe(false);
    fake.finish(two, 4);
    fake.finish(three, 6);
    await settle();
    [three] = fake.waiting();
    if (three == null) throw new Error("task 4 must run");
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
    if (request == null) throw new Error("the task must run");
    fake.crash(request, "Uncaught Error: boom");
    await expect(first).rejects.toThrow("the worker stopped (Uncaught Error: boom)");
    expect(fake.started()).toBe(1);
    const second = pool.run(TASK, 2, { affinity: "build" });
    await settle();
    const [again] = fake.waiting();
    if (again == null) throw new Error("the next task must run");
    fake.finish(again, 4);
    expect(await second).toBe(4);
    expect(fake.started()).toBe(2);
    await pool.close();
  });

  test("a closed pool fails a new task", async () => {
    const pool = createPool(fakeTransport().transport, options);
    await pool.close();
    await expect(pool.run(TASK, 1, {})).rejects.toThrow(PoolFailure);
  });
});

/** `workersToStart` with `live` workers, `starting` of them loading, and `waiting` tasks. */
const at = (waiting: number, live: number, starting: number, size: number, room: number): number =>
  workersToStart({ waiting, starting, live, size, room });

const GB = 2 ** 30;
const MB = 2 ** 20;

/** A fake timer of the wait for memory: `tick` runs the callbacks that are due, as 5 s pass. */
function fakeTimer(): {
  after: (seconds: number, then: () => void) => Disposable;
  tick: () => void;
  due: () => number;
} {
  let pending: Array<() => void> = [];
  return {
    after(_seconds, then) {
      pending.push(then);
      return { [Symbol.dispose]: () => void (pending = pending.filter((f) => f !== then)) };
    },
    tick() {
      const now = pending;
      pending = [];
      for (const then of now) then();
    },
    due: () => pending.length,
  };
}

describe("the size and the growth of a pool", () => {
  test("one worker for each core, not more than the free memory holds, at least one", () => {
    expect(poolSize(8, 31 * GB, GB / 2)).toBe(8);
    expect(poolSize(8, 2 * GB, GB / 2)).toBe(4);
    expect(poolSize(8, GB / 4, GB / 2)).toBe(1);
    expect(poolSize(1, 31 * GB, GB / 2)).toBe(1);
  });

  test("the first worker writes one line with the size and the cores (#1366)", async () => {
    const fake = fakeTransport();
    const lines: string[] = [];
    const cores = 8;
    const size = poolSize(cores, 2 * GB, GB / 2);
    const pool = createPool(fake.transport, { ...options, size, cores, log: (line) => lines.push(line) });
    // No worker started: no line (a command that runs no task prints nothing).
    expect(lines).toEqual([]);
    const results = [1, 2, 3].map((n) => pool.run(TASK, n, {}));
    await settle();
    while (fake.waiting().length > 0) {
      for (const request of fake.waiting()) fake.finish(request, Number(request.arg) * 2);
      await settle();
    }
    expect(await Promise.all(results)).toEqual([2, 4, 6]);
    expect(lines).toEqual([`aula: worker pool: ${String(size)} workers on ${String(cores)} cores`]);
    await pool.close();
  });

  test("a worker for each task that waits, up to the size (#1171)", () => {
    expect(at(0, 0, 0, 8, Number.POSITIVE_INFINITY)).toBe(0);
    expect(at(13, 0, 0, 8, Number.POSITIVE_INFINITY)).toBe(8);
    expect(at(3, 0, 0, 8, Number.POSITIVE_INFINITY)).toBe(3);
    expect(at(1, 0, 0, 8, Number.POSITIVE_INFINITY)).toBe(1);
    // A task waits while a worker loads: that worker takes it, so no second worker starts.
    expect(at(1, 1, 1, 8, Number.POSITIVE_INFINITY)).toBe(0);
    expect(at(3, 1, 1, 8, Number.POSITIVE_INFINITY)).toBe(2);
    // Busy workers count in the size.
    expect(at(13, 6, 0, 8, Number.POSITIVE_INFINITY)).toBe(2);
    expect(at(13, 8, 0, 8, Number.POSITIVE_INFINITY)).toBe(0);
    expect(at(1000, 1, 0, 1, Number.POSITIVE_INFINITY)).toBe(0);
  });

  test("a worker of 512 MB only when the free memory keeps 1 GB after it (#1221)", () => {
    expect(memoryHolds(GB + 512 * MB, 512 * MB)).toBe(1);
    expect(memoryHolds(GB + 511 * MB, 512 * MB)).toBe(0);
    expect(memoryHolds(GB + 3 * 512 * MB, 512 * MB)).toBe(3);
    expect(memoryHolds(GB / 2, 512 * MB)).toBe(0);
    // The memory holds 3 workers: 3 of 13 tasks get one.
    expect(at(13, 0, 0, 8, 3)).toBe(3);
    // The workers that load did not take their memory yet: they count against the room.
    expect(at(13, 2, 2, 8, 3)).toBe(1);
    expect(at(13, 3, 3, 8, 3)).toBe(0);
    // Ready workers took their memory: the free memory of now has them already.
    expect(at(13, 3, 0, 8, 2)).toBe(2);
    // No room: no worker starts.
    expect(at(13, 1, 0, 8, 0)).toBe(0);
  });
});

describe("the pool with a free memory", () => {
  test("it reads the free memory before it starts workers, not once (#1221)", async () => {
    const fake = fakeTransport();
    // The memory of the machine that other programs leave, less 512 MB for each started worker.
    let others = GB + 2 * 512 * MB;
    let reads = 0;
    const free = (): number => {
      reads += 1;
      return others - fake.started() * 512 * MB;
    };
    const pool = createPool(fake.transport, {
      ...options,
      size: 8,
      memory: { free, worker: 512 * MB, after: fakeTimer().after },
    });
    expect(reads).toBe(0);
    const first = Array.from({ length: 6 }, (_, n) => pool.run(TASK, n, {}));
    await settle();
    // The memory holds 2 workers.
    expect(fake.started()).toBe(2);
    // Another program frees memory: the next start reads it, and the pool grows.
    others = GB + 7 * 512 * MB;
    const more = pool.run(TASK, 6, {});
    await settle();
    expect(fake.started()).toBe(7);
    // Another program takes the memory: no worker starts; the tasks wait for the 7 workers.
    others = GB;
    const last = Array.from({ length: 3 }, (_, n) => pool.run(TASK, 7 + n, {}));
    await settle();
    expect(fake.started()).toBe(7);
    while (fake.waiting().length > 0) {
      for (const request of fake.waiting()) fake.finish(request, Number(request.arg) * 2);
      await settle();
    }
    expect(await Promise.all([...first, more, ...last])).toEqual(Array.from({ length: 10 }, (_, n) => n * 2));
    expect(fake.started()).toBe(7);
    await pool.close();
  });

  test("the pool grows again when a task ends and the memory is free again", async () => {
    const fake = fakeTransport();
    // Other programs leave room for 1 worker; each started worker takes its 512 MB.
    let others = GB + 512 * MB;
    const free = (): number => others - fake.started() * 512 * MB;
    const pool = createPool(fake.transport, {
      ...options,
      size: 8,
      memory: { free, worker: 512 * MB, after: fakeTimer().after },
    });
    const results = [0, 1, 2, 3].map((n) => pool.run(TASK, n, {}));
    await settle();
    expect(fake.started()).toBe(1);
    // The other programs end: no worker starts before an event of the pool.
    others = GB + 8 * 512 * MB;
    await settle();
    expect(fake.started()).toBe(1);
    // A task ends: its worker takes the next task, and 2 workers start for the other 2.
    const [request] = fake.waiting();
    if (request == null) throw new Error("no task runs");
    fake.finish(request, Number(request.arg) * 2);
    await settle();
    expect(fake.started()).toBe(3);
    while (fake.waiting().length > 0) {
      for (const r of fake.waiting()) fake.finish(r, Number(r.arg) * 2);
      await settle();
    }
    expect(await Promise.all(results)).toEqual([0, 2, 4, 6]);
    await pool.close();
  });

  test("tasks, no worker and no room: it waits; memory free at 15 s starts the worker (#1221)", async () => {
    const fake = fakeTransport();
    const timer = fakeTimer();
    let free = 0.9 * GB;
    const lines: string[] = [];
    const memory = { free: () => free, worker: 512 * MB, after: timer.after };
    const pool = createPool(fake.transport, { ...options, size: 8, memory, log: (line) => lines.push(line) });
    // Warm with no room starts no worker, and does not wait: no task waits.
    pool.warm(4);
    expect(timer.due()).toBe(0);
    const results = [pool.run(TASK, 1, {}), pool.run(TASK, 2, {})];
    await settle();
    // Another task while it waits: still one tick.
    results.push(pool.run(TASK, 3, {}));
    expect(timer.due()).toBe(1);
    timer.tick();
    timer.tick();
    expect(fake.started()).toBe(0);
    free = 8 * GB;
    timer.tick();
    await settle();
    expect(fake.started()).toBeGreaterThan(0);
    expect(timer.due()).toBe(0);
    const memoryNow = "0.9 GB free, a worker needs 0.5 GB and the system keeps 1 GB";
    expect(lines).toEqual(
      [0, 5, 10].map((s) => `aula: waiting for memory to start a worker: ${memoryNow} (${String(s)} s of 60 s)`),
    );
    while (fake.waiting().length > 0) {
      for (const request of fake.waiting()) fake.finish(request, Number(request.arg) * 2);
      await settle();
    }
    expect(await Promise.all(results)).toEqual([2, 4, 6]);
    await pool.close();
  });

  test("tasks, no worker and no room for 60 s: the tasks fail with the numbers (#1221)", async () => {
    const fake = fakeTransport();
    const timer = fakeTimer();
    const lines: string[] = [];
    const memory = { free: () => 0.9 * GB, worker: 512 * MB, after: timer.after };
    const pool = createPool(fake.transport, { ...options, size: 8, memory, log: (line) => lines.push(line) });
    const results = [pool.run(TASK, 1, {}), pool.run(TASK, 2, {})];
    for (let i = 0; i < 12; i++) timer.tick();
    const error =
      "no memory for a worker after 60 s: 0.9 GB free, a worker needs 0.5 GB and the system keeps 1 GB. " +
      "Other programs use the memory, often other aula commands of other agents on this machine. " +
      "Run this command again later.";
    for (const result of results) await expect(result).rejects.toThrow(new PoolFailure(error));
    expect(lines).toHaveLength(12);
    expect(lines.at(-1)).toContain("(55 s of 60 s)");
    expect(timer.due()).toBe(0);
    expect(fake.started()).toBe(0);
    await pool.close();
  });

  test("with a worker that runs and no room, the tasks wait for that worker", async () => {
    const fake = fakeTransport();
    let free = GB + 512 * MB;
    const pool = createPool(fake.transport, {
      ...options,
      size: 8,
      memory: { free: () => free, worker: 512 * MB, after: fakeTimer().after },
    });
    const first = pool.run(TASK, 0, {});
    await settle();
    expect(fake.started()).toBe(1);
    free = GB;
    const results = [first, ...[1, 2, 3].map((n) => pool.run(TASK, n, {}))];
    await settle();
    while (fake.waiting().length > 0) {
      for (const request of fake.waiting()) fake.finish(request, Number(request.arg) * 2);
      await settle();
    }
    expect(await Promise.all(results)).toEqual([0, 2, 4, 6]);
    expect(fake.started()).toBe(1);
    await pool.close();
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
    if (first == null) throw new Error("no task runs");
    fake.fail(first, "cue 1 has no sound");
    for (const task of tasks) await expect(task).rejects.toThrow("cue 1 has no sound");
    // The next task starts a new group.
    const later = run(TASK, 5);
    await settle();
    const [request] = fake.waiting().filter((r) => r.arg === 5);
    if (request == null) throw new Error("the next task did not run");
    fake.finish(request, 10);
    expect(await later).toBe(10);
    await pool.close();
  });
});

test("an error in the scope of a pool closes it: its workers stop, and it runs no more tasks", async () => {
  const fake = fakeTransport();
  let kept: Pool | undefined | null;
  const work = async (): Promise<void> => {
    await using pool = createPool(fake.transport, options);
    kept = pool;
    pool.warm(2);
    await settle();
    throw new Error("the command stopped");
  };
  await expect(work()).rejects.toThrow("the command stopped");
  expect(fake.started()).toBe(2);
  expect(fake.ended()).toBe(2);
  await expect(kept?.run(TASK, 1, {})).rejects.toThrow("the worker pool is closed");
});

describe("transferables", () => {
  test("a message moves the whole buffers of its typed arrays, and copies a part of a buffer", () => {
    const samples = new Float32Array(4);
    const bytes = new ArrayBuffer(8);
    const part = new Uint8Array(new ArrayBuffer(16), 4, 4);
    const message = { kind: "result", value: { samples, list: [bytes, part], words: ["a"] } };
    expect(transferables(message)).toEqual([samples.buffer, bytes]);
  });

  test("a shared buffer is not moved", () => {
    const shared = new Uint8Array(new SharedArrayBuffer(8));
    expect(transferables({ shared, again: shared.buffer })).toEqual([]);
  });

  test("a buffer named two times is moved one time", () => {
    const samples = new Float32Array(2);
    expect(transferables([samples, samples, samples.buffer])).toEqual([samples.buffer]);
  });

  test("a cycle of plain objects does not loop", () => {
    const samples = new Float32Array(2);
    const cycle: Record<string, unknown> = { samples };
    cycle["again"] = cycle;
    expect(transferables(cycle)).toEqual([samples.buffer]);
  });
});
