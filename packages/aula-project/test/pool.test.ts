// The state of each worker of the pool (#807, #938): every state with every event, against the rules of
// the pool.
import { describe, expect, test } from "vitest";

import {
  browserSize,
  createPool,
  effects,
  next,
  phononWorkers,
  type Pool,
  PoolFailure,
  type PoolState,
  type TaskRequest,
  taskRef,
  transferables,
  type Transport,
  type WorkerEvent,
  type WorkerListener,
  type WorkerState,
  workersToStart,
} from "../src/pool.ts";

const states = (): WorkerState[] => [
  { kind: "warming" },
  { kind: "idle" },
  { kind: "running", job: 1 },
  { kind: "retiring" },
  { kind: "dead", reason: "the worker stopped" },
];

const events = (): WorkerEvent[] => [
  { type: "ready" },
  { type: "send", job: 2 },
  { type: "answer", job: 1 },
  { type: "answer", job: 9 },
  { type: "exit" },
  { type: "error", message: "Uncaught Error: boom" },
  { type: "retire" },
];

const pools = (): PoolState[] => [{ kind: "open" }, { kind: "closed" }, { kind: "failed", reason: "x" }];

describe("the rules of one worker", () => {
  test("a worker that ends before ready fails the pool, with its error", () => {
    const after = next({ kind: "warming" }, { type: "error", message: "no network" });
    expect(after).toEqual({ kind: "dead", reason: "the worker did not start (no network)" });
    const effect = effects({ kind: "open" }, { kind: "warming" }, after);
    expect(effect.fail).toBe("the worker did not start (no network)");
  });

  test("a worker that ends during a job fails the job", () => {
    const before: WorkerState = { kind: "running", job: 4 };
    const after = next(before, { type: "error", message: "out of memory" });
    const effect = effects({ kind: "open" }, before, after);
    expect(effect.lose).toEqual({ job: 4, message: "the worker stopped (out of memory)" });
    expect(effect.fail).toBeUndefined();
  });

  test("an answer frees the worker", () => {
    const running: WorkerState = { kind: "running", job: 1 };
    const after = next(running, { type: "answer", job: 1 });
    expect(after).toEqual({ kind: "idle" });
    expect(effects({ kind: "open" }, running, after).free).toBe(true);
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
          const ends = event.type === "exit" || event.type === "error";
          const rules: [string, boolean][] = [
            ["dead stays dead", state.kind !== "dead" || after === state],
            ["an end of the worker is dead", !ends || after.kind === "dead"],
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
                  (after.kind === "dead" || after.kind === "retiring")),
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
          else queueMicrotask(() => end({ type: "exit" }));
        },
        kill() {
          queueMicrotask(() => end({ type: "exit" }));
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
      task?.listener.message({ kind: "result", id: request.id, value });
    },
    fail(request, message) {
      const at = tasks.findIndex((t) => t.request === request);
      const [task] = tasks.splice(at, 1);
      task?.listener.message({ kind: "fail", id: request.id, message });
    },
  };
}

const TASK = taskRef<(capabilities: unknown, arg: number) => Promise<number>>(
  new URL("file:///tasks/double.js"),
  "double",
);
const options = { size: 4, inWorker: false, log: () => undefined };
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

  test("a task goes to an idle worker that already ran a task of its module", async () => {
    const fake = fakeTransport();
    const pool = createPool(fake.transport, options);
    const OTHER = taskRef<(capabilities: unknown, arg: number) => Promise<number>>(
      new URL("file:///tasks/other.js"),
      "other",
    );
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

  test("a closed pool fails a new task", async () => {
    const pool = createPool(fakeTransport().transport, options);
    await pool.close();
    await expect(pool.run(TASK, 1, {})).rejects.toThrow(PoolFailure);
  });
});

/** `workersToStart` with `live` workers, `starting` of them loading, and `waiting` tasks. */
const at = (waiting: number, live: number, starting: number, size: number): number =>
  workersToStart({ waiting, starting, live, size });

describe("the size and the growth of a pool", () => {
  test("the size is at most 2 workers (#1517), and otherwise one for each CPU less the page's thread, in half the memory, at least 1", () => {
    expect(browserSize(32)).toBe(2);
    expect(browserSize(16)).toBe(2);
    expect(browserSize(8)).toBe(2);
    expect(browserSize(8, 8)).toBe(2);
    expect(browserSize(8, 2)).toBe(2);
    expect(browserSize(4)).toBe(2);
    expect(browserSize(3)).toBe(2);
    expect(browserSize(2)).toBe(1);
    expect(browserSize(1)).toBe(1);
    expect(browserSize(undefined)).toBe(1);
    expect(browserSize(null)).toBe(1);
    expect(browserSize(4, 0.25)).toBe(1);
    expect(browserSize(8, 1)).toBe(1);
  });

  test("the Phonon workers are at most 2 (#1517), otherwise cpus less 4, at least 1", () => {
    expect(phononWorkers(1)).toBe(1);
    expect(phononWorkers(2)).toBe(1);
    expect(phononWorkers(3)).toBe(1);
    expect(phononWorkers(4)).toBe(1);
    expect(phononWorkers(5)).toBe(1);
    expect(phononWorkers(6)).toBe(2);
    expect(phononWorkers(7)).toBe(2);
    expect(phononWorkers(8)).toBe(2);
    expect(phononWorkers(16)).toBe(2);
    expect(phononWorkers(32)).toBe(2);
  });

  test("a worker for each task that waits, up to the size (#1171)", () => {
    expect(at(0, 0, 0, 8)).toBe(0);
    expect(at(13, 0, 0, 8)).toBe(8);
    expect(at(3, 0, 0, 8)).toBe(3);
    expect(at(1, 0, 0, 8)).toBe(1);
    // A task waits while a worker loads: that worker takes it, so no second worker starts.
    expect(at(1, 1, 1, 8)).toBe(0);
    expect(at(3, 1, 1, 8)).toBe(2);
    // Busy workers count in the size.
    expect(at(13, 6, 0, 8)).toBe(2);
    expect(at(13, 8, 0, 8)).toBe(0);
    expect(at(1000, 1, 0, 1)).toBe(0);
  });

});

test("an error in the scope of a pool closes it: its workers stop, and it runs no more tasks", async () => {
  const fake = fakeTransport();
  let kept: Pool | undefined | null;
  const work = async (): Promise<void> => {
    await using pool = createPool(fake.transport, options);
    kept = pool;
    void pool.tryRun(TASK, 1);
    void pool.tryRun(TASK, 2);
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
