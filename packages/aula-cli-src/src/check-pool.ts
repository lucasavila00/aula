// A pool of long-lived check worker processes for playlist `aula check`.
// Each worker loads the engine and weights once, then runs many projects. The parent sends typed
// JSON jobs on stdin and reads typed JSON results on stdout (check-worker-protocol.ts).
//
// The state of each worker (#807): one state, and one pure function that changes it.
// `next(state, event)` gives the new state of one worker. It is the only place that changes it.
// `effects(pool, before, after)` gives what the pool does after a change: free the worker for a
// job, end a lost job, stop the process, start a new worker, or fail the pool. createCheckPool
// runs these effects. It has no other rules.
//
// The states of a worker:
//
// - `warming`: the process started and did not send `ready` yet (it loads the engine and weights).
// - `idle`: the worker waits for a job.
// - `running`: the worker runs job `job`.
// - `retiring`: the pool stops the worker. `why` is `recycle` (its RSS is high after a job) or
//   `close` (the pool closes or fails).
// - `dead`: the process ended. `reason` says why.
//
// The pool is `open`, `closed` (by `close`) or `failed`. A worker that ends in `warming` is a
// failure of the pool, not of one job: the pool fails, and each check that waits fails with the
// reason and the stderr of the worker. A worker that ends in `idle` or `running` is replaced once
// (its job fails); when the new worker ends in `warming`, that is the failure above. So the pool
// starts no more workers than its size, plus one for each worker that was ready. A pool that is not
// `open` starts no worker.

import type { ChildProcessByStdio } from "node:child_process";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import type { LogCapability, SpawnCapability } from "./capabilities.ts";
import { encodeMessage, parseWorkerMessage, type CheckJob } from "./check-worker-protocol.ts";

/** The worker entry (source in a checkout, compiled file in the npm package). */
const CHECK_WORKER = fileURLToPath(
  new URL(import.meta.url.endsWith(".ts") ? "check-worker.ts" : "check-worker.js", import.meta.url),
);

/** Recycle a worker after a job when its RSS is at or above this many bytes (1 GiB).
 * Today's 4-child peak is about 2 GiB; one warm worker holds about 350 MiB after load. */
export const CHECK_WORKER_RSS_CAP = 1024 * 1024 * 1024;

/** The last lines of stderr of a worker that did not start, in its error. */
const STDERR_LINES = 20;

/** Milliseconds from the stop of a worker to SIGKILL, when it did not end. */
const KILL_AFTER = 5_000;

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
  /** The pool gives job `job` to the worker. */
  | { readonly type: "send"; readonly job: number }
  /** The worker answered job `job` (a result or a fail), with its RSS after the job. */
  | { readonly type: "answer"; readonly job: number; readonly rss: number }
  /** The process ended. `stderr`: its last lines. */
  | {
      readonly type: "exit";
      readonly code: number | null;
      readonly signal: string | null;
      readonly stderr: readonly string[];
    }
  /** The process could not start. */
  | { readonly type: "spawn-error"; readonly message: string }
  /** The pool stops the worker. */
  | { readonly type: "retire" };

/** The state of the pool. */
export type PoolState =
  | { readonly kind: "open" }
  | { readonly kind: "closed" }
  | { readonly kind: "failed"; readonly reason: string };

/** What the pool does after the change of one worker. */
export interface Effects {
  /** The worker can take a job: give it to a check that waits. */
  readonly free: boolean;
  /** The job that the worker ran ends with this error: its answer will not come. */
  readonly lose: { readonly job: number; readonly message: string } | undefined;
  /** Stop the process: a `shutdown` message to an idle worker, else SIGTERM. */
  readonly stop: "shutdown" | "kill" | undefined;
  /** Start a new worker in the place of this one. */
  readonly replace: boolean;
  /** The pool fails with this error. */
  readonly fail: string | undefined;
}

/** Why a process ended, in words. */
const ended = (event: Extract<WorkerEvent, { type: "exit" | "spawn-error" }>): string => {
  if (event.type === "spawn-error") return `cannot run it: ${event.message}`;
  return event.signal !== null ? `signal ${event.signal}` : `exit ${String(event.code)}`;
};

/** The state of a worker after `event`. */
export function next(state: WorkerState, event: WorkerEvent): WorkerState {
  if (state.kind === "dead") return state;
  if (event.type === "exit" || event.type === "spawn-error") {
    if (state.kind !== "warming") return { kind: "dead", reason: `the check worker stopped (${ended(event)})` };
    const stderr = event.type === "exit" ? event.stderr : [];
    return { kind: "dead", reason: [`the check worker did not start (${ended(event)})`, ...stderr].join("\n") };
  }
  if (event.type === "retire") return state.kind === "retiring" ? state : { kind: "retiring", why: "close" };
  switch (state.kind) {
    case "warming":
      return event.type === "ready" ? { kind: "idle" } : state;
    case "idle":
      return event.type === "send" ? { kind: "running", job: event.job } : state;
    case "running":
      if (event.type !== "answer" || event.job !== state.job) return state;
      return event.rss >= CHECK_WORKER_RSS_CAP ? { kind: "retiring", why: "recycle" } : { kind: "idle" };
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
    lose = { job: before.job, message: `error: ${after.reason}` };
  } else if (before.kind === "running" && after.kind === "retiring" && after.why === "close") {
    lose = { job: before.job, message: "error: the check stopped: the check worker pool stopped" };
  }
  let stop: Effects["stop"];
  if (after.kind === "retiring" && before.kind !== "retiring") stop = before.kind === "idle" ? "shutdown" : "kill";
  const crashed = (before.kind === "idle" || before.kind === "running") && after.kind === "dead";
  const recycled = after.kind === "retiring" && after.why === "recycle" && before.kind !== "retiring";
  const replace = open && (crashed || recycled);
  const fail = open && before.kind === "warming" && after.kind === "dead" ? after.reason : undefined;
  return { free, lose, stop, replace, fail };
}

/** One project's check result, as `checkRoot` prints it. */
interface CheckPoolResult {
  readonly ok: boolean;
  readonly lines: readonly string[];
}

/** The pool API: run checks on warm workers, then stop them. */
export interface CheckPool {
  /** Runs one check. It fails when the pool fails (a worker did not start) or is closed. */
  check(job: {
    cwd: string;
    projectFolder: string;
    json: boolean;
    includeDrafts: boolean;
    label: string;
  }): Promise<CheckPoolResult>;
  /** Stops every worker and starts none. It ends when every process ended. */
  close(): Promise<void>;
}

/** One worker process and its state. */
interface Slot {
  state: WorkerState;
  readonly child: ChildProcessByStdio<Writable, Readable, Readable>;
  /** The last lines of its stderr. */
  readonly stderr: string[];
  /** Resolves when the worker is dead. */
  readonly done: Promise<void>;
  readonly end: () => void;
}

/** A check that waits for its answer. */
interface Waiting {
  resolve(result: CheckPoolResult): void;
  reject(error: Error): void;
}

/** Starts `size` workers, runs jobs on free workers, and recycles a worker when RSS is high. */
export function createCheckPool(
  capabilities: Capabilities<LogCapability | SpawnCapability>,
  node: string,
  size: number,
): CheckPool {
  /** The workers that are not dead. */
  const live = new Set<Slot>();
  /** The checks that wait for a free worker. */
  const queue: Array<() => void> = [];
  const jobs = new Map<number, Waiting>();
  let pool: PoolState = { kind: "open" };
  let nextJob = 1;

  /** Gives free workers to the checks that wait (or fails them when the pool is not open). */
  const release = (): void => {
    for (const take of queue.splice(0)) take();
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
    if (effect.lose !== undefined) {
      const waiting = jobs.get(effect.lose.job);
      jobs.delete(effect.lose.job);
      if (pool.kind === "failed") waiting?.reject(new Error(pool.reason));
      else waiting?.resolve({ ok: false, lines: [effect.lose.message] });
    }
    if (effect.stop !== undefined) stop(slot, effect.stop);
    if (effect.fail !== undefined) fail(effect.fail);
    if (effect.replace) start();
    if (effect.free) release();
  };

  const stop = (slot: Slot, how: "shutdown" | "kill"): void => {
    if (how === "shutdown") slot.child.stdin.end(encodeMessage({ kind: "shutdown", id: 0 }));
    else slot.child.kill("SIGTERM");
    setTimeout(() => {
      if (slot.state.kind !== "dead") slot.child.kill("SIGKILL");
    }, KILL_AFTER).unref();
  };

  const fail = (reason: string): void => {
    pool = { kind: "failed", reason };
    for (const slot of live) dispatch(slot, { type: "retire" });
    release();
  };

  const start = (): void => {
    const child = capabilities.spawn(node, [CHECK_WORKER], { stdio: ["pipe", "pipe", "pipe"] });
    const { promise: done, resolve: end } = Promise.withResolvers<void>();
    const slot: Slot = { state: { kind: "warming" }, child, stderr: [], done, end };
    live.add(slot);

    // A write to a worker that ended fails here; its `close` event ends the job.
    child.stdin.on("error", () => undefined);

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      for (const line of chunk.split("\n")) {
        if (line === "") continue;
        capabilities.log.err(line);
        slot.stderr.push(line);
        if (slot.stderr.length > STDERR_LINES) slot.stderr.shift();
      }
    });

    child.on("error", (error) => dispatch(slot, { type: "spawn-error", message: error.message }));

    const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
    stdout.on("line", (text) => {
      const message = parseWorkerMessage(text);
      if (message === undefined) {
        capabilities.log.err(`check worker: bad message: ${text}`);
        return;
      }
      if (message.kind === "ready") {
        dispatch(slot, { type: "ready" });
        return;
      }
      const waiting = jobs.get(message.id);
      if (slot.state.kind !== "running" || slot.state.job !== message.id || waiting === undefined) {
        // A worker that the pool stops can still answer the job that the pool gave up.
        if (slot.state.kind !== "retiring") capabilities.log.err(`check worker: unexpected ${message.kind} message`);
        return;
      }
      jobs.delete(message.id);
      if (message.kind === "result") waiting.resolve({ ok: message.ok, lines: message.lines });
      else waiting.resolve({ ok: false, lines: message.message.split("\n") });
      dispatch(slot, { type: "answer", job: message.id, rss: message.rss });
    });

    child.on("close", (code, signal) => {
      stdout.close();
      dispatch(slot, { type: "exit", code, signal, stderr: slot.stderr });
    });
  };

  for (let i = 0; i < Math.max(1, size); i++) start();

  return {
    check(job) {
      const id = nextJob++;
      const request: CheckJob = {
        kind: "check",
        id,
        cwd: job.cwd,
        projectFolder: job.projectFolder,
        json: job.json,
        includeDrafts: job.includeDrafts,
      };
      return new Promise((resolve, reject) => {
        // Gives the job to an idle worker at once, so no other check takes it; else waits.
        const take = (): void => {
          if (pool.kind === "failed") {
            reject(new Error(pool.reason));
            return;
          }
          if (pool.kind === "closed") {
            reject(new Error("check worker pool is closed"));
            return;
          }
          const slot = [...live].find((entry) => entry.state.kind === "idle");
          if (slot === undefined) {
            queue.push(take);
            return;
          }
          jobs.set(id, { resolve, reject });
          dispatch(slot, { type: "send", job: id });
          slot.child.stdin.write(encodeMessage(request));
        };
        take();
      });
    },

    async close() {
      if (pool.kind === "open") pool = { kind: "closed" };
      const slots = [...live];
      for (const slot of slots) dispatch(slot, { type: "retire" });
      release();
      await Promise.all(slots.map((slot) => slot.done));
    },
  };
}
