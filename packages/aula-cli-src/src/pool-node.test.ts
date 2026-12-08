// The worker pool on worker processes (#938): tasks of any kind, run at the same time, a module
// loaded once for each worker, errors with their stack, the end of every process at close, and the
// rules of a worker that dies (#807: the tests of the old check pool, with fake worker processes).
// The check of a playlist project on a worker matches a fresh `aula check` process.
import { type ChildProcess, spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { PoolFailure, taskRef } from "@beff/aula-project/pool";
import { describe, expect, test } from "vitest";

import type { EnvCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import type * as checkTask from "./check-task.ts";
import type * as barrier from "./fixtures/pool-tasks/barrier.ts";
import type * as counter from "./fixtures/pool-tasks/counter.ts";
import type * as kinds from "./fixtures/pool-tasks/kinds.ts";
import { testPool } from "./fixtures/test-pool.ts";
import { nodePool, nodeTask, physicalCores } from "./pool-node.ts";
import { run as runProcess } from "./process.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI = fileURLToPath(new URL("cli.ts", import.meta.url));
const FIRST = path.join(ROOT, "examples/playlist/01-start-here");
const SECOND = path.join(ROOT, "examples/playlist/02-next-steps");

const tasks = (name: string): URL => new URL(`fixtures/pool-tasks/${name}.ts`, import.meta.url);
const MEET = nodeTask<typeof barrier.meet>(tasks("barrier"), "meet");
const WHERE = nodeTask<typeof counter.where>(tasks("counter"), "where");
const SIGNAL = nodeTask<typeof kinds.signal>(tasks("kinds"), "signal");
const FAIL = nodeTask<typeof kinds.fail>(tasks("kinds"), "fail");
const NESTED = nodeTask<typeof kinds.nested>(tasks("kinds"), "nested");
const CHECK = nodeTask<typeof checkTask.check>(new URL("check-task.ts", import.meta.url), "check");

/** One CPU of /proc/cpuinfo. */
const cpu = (processor: number, chip: number, core: number): string =>
  `processor\t: ${String(processor)}\nphysical id\t: ${String(chip)}\ncore id\t\t: ${String(core)}\n`;

test("the cores of /proc/cpuinfo: one for each pair of physical id and core id", () => {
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
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), "aula-pool-barrier-"));
    try {
      const pool = testPool(4);
      // Four tasks do not grow a pool of one worker (`workersToStart`): warm starts the four.
      pool.warm(4);
      const met = await Promise.all(["a", "b", "c", "d"].map((name) => pool.run(MEET, { folder, name, count: 4 })));
      expect(met).toEqual([true, true, true, true]);
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  });

  test("a module loads once for each worker, not once for each task", { timeout: 60_000 }, async () => {
    const pool = testPool(2);
    const places = await Promise.all(Array.from({ length: 12 }, () => pool.run(WHERE, undefined)));
    expect(places.every((p) => p.loads === 1)).toBe(true);
    expect(new Set(places.map((p) => p.pid)).size).toBeLessThanOrEqual(2);
  });

  test("tasks of two kinds (two modules) share one pool", { timeout: 60_000 }, async () => {
    const pool = testPool(1);
    const [where, signal] = await Promise.all([pool.run(WHERE, undefined), pool.run(SIGNAL, 8)]);
    expect(where.loads).toBe(1);
    expect(signal.samples).toHaveLength(8);
  });

  test("the same tasks give the same results with a pool of 1 and of 4", { timeout: 60_000 }, async () => {
    const sizes = [100, 24_000, 48_001, 3];
    const [one, four] = await Promise.all(
      [1, 4].map((size) => {
        const pool = testPool(size);
        return Promise.all(sizes.map((n) => pool.run(SIGNAL, n)));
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
      const pool = testPool(1);
      await expect(pool.run(FAIL, "the cue has no sound")).rejects.toMatchObject({
        message: "the cue has no sound",
        stack: expect.stringContaining("kinds.ts"),
      });
      expect((await pool.run(SIGNAL, 2)).samples).toHaveLength(2);
    },
  );

  test("a task that puts a task on the pool gets task-in-task", { timeout: 60_000 }, async () => {
    expect(await testPool(1).run(NESTED, undefined)).toBe("task-in-task");
  });

  test("after close, no worker process is alive", { timeout: 60_000 }, async () => {
    const spawned: ChildProcess[] = [];
    const capabilities = Capabilities.create<EnvCapability | LogCapability | SpawnCapability>({
      env: { variables: process.env, temp: os.tmpdir(), parallelism: 3 },
      log: { out: () => undefined, write: () => undefined, err: () => undefined },
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool calls spawn as (command, args, options)
      spawn: ((command: string, args: readonly string[], options: { stdio: ["pipe", "pipe", "pipe"] }) => {
        const child = spawn(command, args, options);
        spawned.push(child);
        return child;
      }) as typeof spawn,
    });
    const pool = nodePool(capabilities, process.execPath, 3);
    pool.warm(3);
    await Promise.all([1, 2, 3].map((n) => pool.run(SIGNAL, n)));
    expect(spawned).toHaveLength(3);
    await pool.close();
    expect(spawned.every(ended)).toBe(true);
  });
});

/** Stdout lines of a fresh one-shot `aula check` process. */
async function freshCheck(
  capabilities: Capabilities<SpawnCapability>,
  folder: string,
  json: boolean,
): Promise<string[]> {
  const args = [CLI, "check", folder];
  if (json) args.push("--json");
  const ran = await runProcess(capabilities, process.execPath, args, { cwd: ROOT });
  expect(ran.code).toBe(0);
  if (ran.stdout === "") return [];
  return ran.stdout.replace(/\n$/, "").split("\n");
}

test(
  "one worker: two check tasks match two fresh check processes (text and --json)",
  { timeout: 120_000 },
  async () => {
    const capabilities = Capabilities.create<SpawnCapability>({ spawn });
    for (const json of [false, true]) {
      const freshFirst = await freshCheck(capabilities, FIRST, json);
      const freshSecond = await freshCheck(capabilities, SECOND, json);
      const pool = testPool(1);
      const first = await pool.run(CHECK, { cwd: ROOT, projectFolder: FIRST, json, includeDrafts: false });
      const second = await pool.run(CHECK, { cwd: ROOT, projectFolder: SECOND, json, includeDrafts: false });
      expect(first.ok).toBe(true);
      expect(second.ok).toBe(true);
      // Compare the printed text: a worker may keep a pretty JSON block as one string.
      expect(first.lines.join("\n")).toEqual(freshFirst.join("\n"));
      expect(second.lines.join("\n")).toEqual(freshSecond.join("\n"));
    }
  },
);

/** A worker that sends `ready`, prints `got task` on stderr for each task, and does not answer. */
const HANG = `
process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  if (JSON.parse(line).kind === "shutdown") process.exit(0);
  process.stderr.write("got task\\n");
});`;

/** A worker that sends `ready` and ends with exit 3 at its first task. */
const CRASH = `
process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", () => process.exit(3));`;

/** A worker that fails before ready. */
const NO_START = `process.stderr.write("cannot load the engine: no memory\\n"); process.exit(1);`;

/** A worker that answers each task with `ok` and a memory of 2 GiB. */
const BIG = `
process.stdout.write(JSON.stringify({ kind: "ready" }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.kind === "shutdown") process.exit(0);
  const answer = { kind: "result", id: message.id, value: "ok", memory: 2 * 1024 ** 3 };
  process.stdout.write(JSON.stringify(answer) + "\\n");
});`;

const ANY = taskRef<(capabilities: unknown, arg: number) => Promise<string>>(new URL("file:///any.js"), "any");

/** Capabilities whose spawn runs `scripts` in order (the last one again), and the started processes. */
function fakeWorkers(scripts: readonly string[]): {
  capabilities: Capabilities<EnvCapability | LogCapability | SpawnCapability>;
  spawned: ChildProcess[];
  heard: (line: string) => Promise<void>;
} {
  const spawned: ChildProcess[] = [];
  const err: string[] = [];
  const listeners: Array<{ line: string; resolve: () => void }> = [];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool calls spawn as (command, args, options)
  const run = ((_command: string, _args: readonly string[], options: { stdio: ["pipe", "pipe", "pipe"] }) => {
    const script = scripts[Math.min(spawned.length, scripts.length - 1)] ?? "";
    const child = spawn(process.execPath, ["-e", script], options);
    spawned.push(child);
    return child;
  }) as typeof spawn;
  const capabilities = Capabilities.create<EnvCapability | LogCapability | SpawnCapability>({
    env: { variables: process.env, temp: os.tmpdir(), parallelism: 1 },
    log: {
      out: () => undefined,
      write: () => undefined,
      err: (line) => {
        err.push(line);
        for (const listener of listeners.splice(0)) {
          if (listener.line === line) listener.resolve();
          else listeners.push(listener);
        }
      },
    },
    spawn: run,
  });
  const heard = (line: string): Promise<void> =>
    err.includes(line) ? Promise.resolve() : new Promise((resolve) => listeners.push({ line, resolve }));
  return { capabilities, spawned, heard };
}

const ended = (child: ChildProcess): boolean => child.exitCode !== null || child.signalCode !== null;

describe("the pool with fake worker processes", () => {
  test("a worker that exits at once (/usr/bin/false): the task fails fast", { timeout: 5_000 }, async () => {
    const spawned: ChildProcess[] = [];
    const capabilities = Capabilities.create<EnvCapability | LogCapability | SpawnCapability>({
      env: { variables: process.env, temp: os.tmpdir(), parallelism: 2 },
      log: { out: () => undefined, write: () => undefined, err: () => undefined },
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool calls spawn as (command, args, options)
      spawn: ((command: string, args: readonly string[], options: { stdio: ["pipe", "pipe", "pipe"] }) => {
        const child = spawn(command, args, options);
        spawned.push(child);
        return child;
      }) as typeof spawn,
    });
    const pool = nodePool(capabilities, "/usr/bin/false", 2);
    await expect(pool.run(ANY, 1)).rejects.toThrow("the worker did not start (exit 1)");
    await expect(pool.run(ANY, 1)).rejects.toThrow(PoolFailure);
    await pool.close();
    expect(spawned).toHaveLength(1);
    expect(spawned.every(ended)).toBe(true);
  });

  test(
    "a worker that does not start: the error has its stderr, and no worker starts again",
    { timeout: 10_000 },
    async () => {
      const { capabilities, spawned } = fakeWorkers([NO_START]);
      const pool = nodePool(capabilities, process.execPath, 3);
      const runs = [pool.run(ANY, 1), pool.run(ANY, 2), pool.run(ANY, 3), pool.run(ANY, 4)];
      for (const run of runs) {
        await expect(run).rejects.toThrow("the worker did not start (exit 1)\ncannot load the engine: no memory");
      }
      await pool.close();
      expect(spawned).toHaveLength(1);
      expect(spawned.every(ended)).toBe(true);
    },
  );

  test("close during a task: the task fails, and no process is left or started", { timeout: 10_000 }, async () => {
    const { capabilities, spawned, heard } = fakeWorkers([HANG]);
    const pool = nodePool(capabilities, process.execPath, 1);
    const run = pool.run(ANY, 1);
    await heard("got task");
    const closing = pool.close();
    await expect(run).rejects.toThrow("the task stopped: the worker pool stopped");
    await closing;
    expect(spawned).toHaveLength(1);
    expect(spawned.every(ended)).toBe(true);
    await expect(pool.run(ANY, 1)).rejects.toThrow("the worker pool is closed");
  });

  test(
    "a worker that dies during a task fails that task with the reason, and is replaced once",
    { timeout: 10_000 },
    async () => {
      const { capabilities, spawned } = fakeWorkers([CRASH, NO_START]);
      const pool = nodePool(capabilities, process.execPath, 1);
      await expect(pool.run(ANY, 1)).rejects.toThrow("the worker stopped (exit 3)");
      await expect(pool.run(ANY, 1)).rejects.toThrow("the worker did not start (exit 1)");
      await pool.close();
      expect(spawned).toHaveLength(2);
      expect(spawned.every(ended)).toBe(true);
    },
  );

  test(
    "a worker with a high RSS after a task is replaced; idle workers stop at close",
    { timeout: 10_000 },
    async () => {
      const { capabilities, spawned } = fakeWorkers([BIG]);
      const pool = nodePool(capabilities, process.execPath, 1);
      await expect(pool.run(ANY, 1)).resolves.toBe("ok");
      await expect(pool.run(ANY, 1)).resolves.toBe("ok");
      await pool.close();
      expect(spawned).toHaveLength(2);
      expect(spawned.every(ended)).toBe(true);
    },
  );
});
