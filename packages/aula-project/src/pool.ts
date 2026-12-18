// The worker pool of aula (#938): one pool for each process, that runs tasks of any kind on N
// workers. This module is its core, with no platform in it: the queue, the state of each worker,
// the task protocol, the capabilities and the rules on errors. A transport gives it workers: in
// Node a child process (@beff/aula-cli's pool-node.ts); in the browser a Web Worker (aula-player's
// src/pool/pool-browser.ts, #939).
//
// - A task names a module and an exported function (`taskRef`), and gives one argument. The
//   function gets the argument and the capabilities of its worker (`TaskCapabilities` of the
//   platform), and gives a result. A worker loads a module once and keeps it.
// - `run` gives a promise for each task. The tasks share one queue, first in, first out. The caller
//   keeps the order of its results.
// - The pool grows by need, up to its size (`poolSize`: the cores and the free memory), on counts
//   only (`workersToStart`): a task that waits is needed now, so a worker starts for each task
//   that waits, up to the size (`workersNeeded` of schedule.ts with one due that is needed now,
//   #1171). A caller that does not need all its work now puts in the pool only the tasks that it
//   needs now (the player's build, videos.ts). The pool never shrinks: a command with no task
//   starts no worker. When its first worker starts and the caller gave `cores`, the pool writes
//   one line with its size and those cores (`poolStarted`, #1366) to `log`.
// - The free memory can hold back a worker (#1221): with `PoolOptions.memory`, the pool reads it
//   before it starts workers, and starts only the workers that it holds now (`memoryHolds`: each
//   worker takes `memory.worker`, and `MEMORY_RESERVE` stays free for the system and the other
//   programs). The workers of other processes took their memory already, so a pool that starts
//   later starts fewer workers. It reads the memory again at each event of the pool (a new task, a
//   task that ends, a worker that ends), so it grows again when memory is free. A pool with tasks,
//   no worker and no room waits for memory up to `MEMORY_WAIT` seconds: every `MEMORY_TICK`
//   seconds (`memory.after`) it writes a line to the log and reads the memory again. Then it fails
//   (`noMemory`), so the command stops with an error.
// - A task goes to an idle worker that already ran a task of its module, if there is one: the
//   parts of a kind of task (the engine, the model, the renderer) load once on each worker, on its
//   first task of that kind.
// - A task that throws rejects its promise with the error of the worker and its stack; the worker
//   runs the next task. A caller stops a task with its `signal`: a task that waits leaves the queue,
//   and the worker of a running task is stopped.
// - A task with an `affinity` runs on the one worker of its affinity, after the tasks of that
//   affinity before it, and that worker runs no other task. So a task kind keeps its state in its
//   worker (the canvas of the player's render worker). The worker of an affinity is not counted in
//   the size, and it is never recycled. When it stops, the next task of the affinity starts a new
//   worker, with no state.
// - A worker whose memory is at or above `recycleAt` after a task is stopped; a new one starts
//   when a task waits (WebAssembly memory never shrinks: only the end of a worker gives it back).
// - A worker that stops during a task fails that task. A worker that stops before it is ready
//   fails the pool: each task that waits fails with the reason and the last lines of its stderr,
//   and the pool starts no more workers.
// - A task never waits for another task: only the main process has a `Pool` (`pool` of the
//   entry), a task function cannot make one from its capabilities, and `run` in a worker throws `task-in-task`.
//
// The state of each worker (#807): one state, and one pure function that changes it.
// `next(state, event)` gives the new state of one worker. It is the only place that changes it.
// `effects(pool, before, after)` gives what the pool does after a change. createPool runs these
// effects.
//
// - `warming`: the worker started and did not send `ready` yet.
// - `idle`: the worker waits for a task.
// - `running`: the worker runs task `job`.
// - `retiring`: the pool stops the worker. `why` is `recycle` (its memory is high after a task) or
//   `close` (the pool closes or fails, or a caller stopped its task).
// - `dead`: the worker ended. `reason` says why.

import { AulaError, type Either } from "aula-engine";

import { NOW, workersNeeded } from "./schedule.ts";

/** The brand of a pool: no code outside this module can make a value of `Pool`. */
const POOL: unique symbol = Symbol("aula pool");

/** A task: the export `name` of the module at `module` (a URL), with an argument of type `A` and a
 * result of type `R`. Make it with `taskRef`. */
export interface TaskRef<A, R> {
  readonly module: string;
  readonly name: string;
  /** Only for the types of the argument and the result: never set. */
  readonly types?: ((arg: A) => R) | null | undefined;
}

/** The task of the function `F` (`typeof module.name`), exported as `name` by the module at
 * `module`. `F` takes the capabilities of its worker and the argument. */
export function taskRef<F extends (capabilities: never, arg: never) => unknown>(
  module: URL,
  name: string,
): TaskRef<Parameters<F>[1], Awaited<ReturnType<F>>> {
  return { module: module.href, name };
}

/** Options of one task. */
export interface RunOptions {
  /** Stops the task: it fails with the reason of the signal. */
  signal?: AbortSignal | null | undefined;
  /** The tasks of one affinity run on one worker of their own, in order, and that worker runs no
   * other task. */
  affinity?: string | null | undefined;
}

/** The pool of a process. Only the main process has one.
 * `[Symbol.asyncDispose]` is `close`: `await using` closes the pool at the end of the scope, also
 * after an error. */
export interface Pool extends AsyncDisposable {
  readonly [POOL]: true;
  /** Runs `task` with `arg` on the next free worker: its result, or its error. */
  run<A, R>(task: TaskRef<A, R>, arg: A, options: RunOptions): Promise<R>;
  /** Runs `task` with `arg` on the next free worker: its result, or a task that failed as a
   * `Left`. A failure of the pool itself (`PoolFailure`) rejects. */
  tryRun<A, R>(task: TaskRef<A, R>, arg: A, options?: RunOptions | null | undefined): Promise<Either<Error, R>>;
  /** Starts workers now, up to `count` (and the size), before the tasks of the command, so that
   * their load overlaps the other work of the command. With `prepare`, each started worker runs
   * it first (a task with no argument that loads the parts of a kind of task); its result and its
   * error are dropped: the real tasks give the error. */
  warm(count: number, prepare?: TaskRef<undefined, unknown> | null | undefined): void;
  /** Stops every worker. A task that is not done fails. Then the pool runs no task. It ends when
   * every worker ended. */
  close(): Promise<void>;
}

/** The error of the pool itself: a worker that did not start, or a closed pool. A task that fails
 * on its own rejects with a plain `Error`. */
export class PoolFailure extends Error {
  override name = "PoolFailure";
}

/** A task from the pool to a worker. */
export interface TaskRequest {
  readonly kind: "task";
  readonly id: number;
  readonly module: string;
  readonly name: string;
  readonly arg: unknown;
}

/** One message from the pool to a worker: a task, or the request to exit (an idle worker). */
export type ParentMessage = TaskRequest | { readonly kind: "shutdown" };

/** One message from a worker: it is ready; the result of a task; or the error of a task (the
 * worker still runs). `memory` is the memory of the worker after the task, in bytes. */
export type WorkerMessage =
  | { readonly kind: "ready" }
  | { readonly kind: "result"; readonly id: number; readonly value: unknown; readonly memory: number }
  | {
      readonly kind: "fail";
      readonly id: number;
      readonly message: string;
      readonly stack?: string | null | undefined;
      readonly memory: number;
    };

/** How a worker ended: its exit, or that it could not start. */
type WorkerEnd =
  | {
      readonly type: "exit";
      readonly code: number | null | undefined;
      readonly signal: string | null | undefined;
      readonly stderr: readonly string[];
    }
  | { readonly type: "spawn-error"; readonly message: string }
  /** An error that no code of the worker handled (a Web Worker): the transport stopped it. */
  | { readonly type: "error"; readonly message: string };

/** One worker of a transport. */
interface WorkerLink {
  /** Sends a message to the worker. */
  send(message: ParentMessage): void;
  /** Stops the worker now, also during a task. */
  kill(): void;
}

/** What a transport tells the pool about one worker. */
export interface WorkerListener {
  message(message: WorkerMessage): void;
  /** A message that is not of the protocol (a bad line). */
  bad(text: string): void;
  end(end: WorkerEnd): void;
}

/** The platform of the pool: it starts one worker. */
export interface Transport {
  start(listener: WorkerListener): WorkerLink;
}

/** The options of a pool. */
export interface PoolOptions {
  /** The most workers for the tasks with no affinity (`poolSize`). */
  size: number;
  /** The cores that `size` was sized from, where the caller knows them: when the first worker
   * starts, the pool writes one line to `log` with `size` and `cores` (`poolStarted`). With no
   * `cores`, it writes no line. */
  cores?: number | undefined | null;
  /** A worker whose memory is at or above this after a task is stopped. */
  recycleAt: number;
  /** True in a worker: `run` throws `task-in-task`. */
  inWorker: boolean;
  /** Writes a line about the pool (a bad message of a worker). */
  log: (line: string) => void;
  /** The free memory now (`free`, read before workers start) and the memory of one worker, in
   * bytes (`memoryHolds`). With no `memory`, only `size` limits the workers. */
  memory?:
    | {
        readonly free: () => number;
        readonly worker: number;
        /** Calls `then` after `seconds`, unless it is disposed first: the ticks of the wait for memory. */
        readonly after: (seconds: number, then: () => void) => Disposable;
      }
    | null
    | undefined;
}

/** The size of a pool: one worker for each core (on 2 cores × 2 threads, 4 workers were 1.15×
 * faster than 2 on aula-voice and slower on a Phonon voice, at +600–840 MB a worker (#1368)), and
 * not more workers than the free memory holds at `workerMemory` bytes each. At least 1. */
export function poolSize(cores: number, freeMemory: number, workerMemory: number): number {
  return Math.max(1, Math.min(cores, Math.floor(freeMemory / workerMemory)));
}

/** The memory of one worker at its peak, in bytes, for the size of the pool (`poolSize`) and before
 * each worker starts (`memoryHolds`): in `aula export` of fixtures/bank-funding-and-solvency, 8
 * worker threads that narrate and render added about 3.0 GB to the process, about 380 MB each.
 * The estimate is 512 MB, above that, so that a burst of starts stays in the memory (#1221). */
export const WORKER_MEMORY = 512 * 1024 * 1024;

/** The cores of the machine in `/proc/cpuinfo` (Linux): the distinct pairs of `physical id` and
 * `core id`. Undefined when the text has no core ids (another system, or a CPU that does not list
 * them). */
export function physicalCores(cpuinfo: string): number | undefined | null {
  const cores = new Set<string>();
  let chip = "0";
  for (const line of cpuinfo.split("\n")) {
    const [key = "", value = ""] = line.split(":").map((part) => part.trim());
    if (key === "processor") chip = "0";
    if (key === "physical id") chip = value;
    if (key === "core id") cores.add(`${chip}:${value}`);
  }
  return cores.size === 0 ? undefined : cores.size;
}

/** The size of the pool for `cpus` (`navigator.hardwareConcurrency`) and `deviceMemory`
 * (`navigator.deviceMemory`, in GiB, where the browser gives it): at most 2 workers (#1517), and
 * otherwise one worker for each CPU less the page's thread, not more than half the memory holds,
 * at least 1. */
export const browserSize = (cpus: number | undefined | null, deviceMemory?: number | null | undefined): number =>
  Math.min(
    2,
    poolSize(
      Math.max(1, (cpus ?? 2) - 1),
      deviceMemory == null ? Number.POSITIVE_INFINITY : (deviceMemory * 2 ** 30) / 2,
      WORKER_MEMORY,
    ),
  );

/** The Phonon workers of the page for `cpus`: at most 2 (#1517), otherwise `cpus` less 4, at least 1.
 * The first worker runs the thread build (3 threads, `phonon-runtime.ts`); each other worker runs
 * one thread. */
export const phononWorkers = (cpus: number): number => Math.min(2, Math.max(1, cpus - 4));

/** The memory that a pool leaves free for the system and the other programs: 1 GiB (#1221). */
const MEMORY_RESERVE = 1024 * 1024 * 1024;

/** How many more workers of `workerMemory` bytes the free memory holds now: each one only when the
 * free memory, less its memory, leaves `MEMORY_RESERVE`. */
export function memoryHolds(freeMemory: number, workerMemory: number): number {
  return Math.max(0, Math.floor((freeMemory - MEMORY_RESERVE) / workerMemory));
}

/** How many more workers the memory lets a pool start now: `room` (`memoryHolds`) less the workers
 * that still load (`starting`: their memory is not taken yet). */
function memoryAllows(room: number, starting: number): number {
  return Math.max(0, room - starting);
}

/** `bytes` in GB, with one decimal. */
const gb = (bytes: number): string => `${(bytes / MEMORY_RESERVE).toFixed(1)} GB`;

/** A pool with tasks, no worker and no room for one waits this many seconds for memory (#1221). */
const MEMORY_WAIT = 60;
/** It reads the free memory again, and writes a line, every this many seconds. */
const MEMORY_TICK = 5;

/** The memory of now, for the lines of the wait for memory. */
const memoryNow = (freeMemory: number, workerMemory: number): string =>
  `${gb(freeMemory)} free, a worker needs ${gb(workerMemory)} and the system keeps 1 GB`;

/** The line of the log when the first worker of a pool starts: its size and the cores behind it. */
function poolStarted(size: number, cores: number): string {
  const workers = size === 1 ? "1 worker" : `${String(size)} workers`;
  const coreCount = cores === 1 ? "1 core" : `${String(cores)} cores`;
  return `aula: worker pool: ${workers} on ${coreCount}`;
}

/** The line of the log at `elapsed` seconds of the wait for memory. */
function waitingForMemory(freeMemory: number, workerMemory: number, elapsed: number): string {
  return `aula: waiting for memory to start a worker: ${memoryNow(freeMemory, workerMemory)} (${String(elapsed)} s of ${String(MEMORY_WAIT)} s)`;
}

/** The error of a pool that waited `MEMORY_WAIT` seconds and found no memory for a worker. */
function noMemory(freeMemory: number, workerMemory: number): string {
  return (
    `no memory for a worker after ${String(MEMORY_WAIT)} s: ${memoryNow(freeMemory, workerMemory)}. ` +
    "Other programs use the memory, often other aula commands of other agents on this machine. " +
    "Run this command again later."
  );
}

/** The error of a task that puts another task on the pool: a task never waits for another task. */
function taskInTask(task: { readonly module: string; readonly name: string }): AulaError {
  return new AulaError({
    severity: "error",
    code: "task-in-task",
    message: `a task put the task ${task.name} of ${task.module} on the worker pool`,
    hint: "a task never waits for another task: the main process splits the work into tasks and joins their results",
    stack: [],
    related: [],
  });
}

/** The objects in `value` that a `postMessage` moves in place of a copy: each `ArrayBuffer`
 * (also the whole buffer of a typed array that covers it), and each `MessagePort`,
 * `OffscreenCanvas` and `ImageBitmap` (by constructor name, where this thread has the class).
 * A sender does not use them after it posts the message. A `SharedArrayBuffer` is not moved:
 * every worker reads the same one. The browser transport posts them as its `Transferable[]`;
 * the Node transport keeps only the `ArrayBuffer`s of a result. */
export function transferables(value: unknown): object[] {
  const found = new Set<object>();
  const seen = new Set<object>();
  const walk = (item: unknown): void => {
    if (typeof item !== "object" || item == null || seen.has(item)) return;
    seen.add(item);
    if (item instanceof ArrayBuffer) {
      found.add(item);
      return;
    }
    if (ArrayBuffer.isView(item)) {
      const { buffer } = item;
      if (buffer instanceof ArrayBuffer && item.byteOffset === 0 && item.byteLength === buffer.byteLength)
        found.add(buffer);
      return;
    }
    const proto: unknown = Object.getPrototypeOf(item);
    for (let up: unknown = proto; typeof up === "object" && up != null; up = Object.getPrototypeOf(up)) {
      const ctor: unknown = Reflect.get(up, "constructor");
      const name = typeof ctor === "function" ? Reflect.get(ctor, "name") : undefined;
      if (name === "MessagePort" || name === "OffscreenCanvas" || name === "ImageBitmap") {
        found.add(item);
        return;
      }
    }
    if (Array.isArray(item)) {
      for (const each of item) walk(each);
      return;
    }
    if (proto !== Object.prototype && proto != null) return;
    for (const each of Object.values(item)) walk(each);
  };
  walk(value);
  return [...found];
}

/** The workers of a pool, by state, and the tasks that wait. */
export interface Counts {
  /** The tasks that wait for a worker. */
  readonly waiting: number;
  /** The workers that load (`warming`): each one takes a task that waits when it is ready. */
  readonly starting: number;
  /** All workers that did not end (also the ones that stop). */
  readonly live: number;
  /** The most workers. */
  readonly size: number;
  /** The workers that the free memory holds now (`memoryHolds`). */
  readonly room: number;
}

/** How many workers the pool starts now, on counts only: a worker for each task that waits and that
 * no loading worker will take, up to `size`, and only the workers that the memory allows
 * (`memoryAllows`). The pool gives a task to an idle worker before it counts, so a task that waits
 * has no idle worker. The pool never stops a worker to shrink. */
export function workersToStart({ waiting, starting, live, size, room }: Counts): number {
  if (waiting === 0) return 0;
  return Math.max(0, Math.min(waiting - starting, workersNeeded([NOW], size) - live, memoryAllows(room, starting)));
}

/** The state of one worker. */
export type WorkerState =
  | { readonly kind: "warming" }
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly job: number }
  | { readonly kind: "retiring"; readonly why: "recycle" | "close" }
  | { readonly kind: "dead"; readonly reason: string };

/** One event of a worker. */
export type WorkerEvent =
  /** The worker sent `ready`. */
  | { readonly type: "ready" }
  /** The pool gives task `job` to the worker. */
  | { readonly type: "send"; readonly job: number }
  /** The worker answered task `job` (a result or a fail), with its memory after the task, and the
   * limit of the pool. */
  | { readonly type: "answer"; readonly job: number; readonly memory: number; readonly recycleAt: number }
  /** The worker ended. */
  | WorkerEnd
  /** The pool stops the worker. */
  | { readonly type: "retire" };

/** The state of the pool. */
export type PoolState =
  | { readonly kind: "open" }
  | { readonly kind: "closed" }
  | { readonly kind: "failed"; readonly reason: string };

/** What the pool does after the change of one worker. */
export interface Effects {
  /** The worker can take a task. */
  readonly free: boolean;
  /** The task that the worker ran fails with this error: its answer will not come. */
  readonly lose: { readonly job: number; readonly message: string } | undefined | null;
  /** Stop the worker: a `shutdown` message to an idle worker, else kill it. */
  readonly stop: "shutdown" | "kill" | undefined | null;
  /** The pool fails with this error. */
  readonly fail: string | undefined | null;
}

/** Why a worker ended, in words. */
const ended = (end: WorkerEnd): string => {
  if (end.type === "spawn-error") return `cannot run it: ${end.message}`;
  if (end.type === "error") return end.message;
  return end.signal != null ? `signal ${end.signal}` : `exit ${String(end.code)}`;
};

/** The state of a worker after `event`. */
export function next(state: WorkerState, event: WorkerEvent): WorkerState {
  if (state.kind === "dead") return state;
  if (event.type === "exit" || event.type === "spawn-error" || event.type === "error") {
    if (state.kind !== "warming") return { kind: "dead", reason: `the worker stopped (${ended(event)})` };
    const stderr = event.type === "exit" ? event.stderr : [];
    return { kind: "dead", reason: [`the worker did not start (${ended(event)})`, ...stderr].join("\n") };
  }
  if (event.type === "retire") return state.kind === "retiring" ? state : { kind: "retiring", why: "close" };
  switch (state.kind) {
    case "warming":
      return event.type === "ready" ? { kind: "idle" } : state;
    case "idle":
      return event.type === "send" ? { kind: "running", job: event.job } : state;
    case "running":
      if (event.type !== "answer" || event.job !== state.job) return state;
      return event.memory >= event.recycleAt ? { kind: "retiring", why: "recycle" } : { kind: "idle" };
    case "retiring":
      break;
  }
  return state;
}

/** What the pool does after a worker changed from `before` to `after`, while the pool is `pool`. */
export function effects(pool: PoolState, before: WorkerState, after: WorkerState): Effects {
  const open = pool.kind === "open";
  const free = after.kind === "idle" && before.kind !== "idle";
  let lose: Effects["lose"];
  if (before.kind === "running" && after.kind === "dead") {
    lose = { job: before.job, message: after.reason };
  } else if (before.kind === "running" && after.kind === "retiring" && after.why === "close") {
    lose = { job: before.job, message: "the task stopped: the worker pool stopped" };
  }
  let stop: Effects["stop"];
  if (after.kind === "retiring" && before.kind !== "retiring") stop = before.kind === "idle" ? "shutdown" : "kill";
  const fail = open && before.kind === "warming" && after.kind === "dead" ? after.reason : undefined;
  return { free, lose, stop, fail };
}

/** One task that is not done. */
interface Job {
  readonly id: number;
  readonly request: TaskRequest;
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  /** How a task that failed ends: `run` rejects with the error; `tryRun` resolves a `Left`. */
  readonly fail: (error: Error) => void;
  readonly signal: AbortSignal | undefined | null;
  readonly abort: () => void;
  readonly affinity: string | undefined | null;
}

/** One worker and its state. */
interface Slot {
  state: WorkerState;
  readonly link: WorkerLink;
  readonly done: Promise<void>;
  readonly end: () => void;
  /** The affinity of the worker: it runs only the tasks of this affinity. */
  readonly affinity: string | undefined | null;
  /** The modules of the tasks that the worker ran: their parts are loaded. */
  readonly modules: Set<string>;
}

/** The pool of `options.size` workers of `transport`. */
export function createPool(transport: Transport, options: PoolOptions): Pool {
  const { size, cores, recycleAt, inWorker, log, memory } = options;
  /** The free memory now and the workers that it holds now. */
  const room = (): { free: number; workers: number } => {
    if (memory == null) return { free: Number.POSITIVE_INFINITY, workers: Number.POSITIVE_INFINITY };
    const free = memory.free();
    return { free, workers: memoryHolds(free, memory.worker) };
  };
  /** Whether the line of the size was written: it goes out with the first worker that starts. */
  let announced = false;
  const announce = (): void => {
    if (announced || cores == null) return;
    announced = true;
    log(poolStarted(size, cores));
  };
  /** The wait for memory (tasks, no worker, no room): its seconds, and its next tick. */
  let wait: { elapsed: number; tick: Disposable | undefined | null } | undefined | null;
  const stopWait = (): void => {
    wait?.tick?.[Symbol.dispose]();
    wait = undefined;
  };
  /** One step of the wait for memory: a line and the next tick, or the failure after
   * `MEMORY_WAIT` seconds. Nothing when a tick is already due. */
  const waitForMemory = (free: number): void => {
    if (memory == null) return;
    wait ??= { elapsed: 0, tick: undefined };
    const current = wait;
    if (current.tick != null) return;
    if (current.elapsed >= MEMORY_WAIT) {
      stopWait();
      fail(noMemory(free, memory.worker));
      return;
    }
    log(waitingForMemory(free, memory.worker, current.elapsed));
    current.tick = memory.after(MEMORY_TICK, () => {
      current.tick = undefined;
      current.elapsed += MEMORY_TICK;
      pump();
    });
  };
  const live = new Set<Slot>();
  /** The tasks that wait for a worker, first in, first out. */
  const queue: Job[] = [];
  /** The running tasks, by id. */
  const running = new Map<number, Job>();
  let pool: PoolState = { kind: "open" };
  let nextJob = 1;

  /** Ends `job`: it no longer listens to its signal. */
  const settle = (job: Job): void => {
    job.signal?.removeEventListener("abort", job.abort);
  };

  /** Fails every task that waits, when the pool is not open. */
  const failQueue = (): void => {
    if (pool.kind === "open") return;
    const reason = pool.kind === "failed" ? pool.reason : "the worker pool is closed";
    for (const job of queue.splice(0)) {
      settle(job);
      job.reject(new PoolFailure(reason));
    }
  };

  /** Gives the waiting tasks to idle workers, and starts workers for the rest, up to `size`. */
  const pump = (): void => {
    failQueue();
    if (pool.kind !== "open") return;
    for (;;) {
      // The first task that waits for an idle worker of its affinity (or of none).
      let slot: Slot | undefined | null;
      const index = queue.findIndex((job) => {
        const idle = [...live].filter((s) => s.state.kind === "idle" && s.affinity === job.affinity);
        // A worker that has the parts of this kind of task, else any idle worker.
        slot = idle.find((s) => s.modules.has(job.request.module)) ?? idle[0];
        return slot != null;
      });
      const [job] = index < 0 ? [] : queue.splice(index, 1);
      if (job == null || slot == null) break;
      slot.modules.add(job.request.module);
      running.set(job.id, job);
      dispatch(slot, { type: "send", job: job.id });
      slot.link.send(job.request);
    }
    // The workers of no affinity grow by need (`workersToStart`); an affinity worker is not counted.
    const { shared, starting } = counted();
    const waiting = queue.filter((job) => job.affinity == null).length;
    const now = waiting > 0 ? room() : undefined;
    // Tasks, no worker, and no room for one: the pool waits for memory.
    if (now != null && shared === 0 && now.workers === 0) waitForMemory(now.free);
    else stopWait();
    if (now != null && pool.kind === "open") {
      const count = workersToStart({ waiting, starting, live: shared, size, room: now.workers });
      for (let i = 0; i < count; i++) start(undefined);
    }
    // An affinity with a task that waits and no worker: its worker starts.
    for (const job of queue) {
      const { affinity } = job;
      if (affinity == null) continue;
      if ([...live].some((slot) => slot.affinity === affinity && slot.state.kind !== "retiring")) continue;
      start(affinity);
    }
  };

  /** The live workers with no affinity (the ones that `size` counts), and the ones of them that load. */
  const counted = (): { shared: number; starting: number } => {
    let starting = 0;
    let shared = 0;
    for (const slot of live) {
      if (slot.affinity != null) continue;
      shared += 1;
      if (slot.state.kind === "warming") starting += 1;
    }
    return { shared, starting };
  };

  const dispatch = (slot: Slot, event: WorkerEvent): void => {
    const before = slot.state;
    const after = next(before, event);
    if (after === before) return;
    slot.state = after;
    if (after.kind === "dead") {
      live.delete(slot);
      slot.end();
    }
    const effect = effects(pool, before, after);
    if (effect.lose != null) {
      const job = running.get(effect.lose.job);
      running.delete(effect.lose.job);
      if (job != null) {
        settle(job);
        if (pool.kind === "failed") job.reject(new PoolFailure(pool.reason));
        else job.fail(new Error(effect.lose.message));
      }
    }
    if (effect.stop === "shutdown") slot.link.send({ kind: "shutdown" });
    else if (effect.stop === "kill") slot.link.kill();
    if (effect.fail != null) fail(effect.fail);
    // A worker is free, or one ended: the waiting tasks go on.
    if (effect.free || after.kind === "dead") pump();
  };

  const fail = (reason: string): void => {
    stopWait();
    pool = { kind: "failed", reason };
    for (const slot of live) dispatch(slot, { type: "retire" });
    failQueue();
  };

  const start = (affinity: string | undefined | null): void => {
    announce();
    const { promise: done, resolve: end } = Promise.withResolvers<void>();
    let slot: Slot | undefined | null;
    const pending: Array<(s: Slot) => void> = [];
    const later = (act: (s: Slot) => void): void => {
      if (slot == null) pending.push(act);
      else act(slot);
    };
    const link = transport.start({
      message: (message) =>
        later((s) => {
          if (message.kind === "ready") {
            dispatch(s, { type: "ready" });
            return;
          }
          const job = running.get(message.id);
          if (s.state.kind !== "running" || s.state.job !== message.id || job == null) {
            // A worker that the pool stops can still answer the task that the pool gave up.
            if (s.state.kind !== "retiring") log(`worker: unexpected ${message.kind} message`);
            return;
          }
          running.delete(message.id);
          settle(job);
          if (message.kind === "result") job.resolve(message.value);
          else {
            const error = new Error(message.message);
            if (message.stack != null) error.stack = message.stack;
            job.fail(error);
          }
          // The worker of an affinity keeps its state: it is never recycled.
          const limit = s.affinity == null ? recycleAt : Number.POSITIVE_INFINITY;
          dispatch(s, { type: "answer", job: message.id, memory: message.memory, recycleAt: limit });
        }),
      bad: (text) => log(`worker: bad message: ${text}`),
      end: (event) => later((s) => dispatch(s, event)),
    });
    slot = { state: { kind: "warming" }, link, done, end, affinity, modules: new Set() };
    live.add(slot);
    for (const act of pending.splice(0)) act(slot);
  };

  /** Puts `task` with `arg` on the queue; `resolve`, `reject` and `failed` settle the caller's
   * promise. */
  const enqueue = <A, R>(
    task: TaskRef<A, R>,
    arg: A,
    runOptions: RunOptions | null | undefined,
    resolve: (value: R) => void,
    reject: (error: Error) => void,
    failed: (error: Error) => void,
  ): void => {
    const { signal, affinity } = runOptions ?? {};
    const id = nextJob++;
    const abort = (): void => {
      const reason: unknown = signal?.reason;
      const error = reason instanceof Error ? reason : new Error("the task stopped");
      const waiting = queue.indexOf(job);
      if (waiting >= 0) queue.splice(waiting, 1);
      if (running.get(id) === job) {
        running.delete(id);
        const slot = [...live].find((s) => s.state.kind === "running" && s.state.job === id);
        if (slot != null) dispatch(slot, { type: "retire" });
      }
      settle(job);
      job.fail(error);
    };
    // The pool wrote the task in the same run, with the types of `task`.
    const job: Job = {
      id,
      request: { kind: "task", id, module: task.module, name: task.name, arg },
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the worker answers with the result type of `task`
      resolve: resolve as (value: unknown) => void,
      reject,
      fail: failed,
      signal,
      abort,
      affinity,
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    queue.push(job);
    pump();
  };

  /** Stops every worker (`Pool.close`). */
  const close = async (): Promise<void> => {
    if (pool.kind === "open") pool = { kind: "closed" };
    stopWait();
    const slots = [...live];
    for (const slot of slots) dispatch(slot, { type: "retire" });
    failQueue();
    await Promise.all(slots.map((slot) => slot.done));
  };

  return {
    [POOL]: true,
    run<A, R>(task: TaskRef<A, R>, arg: A, runOptions: RunOptions): Promise<R> {
      if (inWorker) throw taskInTask(task);
      return new Promise<R>((resolve, reject) => {
        enqueue(task, arg, runOptions, resolve, reject, reject);
      });
    },
    tryRun<A, R>(task: TaskRef<A, R>, arg: A, runOptions?: RunOptions | null | undefined): Promise<Either<Error, R>> {
      if (inWorker) throw taskInTask(task);
      return new Promise<Either<Error, R>>((resolve, reject) => {
        enqueue(
          task,
          arg,
          runOptions,
          (right) => resolve({ _tag: "Right", right }),
          reject,
          (error) => (error instanceof PoolFailure ? reject(error) : resolve({ _tag: "Left", left: error })),
        );
      });
    },
    warm(count, prepare) {
      if (inWorker || pool.kind !== "open") return;
      const { shared: before, starting } = counted();
      const more = Math.min(Math.min(count, size) - before, memoryAllows(room().workers, starting));
      for (let i = 0; i < more; i++) start(undefined);
      if (prepare != null) {
        for (let i = 0; i < more; i++) {
          const id = nextJob++;
          queue.push({
            id,
            request: { kind: "task", id, module: prepare.module, name: prepare.name, arg: undefined },
            resolve: () => undefined,
            reject: () => undefined,
            fail: () => undefined,
            signal: undefined,
            abort: () => undefined,
            affinity: undefined,
          });
        }
      }
      pump();
    },
    close,
    [Symbol.asyncDispose]: close,
  };
}

/** The module at the URL `module`: its exports by name. */
export function importModule(module: string): Promise<Record<string, unknown>> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a module namespace: its exports by name
  return import(module) as Promise<Record<string, unknown>>;
}

/** The worker side of the pool: answers each task with the export `name` of its module (`load`
 * gives it: a lazy of the worker, so it loads once), called with `services` (the capabilities of a task on the platform). `send` writes a message to the pool, and
 * `memory` gives the memory of the worker. The tasks run one at a time, in the order they came. A
 * `shutdown` message calls `stop` after the tasks before it, and each later message is dropped. A
 * task that throws answers with its message and stack. */
export function serveTasks(
  services: unknown,
  send: (message: WorkerMessage) => void,
  memory: () => number,
  load: (module: string) => Promise<Record<string, unknown>>,
  stop: () => void,
): (message: ParentMessage) => void {
  let open = true;
  let chain = Promise.resolve();
  const serve = async (message: TaskRequest): Promise<void> => {
    const { id, module, name, arg } = message;
    try {
      const exported = (await load(module))[name];
      if (typeof exported !== "function") throw new Error(`the module ${module} has no task ${name}`);
      const value: unknown = await exported(services, arg);
      send({ kind: "result", id, value, memory: memory() });
    } catch (error: unknown) {
      const e = error instanceof Error ? error : new Error(String(error));
      send({
        kind: "fail",
        id,
        message: e.message,
        ...(e.stack == null ? {} : { stack: e.stack }),
        memory: memory(),
      });
    }
  };
  return (message) => {
    if (!open) return;
    if (message.kind === "shutdown") {
      open = false;
      void chain.then(() => {
        stop();
      });
      return;
    }
    chain = chain.then(() => serve(message));
  };
}

/** The result of a task as an Either: `Left` with the error of a task that failed (it threw, or
 * its worker stopped). A failure of the pool itself (`PoolFailure`) goes up. */
export async function attempt<R>(running: Promise<R>): Promise<Either<Error, R>> {
  try {
    return { _tag: "Right", right: await running };
  } catch (error: unknown) {
    if (error instanceof PoolFailure || !(error instanceof Error)) throw error;
    return { _tag: "Left", left: error };
  }
}
