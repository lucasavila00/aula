// The worker pool of a test, made as the CLI makes it (`getPoolMemoized` of pool-node.ts) over
// the I/O of the test: worker threads of this process, or fake threads that answer each task at
// once. Each test has a `runStorage` of its own, so its pool closes when the test ends.

import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { EventEmitter } from "node:events";
import path from "node:path";
import { Worker, type WorkerOptions } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import type { ParentMessage, Pool, TaskRequest, WorkerMessage } from "aula-project";
import { onTestFinished } from "vitest";
import { type AssetsCapability, memoryStorage, type RunStorage, type RunStorageCapability } from "aula-engine";

import type { EnvCapability, Pictures, ThreadCapability } from "../../src/capabilities.ts";
import { silentLog } from "./capabilities.ts";
import { getPoolMemoized } from "../../src/pool-node.ts";
import { nodeEngine } from "@beff/aula/node";
import { stillClock } from "./clock.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** Starts a worker thread: the `thread` capability. */
type Thread = (entry: URL, options: WorkerOptions) => Worker;

/** A `runStorage` for one test: it keeps the values that the test makes (its pool), reads the
 * values of the tests' bag that it does not have (the engine loads one time), and closes when the
 * test ends. */
export function testStorage(): RunStorage {
  const own = memoryStorage();
  const shared = tested.runStorage;
  const storage: RunStorage = {
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type of its key
    get: <T>(key: string): T | null | undefined => own.get<T>(key) ?? shared.get<T>(key),
    set: (key, value) => own.set(key, value),
    [Symbol.asyncDispose]: () => own[Symbol.asyncDispose](),
  };
  onTestFinished(() => storage[Symbol.asyncDispose]());
  return storage;
}

/** The parts of a bag whose pool runs on worker threads of this process. */
export function threads(): { runStorage: RunStorage; thread: Thread } {
  return { runStorage: testStorage(), thread: (entry, options) => new Worker(entry, options) };
}

/** A pool of `size` workers on threads of this process that closes at the end of the test. The
 * lines of the workers' output go to `err`. */
export function testPool(size: number, err: (line: string) => void): Pool {
  return getPoolMemoized(
    Capabilities.create<
      AssetsCapability | EnvCapability | RunStorageCapability | LogCapability | ThreadCapability | ClockCapability
    >({
      ...tested,
      ...threads(),
      log: { ...silentLog, err },
      env: { variables: {}, temp: "", cores: size, freeMemory: () => Number.POSITIVE_INFINITY },
      clock: stillClock,
    }),
  );
}

/** The answer of a fake worker to a task: its result, or its error. */
export type Reply = { kind: "result"; value: unknown } | { kind: "fail"; message: string };

/** The message of a fake worker that answers `request` with `reply`. */
const answerOf = (request: TaskRequest, reply: Reply): WorkerMessage =>
  reply.kind === "result"
    ? { kind: "result", id: request.id, value: reply.value, memory: 1 }
    : { kind: "fail", id: request.id, message: reply.message, memory: 1 };

/** Fake worker threads for a pool: a thread answers each task with `answer(task)` at once, or holds
 * it (`undefined`) until `release` answers it with `reply`. `run` has the parts of the bag (give
 * the size of the pool as `env.cores`). `sent` has every task that a thread got, `held` the tasks
 * that wait for `release`, `started` the threads that the pool started. */
export function fakeThreads(answer: (request: TaskRequest) => Reply | undefined | null): {
  run: { runStorage: RunStorage; thread: Thread };
  sent: TaskRequest[];
  held: () => number;
  started: () => number;
  release: (reply: (request: TaskRequest) => Reply) => void;
} {
  const sent: TaskRequest[] = [];
  const held: { request: TaskRequest; worker: EventEmitter }[] = [];
  let started = 0;
  const thread: Thread = () => {
    started += 1;
    const worker = new EventEmitter();
    const exit = (code: number): void => {
      queueMicrotask(() => worker.emit("exit", code));
    };
    const fake = Object.assign(worker, {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      postMessage: (message: ParentMessage): void => {
        if (message.kind === "shutdown") return exit(0);
        sent.push(message);
        const reply = answer(message);
        if (reply == null) held.push({ request: message, worker });
        else queueMicrotask(() => worker.emit("message", answerOf(message, reply)));
      },
      terminate: async (): Promise<number> => {
        exit(1);
        return 1;
      },
    });
    queueMicrotask(() => worker.emit("message", { kind: "ready" } satisfies WorkerMessage));
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool uses only these members of a Worker
    return fake as unknown as Worker;
  };
  return {
    run: { runStorage: testStorage(), thread },
    sent,
    held: () => held.length,
    started: () => started,
    release: (reply) => {
      for (const { request, worker } of held.splice(0)) worker.emit("message", answerOf(request, reply(request)));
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
