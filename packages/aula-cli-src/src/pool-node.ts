// The Node transport of the worker pool (`@beff/aula-project/pool`): each worker is a child
// process (`node pool-worker.ts`) that lives for many tasks. The messages go on its stdin and its
// stdout (pool-protocol.ts: JSON lines, and binary frames for typed arrays). Its stderr goes to
// the log, and its last lines are in the error of a worker that does not start. Child processes,
// not threads: WebAssembly memory never shrinks, and only the end of a process gives it back, so a
// worker whose RSS is high after a task is stopped (`RSS_CAP`).

import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import { createPool, type Pool, type TaskRef, taskRef, type WorkerMessage } from "@beff/aula-project/pool";

import type { EnvCapability, LogCapability, SpawnCapability, TaskCapabilities } from "./capabilities.ts";
import { encodeMessage, MessageReader } from "./pool-protocol.ts";

/** The worker entry (source in a checkout, compiled file in the npm package). */
const POOL_WORKER = fileURLToPath(
  new URL(import.meta.url.endsWith(".ts") ? "pool-worker.ts" : "pool-worker.js", import.meta.url),
);

/** The environment variable that a worker process has: `run` in a worker throws `task-in-task`. */
const POOL_WORKER_MARK = "AULA_POOL_WORKER";

/** Stop a worker after a task when its RSS is at or above this many bytes (1 GiB). One worker with
 * the engine and aula-voice holds about 350 MiB. */
const RSS_CAP = 1024 * 1024 * 1024;

/** The memory of one worker at its peak, in bytes, for the size of the pool (`poolSize`): one
 * worker with the engine, the G2P data and aula-voice holds about 380 MB, and one that also renders
 * chapters about 520 MB (measured on `aula export` of examples/bank-funding-and-solvency). */
export const WORKER_MEMORY = 512 * 1024 * 1024;

/** The cores of the machine in `/proc/cpuinfo` (Linux): the distinct pairs of `physical id` and
 * `core id`. Undefined when the text has no core ids (another system, or a CPU that does not list
 * them). */
export function physicalCores(cpuinfo: string): number | undefined {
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

/** The last lines of stderr of a worker that did not start, in its error. */
const STDERR_LINES = 20;

/** Milliseconds from the stop of a worker to SIGKILL, when it did not end. */
const KILL_AFTER = 5_000;

/** A task of a Node worker: the function `F` (`typeof module.name`), exported as `name` by the
 * module at `module`. `F` takes at most `TaskCapabilities`, and its argument: a function that needs
 * the pool or `spawn` is not a task, and this does not type-check. */
export function nodeTask<F extends (capabilities: TaskCapabilities, arg: never) => unknown>(
  module: URL,
  name: string,
): TaskRef<Parameters<F>[1], Awaited<ReturnType<F>>> {
  return taskRef<F>(module, name);
}

/** True when `value` is a message of a worker. */
function isWorkerMessage(value: unknown): value is WorkerMessage {
  if (typeof value !== "object" || value === null) return false;
  const kind: unknown = Reflect.get(value, "kind");
  if (kind === "ready") return true;
  const id: unknown = Reflect.get(value, "id");
  const memory: unknown = Reflect.get(value, "memory");
  if (typeof id !== "number" || typeof memory !== "number") return false;
  if (kind === "fail") return typeof Reflect.get(value, "message") === "string";
  return kind === "result";
}

/** The pool of this process: at most `size` worker processes of `node` (`poolSize` in the CLI). In a worker process, its `run` throws `task-in-task`. `entry` is the worker entry (a test
 * passes its own). */
export function nodePool(
  capabilities: Capabilities<EnvCapability | LogCapability | SpawnCapability>,
  node: string,
  size: number,
  entry: string = POOL_WORKER,
): Pool {
  return createPool(
    {
      start(listener) {
        const child = capabilities.spawn(node, [entry], {
          stdio: ["pipe", "pipe", "pipe"],
          env: { ...capabilities.env.variables, [POOL_WORKER_MARK]: "1" },
        });
        const stderr: string[] = [];
        let closed = false;
        // A write to a worker that ended fails here; its `close` event ends the task.
        child.stdin.on("error", () => undefined);
        child.stderr.setEncoding("utf8");
        child.stderr.on("data", (chunk: string) => {
          for (const line of chunk.split("\n")) {
            if (line === "") continue;
            capabilities.log.err(line);
            stderr.push(line);
            if (stderr.length > STDERR_LINES) stderr.shift();
          }
        });
        const reader = new MessageReader();
        child.stdout.on("data", (chunk: Buffer) => {
          for (const message of reader.push(chunk)) {
            if (isWorkerMessage(message)) listener.message(message);
            else listener.bad(JSON.stringify(message));
          }
        });
        child.on("error", (error) => listener.end({ type: "spawn-error", message: error.message }));
        child.on("close", (code, signal) => {
          closed = true;
          listener.end({ type: "exit", code, signal, stderr: [...stderr] });
        });
        return {
          send(message) {
            if (message.kind === "shutdown") child.stdin.end(encodeMessage(message));
            else child.stdin.write(encodeMessage(message));
          },
          kill() {
            child.kill("SIGTERM");
            setTimeout(() => {
              if (!closed) child.kill("SIGKILL");
            }, KILL_AFTER).unref();
          },
        };
      },
    },
    {
      size: Math.max(1, size),
      recycleAt: RSS_CAP,
      inWorker: capabilities.env.variables[POOL_WORKER_MARK] === "1",
      log: (line) => capabilities.log.err(line),
    },
  );
}
