// The worker pool of a test: a pool of the CLI's Node transport (pool-node.ts) that closes when the
// test ends, with its workers as threads of this process; and a pool of fake workers that answer
// each task at once.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import path from "node:path";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { createPool, type Pool, type TaskRequest, type Transport, type WorkerListener } from "aula-project";
import { onTestFinished } from "vitest";
import { type AssetsCapability, fault, type RunStorage, type RunStorageCapability } from "aula-engine";

import type { EnvCapability, Pictures, ThreadCapability } from "../../src/capabilities.ts";
import { silentLog } from "./capabilities.ts";
import { nodePool, POOL_KEY, POOL_WORKER } from "../../src/pool-node.ts";
import { nodeEngine } from "@beff/aula/node";
import { stillClock } from "./clock.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** A pool of `size` workers that closes at the end of the test. The lines of the workers' output
 * go to `err`. */
export function testPool(size: number, err: (line: string) => void): Pool {
  const capabilities = Capabilities.create<
    AssetsCapability | EnvCapability | RunStorageCapability | LogCapability | ThreadCapability | ClockCapability
  >({
    ...tested,
    log: { ...silentLog, err },
    thread: (entry, options) => new Worker(entry, options),
    env: { variables: {}, temp: "", cores: size, freeMemory: () => Number.POSITIVE_INFINITY },
    clock: stillClock,
  });
  const pool = nodePool(capabilities, size, POOL_WORKER, undefined);
  onTestFinished(() => pool.close());
  return pool;
}

/** The run of a test whose worker pool is `pool`: its `runStorage` keeps `pool` (`getPoolMemoized`
 * gives it) and the other values of the run, and closes `pool`. It starts no thread. */
export function poolRun(pool: Pool): Capabilities<RunStorageCapability | ThreadCapability> {
  const values: RunStorage = tested.runStorage;
  return Capabilities.create<RunStorageCapability | ThreadCapability>({
    runStorage: {
      // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type of its key
      get: <T>(key: string): T | null | undefined =>
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the key of the pool has the pool
        key === POOL_KEY ? (pool as T) : values.get<T>(key),
      set: (key, value) => values.set(key, value),
      [Symbol.asyncDispose]: () => pool.close(),
    },
    thread: () => fault("a test with its own pool starts no thread"),
  });
}

/** The answer of a fake worker to a task: its result, or its error. */
export type Reply = { kind: "result"; value: unknown } | { kind: "fail"; message: string };

/** The worker `listener` answers `request` with `reply`. */
function answerTask(listener: WorkerListener, request: TaskRequest, reply: Reply): void {
  listener.message(
    reply.kind === "result"
      ? { kind: "result", id: request.id, value: reply.value, memory: 1 }
      : { kind: "fail", id: request.id, message: reply.message, memory: 1 },
  );
}

/** The most workers of a fake pool: more than the cues of the series, so no task waits for a worker. */
const FAKE_WORKERS = 256;

/** A pool on the core of the pool, with fake workers. A worker answers each task with
 * `answer(task)` at once, or holds it (`undefined`) until `release` answers it with `reply`. `sent`
 * has every task that a worker got, `held` the tasks that wait for `release`. */
export function fakePool(answer: (request: TaskRequest) => Reply | undefined | null): {
  pool: Pool;
  sent: TaskRequest[];
  held: () => number;
  release: (reply: (request: TaskRequest) => Reply) => void;
} {
  const sent: TaskRequest[] = [];
  const held: { request: TaskRequest; listener: WorkerListener }[] = [];
  const transport: Transport = {
    start(listener) {
      queueMicrotask(() => listener.message({ kind: "ready" }));
      return {
        send(message) {
          if (message.kind === "shutdown") {
            queueMicrotask(() => listener.end({ type: "exit", code: 0, signal: null, stderr: [] }));
            return;
          }
          sent.push(message);
          const reply = answer(message);
          if (reply == null) held.push({ request: message, listener });
          else queueMicrotask(() => answerTask(listener, message, reply));
        },
        kill() {
          queueMicrotask(() => listener.end({ type: "exit", code: null, signal: "SIGTERM", stderr: [] }));
        },
      };
    },
  };
  const pool = createPool(transport, {
    size: FAKE_WORKERS,
    recycleAt: Number.POSITIVE_INFINITY,
    inWorker: false,
    log: () => undefined,
  });
  pool.warm(FAKE_WORKERS);
  onTestFinished(() => pool.close());
  return {
    pool,
    sent,
    held: () => held.length,
    release: (reply) => {
      for (const { request, listener } of held.splice(0)) answerTask(listener, request, reply(request));
    },
  };
}

/** The answer of a fake render worker that draws nothing: the path of the contact sheet of a
 * `pictures` task, and no value for a `clip` task. */
export function renderReply(request: TaskRequest): Reply {
  if (request.name !== "pictures") return { kind: "result", value: undefined };
  const out: unknown = Reflect.get(Object(request.arg), "out");
  const page: unknown = Reflect.get(Object(request.arg), "page");
  const { folder, file }: Partial<Pictures["page"]> = Object(page);
  return { kind: "result", value: path.join(String(out), String(folder), String(file)) };
}
