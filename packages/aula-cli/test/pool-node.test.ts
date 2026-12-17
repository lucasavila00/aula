// The worker pool on worker threads (#938): tasks of any kind, run at the same time, a module
// loaded once for each worker, errors with their stack, the end of every thread at close, and the
// rules of a worker that dies (#807: the tests of the old check pool, with fake worker threads).
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Worker, type WorkerOptions } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { PoolFailure, poolSize, taskRef } from "aula-project";
import { describe, expect, test } from "vitest";
import type { AssetsCapability, RunStorageCapability } from "aula-engine";

import type { EnvCapability, ThreadCapability } from "../src/capabilities.ts";
import type * as barrier from "./fixtures/pool-tasks/barrier.ts";
import type * as counter from "./fixtures/pool-tasks/counter.ts";
import type * as kinds from "./fixtures/pool-tasks/kinds.ts";
import { silentLog } from "./fixtures/capabilities.ts";
import { testPool, testStorage } from "./fixtures/test-pool.ts";
import { getPoolMemoized, LOW_PRIORITY, nodeTask, physicalCores, WORKER_MEMORY } from "../src/pool-node.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { stillClock } from "./fixtures/clock.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const tasks = (name: string): URL => new URL(`fixtures/pool-tasks/${name}.ts`, import.meta.url);
const MEET = nodeTask<typeof barrier.meet>(tasks("barrier"), "meet");
const WHERE = nodeTask<typeof counter.where>(tasks("counter"), "where");
const SIGNAL = nodeTask<typeof kinds.signal>(tasks("kinds"), "signal");
const FAIL = nodeTask<typeof kinds.fail>(tasks("kinds"), "fail");
const NESTED = nodeTask<typeof kinds.nested>(tasks("kinds"), "nested");
const PRIORITY = nodeTask<typeof kinds.priority>(tasks("kinds"), "priority");

/** One CPU of /proc/cpuinfo. */
const cpu = (processor: number, chip: number, core: number): string =>
  `processor\t: ${String(processor)}\nphysical id\t: ${String(chip)}\ncore id\t\t: ${String(core)}\n`;

test("the cores of /proc/cpuinfo: one for each pair of physical id and core id", async () => {
  await using run = await videoRun(await nodeEngine());
  // 2 threads on each of 4 cores of one chip.
  const one = [0, 1, 2, 3, 0, 1, 2, 3].map((core, i) => cpu(i, 0, core)).join("\n");
  expect(physicalCores(one)).toBe(4);
  // Two chips with the same core ids.
  expect(physicalCores([cpu(0, 0, 0), cpu(1, 1, 0)].join("\n"))).toBe(2);
  // No core ids (another system).
  expect(physicalCores("processor\t: 0\nmodel name\t: ARM\n")).toBeUndefined();
});

describe("tasks on worker processes", () => {
  test("4 tasks on a pool of 4 run at the same time", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    await using folderFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-pool-barrier-"));
    const folder = folderFolder.path;
    const pool = testPool(4, () => undefined);
    // Warm starts the four workers before the tasks.
    pool.warm(4);
    const met = await Promise.all(["a", "b", "c", "d"].map((name) => pool.run(MEET, { folder, name, count: 4 }, {})));
    expect(met).toEqual([true, true, true, true]);
  });

  test("a module loads once for each worker, not once for each task", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    const pool = testPool(2, () => undefined);
    const places = await Promise.all(Array.from({ length: 12 }, () => pool.run(WHERE, undefined, {})));
    expect(places.every((p) => p.loads === 1)).toBe(true);
    expect(new Set(places.map((p) => p.pid)).size).toBeLessThanOrEqual(2);
  });

  test("tasks of two kinds (two modules) share one pool", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    const pool = testPool(1, () => undefined);
    const [where, signal] = await Promise.all([pool.run(WHERE, undefined, {}), pool.run(SIGNAL, 8, {})]);
    expect(where.loads).toBe(1);
    expect(signal.samples).toHaveLength(8);
  });

  test("the same tasks give the same results with a pool of 1 and of 4", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    const sizes = [100, 24_000, 48_001, 3];
    const [one, four] = await Promise.all(
      [1, 4].map((size) => {
        const pool = testPool(size, () => undefined);
        return Promise.all(sizes.map((n) => pool.run(SIGNAL, n, {})));
      }),
    );
    expect(one?.[1]?.samples).toBeInstanceOf(Float32Array);
    expect(one?.[1]?.bytes).toBeInstanceOf(Uint8Array);
    expect(four).toEqual(one);
  });

  test(
    "an error in a task rejects with its message and stack; the pool runs the next task",
    { timeout: 60_000 },
    async () => {
      await using run = await videoRun(await nodeEngine());
      const pool = testPool(1, () => undefined);
      await expect(pool.run(FAIL, "the cue has no sound", {})).rejects.toMatchObject({
        message: "the cue has no sound",
        stack: expect.stringContaining("kinds.ts"),
      });
      expect((await pool.run(SIGNAL, 2, {})).samples).toHaveLength(2);
    },
  );

  test("a worker thread runs at nice 10, below the other programs (#1221)", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    expect(await testPool(1, () => undefined).run(PRIORITY, undefined, {})).toBe(LOW_PRIORITY);
  });

  test("a task that puts a task on the pool gets task-in-task", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    expect(await testPool(1, () => undefined).run(NESTED, undefined, {})).toBe("task-in-task");
  });

  test("after close, no worker thread is alive", { timeout: 60_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    const { capabilities, ended } = threadsOf(
      (entry, options) => new Worker(entry, options),
      Number.POSITIVE_INFINITY,
      () => ({ [Symbol.dispose]: () => undefined }),
      3,
    );
    const pool = getPoolMemoized(capabilities);
    pool.warm(3);
    await Promise.all([1, 2, 3].map((n) => pool.run(SIGNAL, n, {})));
    expect(ended()).toHaveLength(3);
    await pool.close();
    expect(ended().every(Boolean)).toBe(true);
  });
});

/** The start of a fake worker thread: it posts `ready`. */
const READY = `const { parentPort } = require("node:worker_threads"); parentPort.postMessage({ kind: "ready" });`;

/** A worker that sends `ready`, prints `got task` for each task, and does not answer. */
const HANG = `${READY}
parentPort.on("message", (message) => {
  if (message.kind === "shutdown") process.exit(0);
  console.error("got task");
});`;

/** A worker that sends `ready` and ends with exit 3 at its first task. */
const CRASH = `${READY}
parentPort.on("message", () => process.exit(3));`;

/** A worker that fails before ready. */
const NO_START = `console.error("cannot load the engine: no memory"); process.exit(1);`;

/** A worker that answers each task with `ok` and a memory of 2 GiB. */
const BIG = `${READY}
parentPort.on("message", (message) => {
  if (message.kind === "shutdown") process.exit(0);
  parentPort.postMessage({ kind: "result", id: message.id, value: "ok", memory: 2 * 1024 ** 3 });
});`;

const ANY = taskRef<(capabilities: unknown, arg: number) => Promise<string>>(new URL("file:///any.js"), "any");

/** A timer whose seconds pass at once. */
const soon = (_seconds: number, then: () => void): Disposable => {
  queueMicrotask(then);
  return { [Symbol.dispose]: () => undefined };
};

/** Capabilities whose threads start with `start`, with `cores` cores and the free memory `free`,
 * whether each started thread ended, and a promise of a line of the workers' output. */
function threadsOf(
  start: (entry: URL, options: WorkerOptions) => Worker,
  free: number,
  timer: (seconds: number, then: () => void) => Disposable,
  cores: number,
): {
  capabilities: Capabilities<
    AssetsCapability | EnvCapability | RunStorageCapability | LogCapability | ThreadCapability | ClockCapability
  >;
  ended: () => boolean[];
  heard: (line: string) => Promise<void>;
  lines: () => string[];
} {
  const threads: { done: boolean }[] = [];
  const err: string[] = [];
  const listeners: Array<{ line: string; resolve: () => void }> = [];
  const capabilities = Capabilities.create<
    AssetsCapability | EnvCapability | RunStorageCapability | LogCapability | ThreadCapability | ClockCapability
  >({
    ...tested,
    runStorage: testStorage(),
    env: { variables: {}, temp: "", cores, freeMemory: () => free },
    clock: { ...stillClock, after: timer },
    log: {
      ...silentLog,
      err: (line) => {
        err.push(line);
        for (const listener of listeners.splice(0)) {
          if (listener.line === line) listener.resolve();
          else listeners.push(listener);
        }
      },
    },
    thread: (entry, options) => {
      const worker = start(entry, options);
      const thread = { done: false };
      threads.push(thread);
      worker.once("exit", () => (thread.done = true));
      return worker;
    },
  });
  const heard = (line: string): Promise<void> =>
    err.includes(line) ? Promise.resolve() : new Promise((resolve) => listeners.push({ line, resolve }));
  return { capabilities, ended: () => threads.map((t) => t.done), heard, lines: () => [...err] };
}

/** Fake worker threads that run `scripts` in order (the last one again), on `cores` cores. */
function fakeWorkers(scripts: readonly string[], cores: number): ReturnType<typeof threadsOf> {
  let started = 0;
  return threadsOf(
    (_entry, options) => {
      const script = scripts[Math.min(started, scripts.length - 1)] ?? "";
      started += 1;
      return new Worker(script, { ...options, eval: true });
    },
    Number.POSITIVE_INFINITY,
    () => ({ [Symbol.dispose]: () => undefined }),
    cores,
  );
}

describe("the pool with fake worker threads", () => {
  test("a worker whose module is not there: the task fails fast", { timeout: 5_000 }, async () => {
    await using run = await videoRun(await nodeEngine());
    const { capabilities, ended } = threadsOf(
      (_entry, options) => new Worker(new URL("../src/no-such-worker.ts", import.meta.url), options),
      Number.POSITIVE_INFINITY,
      () => ({ [Symbol.dispose]: () => undefined }),
      2,
    );
    const pool = getPoolMemoized(capabilities);
    await expect(pool.run(ANY, 1, {})).rejects.toThrow("the worker did not start (exit 1)");
    await expect(pool.run(ANY, 1, {})).rejects.toThrow(PoolFailure);
    await pool.close();
    expect(ended()).toEqual([true]);
  });

  test(
    "a worker that does not start: the error has its output, and no worker starts again",
    { timeout: 10_000 },
    async () => {
      await using opened = await videoRun(await nodeEngine());
      const { capabilities, ended } = fakeWorkers([NO_START], 3);
      const pool = getPoolMemoized(capabilities);
      const runs = [pool.run(ANY, 1, {}), pool.run(ANY, 2, {}), pool.run(ANY, 3, {}), pool.run(ANY, 4, {})];
      for (const run of runs) {
        await expect(run).rejects.toThrow("the worker did not start (exit 1)\ncannot load the engine: no memory");
      }
      // The waiting tasks start the 3 workers of the pool at once (#1171); none starts after the
      // failure.
      await expect(pool.run(ANY, 5, {})).rejects.toThrow(PoolFailure);
      await pool.close();
      expect(ended()).toEqual([true, true, true]);
    },
  );

  test("no worker and no room for 60 s: 12 lines, then the task fails, and no thread starts (#1221)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { capabilities, ended, heard } = threadsOf(
      (entry, options) => new Worker(entry, options),
      0.9 * 1024 ** 3,
      soon,
      4,
    );
    const pool = getPoolMemoized(capabilities);
    const memory = "0.9 GB free, a worker needs 0.5 GB and the system keeps 1 GB";
    await expect(pool.run(ANY, 1, {})).rejects.toThrow(
      new PoolFailure(
        `no memory for a worker after 60 s: ${memory}. Other programs use the memory, often other aula commands of other agents on this machine. Run this command again later.`,
      ),
    );
    await heard(`aula: waiting for memory to start a worker: ${memory} (55 s of 60 s)`);
    await pool.close();
    expect(ended()).toEqual([]);
  });

  test("close during a task: the task fails, and no thread is left or started", { timeout: 10_000 }, async () => {
    await using opened = await videoRun(await nodeEngine());
    const { capabilities, ended, heard } = fakeWorkers([HANG], 1);
    const pool = getPoolMemoized(capabilities);
    const run = pool.run(ANY, 1, {});
    await heard("got task");
    const closing = pool.close();
    await expect(run).rejects.toThrow("the task stopped: the worker pool stopped");
    await closing;
    expect(ended()).toEqual([true]);
    await expect(pool.run(ANY, 1, {})).rejects.toThrow("the worker pool is closed");
  });

  test(
    "a worker that dies during a task fails that task with the reason, and is replaced once",
    { timeout: 10_000 },
    async () => {
      await using run = await videoRun(await nodeEngine());
      const { capabilities, ended } = fakeWorkers([CRASH, NO_START], 1);
      const pool = getPoolMemoized(capabilities);
      await expect(pool.run(ANY, 1, {})).rejects.toThrow("the worker stopped (exit 3)");
      await expect(pool.run(ANY, 1, {})).rejects.toThrow("the worker did not start (exit 1)");
      await pool.close();
      expect(ended()).toEqual([true, true]);
    },
  );

  test(
    "a worker with high memory after a task is replaced; idle workers stop at close",
    { timeout: 10_000 },
    async () => {
      await using run = await videoRun(await nodeEngine());
      const { capabilities, ended } = fakeWorkers([BIG], 1);
      const pool = getPoolMemoized(capabilities);
      await expect(pool.run(ANY, 1, {})).resolves.toBe("ok");
      await expect(pool.run(ANY, 1, {})).resolves.toBe("ok");
      await pool.close();
      expect(ended()).toEqual([true, true]);
    },
  );

  test("the first worker writes one line to err: the size for the cores given (#1366)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { capabilities, lines } = threadsOf(
      (_entry, options) => new Worker(BIG, { ...options, eval: true }),
      2 * 1024 ** 3,
      () => ({ [Symbol.dispose]: () => undefined }),
      8,
    );
    const cores = 8;
    const size = poolSize(cores, 2 * 1024 ** 3, WORKER_MEMORY);
    const pool = getPoolMemoized(capabilities);
    expect(lines()).toEqual([]);
    // BIG answers with a memory of 2 GiB, so each task ends its worker: the second task starts a
    // second worker, and the line still goes out once.
    await expect(pool.run(ANY, 1, {})).resolves.toBe("ok");
    await expect(pool.run(ANY, 1, {})).resolves.toBe("ok");
    expect(lines()).toEqual([`aula: worker pool: ${String(size)} workers on ${String(cores)} cores`]);
    await pool.close();
  });
});
