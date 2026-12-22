// The worker pool of the player (#938): one pool for each page, that runs tasks of any kind on N
// workers. This module is its core, with no platform in it: the queue, the state of each worker,
// the task protocol, the capabilities and the rules on errors. A transport gives it Web Workers
// (aula-player's src/pool/pool-browser.ts, #939).
//
// - A task names a module and an exported function (`taskRef`), and gives one argument. The
//   function gets the argument and the capabilities of its worker (`TaskCapabilities` of the
//   platform), and gives a result. A worker loads a module once and keeps it.
// - `run` gives a promise for each task. The tasks share one queue, first in, first out. The caller
//   keeps the order of its results.
// - The pool grows by need, up to its size (`browserSize`), on counts only (`workersToStart`): a
//   task that waits is needed now, so a worker starts for each task that waits, up to the size
//   (`workersNeeded` of schedule.ts with one due that is needed now, #1171). A caller that does not
//   need all its work now puts in the pool only the tasks that it needs now (the player's build,
//   videos.ts). The pool never shrinks: a page with no task starts no worker.
// - A task goes to an idle worker that already ran a task of its module, if there is one: the
//   parts of a kind of task (the engine, the model, the renderer) load once on each worker, on its
//   first task of that kind.
// - A task that throws rejects its promise with the error of the worker and its stack; the worker
//   runs the next task. A caller stops a task with its `signal`: a task that waits leaves the queue,
//   and the worker of a running task is stopped.
// - A task with an `affinity` runs on the one worker of its affinity, after the tasks of that
//   affinity before it, and that worker runs no other task. So a task kind keeps its state in its
//   worker (the canvas of the player's render worker). The worker of an affinity is not counted in
//   the size. When it stops, the next task of the affinity starts a new worker, with no state.
// - A worker that stops during a task fails that task. A worker that stops before it is ready
//   fails the pool: each task that waits fails with the reason, and the pool starts no more workers.
// - A task never waits for another task: only the page has a `Pool`, a task function cannot make one
//   from its capabilities, and `run` in a worker throws `task-in-task`.
//
// The state of each worker (#807): one state, and one pure function that changes it.
// `next(state, event)` gives the new state of one worker. It is the only place that changes it.
// `effects(pool, before, after)` gives what the pool does after a change. createPool runs these
// effects.
//
// - `warming`: the worker started and did not send `ready` yet.
// - `idle`: the worker waits for a task.
// - `running`: the worker runs task `job`.
// - `retiring`: the pool stops the worker: it closes or fails, or a caller stopped its task.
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

/** The pool of a page. Only the page has one.
 * `[Symbol.asyncDispose]` is `close`: `await using` closes the pool at the end of the scope, also
 * after an error. */
export interface Pool extends AsyncDisposable {
  readonly [POOL]: true;
  /** Runs `task` with `arg` on the next free worker: its result, or its error. */
  run<A, R>(task: TaskRef<A, R>, arg: A, options: RunOptions): Promise<R>;
  /** Runs `task` with `arg` on the next free worker: its result, or a task that failed as a
   * `Left`. A failure of the pool itself (`PoolFailure`) rejects. */
  tryRun<A, R>(task: TaskRef<A, R>, arg: A, options?: RunOptions | null | undefined): Promise<Either<Error, R>>;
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
 * worker still runs). */
export type WorkerMessage =
  | { readonly kind: "ready" }
  | { readonly kind: "result"; readonly id: number; readonly value: unknown }
  | {
      readonly kind: "fail";
      readonly id: number;
      readonly message: string;
      readonly stack?: string | null | undefined;
    };

/** How a worker ended: the pool stopped it (`exit`), or an error that no code of the worker handled. */
type WorkerEnd = { readonly type: "exit" } | { readonly type: "error"; readonly message: string };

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
  /** A message that is not of the protocol. */
  bad(text: string): void;
  end(end: WorkerEnd): void;
}

/** The platform of the pool: it starts one worker. */
export interface Transport {
  start(listener: WorkerListener): WorkerLink;
}

/** The options of a pool. */
export interface PoolOptions {
  /** The most workers for the tasks with no affinity (`browserSize`). */
  size: number;
  /** True in a worker: `run` throws `task-in-task`. */
  inWorker: boolean;
  /** Writes a line about the pool (a bad message of a worker). */
  log: (line: string) => void;
}

/** The estimate of the memory of one worker at its peak, in bytes. */
const WORKER_MEMORY = 512 * 1024 * 1024;

/** The size of the pool for `cpus` (`navigator.hardwareConcurrency`) and `deviceMemory`
 * (`navigator.deviceMemory`, in GiB, where the browser gives it): at most 2 workers (#1517), and
 * otherwise one worker for each CPU less the page's thread, not more than half the memory holds,
 * at least 1. */
export const browserSize = (cpus: number | undefined | null, deviceMemory?: number | null | undefined): number =>
  Math.max(
    1,
    Math.min(
      2,
      (cpus ?? 2) - 1,
      deviceMemory == null ? Number.POSITIVE_INFINITY : Math.floor((deviceMemory * 2 ** 30) / 2 / WORKER_MEMORY),
    ),
  );

/** The Phonon workers of the page for `cpus`: at most 2 (#1517), otherwise `cpus` less 4, at least 1.
 * The first worker runs the thread build (3 threads, `phonon-runtime.ts`); each other worker runs
 * one thread. */
export const phononWorkers = (cpus: number): number => Math.min(2, Math.max(1, cpus - 4));

/** The error of a task that puts another task on the pool: a task never waits for another task. */
function taskInTask(task: { readonly module: string; readonly name: string }): AulaError {
  return new AulaError({
    severity: "error",
    code: "task-in-task",
    message: `a task put the task ${task.name} of ${task.module} on the worker pool`,
    hint: "a task never waits for another task: the page splits the work into tasks and joins their results",
    stack: [],
    related: [],
  });
}

/** The objects in `value` that a `postMessage` moves in place of a copy: each `ArrayBuffer`
 * (also the whole buffer of a typed array that covers it), and each `MessagePort`,
 * `OffscreenCanvas` and `ImageBitmap` (by constructor name, where this thread has the class).
 * A sender does not use them after it posts the message. A `SharedArrayBuffer` is not moved:
 * every worker reads the same one. The transport posts them as its `Transferable[]`. */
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
}

/** How many workers the pool starts now, on counts only: a worker for each task that waits and that
 * no loading worker will take, up to `size`. The pool gives a task to an idle worker before it counts, so a task that waits
 * has no idle worker. The pool never stops a worker to shrink. */
export function workersToStart({ waiting, starting, live, size }: Counts): number {
  if (waiting === 0) return 0;
  return Math.max(0, Math.min(waiting - starting, workersNeeded([NOW], size) - live));
}

/** The state of one worker. */
export type WorkerState =
  | { readonly kind: "warming" }
  | { readonly kind: "idle" }
  | { readonly kind: "running"; readonly job: number }
  | { readonly kind: "retiring" }
  | { readonly kind: "dead"; readonly reason: string };

/** One event of a worker. */
export type WorkerEvent =
  /** The worker sent `ready`. */
  | { readonly type: "ready" }
  /** The pool gives task `job` to the worker. */
  | { readonly type: "send"; readonly job: number }
  /** The worker answered task `job` (a result or a fail). */
  | { readonly type: "answer"; readonly job: number }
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

/** The state of a worker after `event`. */
export function next(state: WorkerState, event: WorkerEvent): WorkerState {
  if (state.kind === "dead") return state;
  if (event.type === "exit" || event.type === "error") {
    const what = state.kind === "warming" ? "the worker did not start" : "the worker stopped";
    return { kind: "dead", reason: event.type === "exit" ? what : `${what} (${event.message})` };
  }
  if (event.type === "retire") return state.kind === "retiring" ? state : { kind: "retiring" };
  switch (state.kind) {
    case "warming":
      return event.type === "ready" ? { kind: "idle" } : state;
    case "idle":
      return event.type === "send" ? { kind: "running", job: event.job } : state;
    case "running":
      if (event.type !== "answer" || event.job !== state.job) return state;
      return { kind: "idle" };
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
  } else if (before.kind === "running" && after.kind === "retiring") {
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
  const { size, inWorker, log } = options;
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
    const count = workersToStart({ waiting, starting, live: shared, size });
    for (let i = 0; i < count; i++) start(undefined);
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
    pool = { kind: "failed", reason };
    for (const slot of live) dispatch(slot, { type: "retire" });
    failQueue();
  };

  const start = (affinity: string | undefined | null): void => {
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
          dispatch(s, { type: "answer", job: message.id });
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
    close,
    [Symbol.asyncDispose]: close,
  };
}

/** The worker side of the pool: answers each task with the export `name` of its module (`load`
 * gives it: a lazy of the worker, so it loads once), called with `services` (the capabilities of a task on the platform). `send` writes a message to the pool. The tasks run one at a time, in the order they came. A
 * `shutdown` message calls `stop` after the tasks before it, and each later message is dropped. A
 * task that throws answers with its message and stack. */
export function serveTasks(
  services: unknown,
  send: (message: WorkerMessage) => void,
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
      send({ kind: "result", id, value });
    } catch (error: unknown) {
      const e = error instanceof Error ? error : new Error(String(error), { cause: error });
      send({
        kind: "fail",
        id,
        message: e.message,
        ...(e.stack == null ? {} : { stack: e.stack }),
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
