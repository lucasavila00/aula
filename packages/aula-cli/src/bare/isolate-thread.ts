// A worker of the pool (pool-node.ts) in the isolate of the commands: a bare V8 context has no thread.
// It runs the tasks as a worker thread does (`serveTasks`), one at a time, and it gives and takes the
// same messages. The messages are not copied.

import type { Worker } from "node:worker_threads";

import { type ParentMessage, serveTasks } from "aula-project";
import type * as cueTask from "aula-voice/cue-task";

type Listener = (value: unknown) => void;

/** What the tasks use: they are the cues, and the host draws. */
type Services = Parameters<typeof cueTask.speak>[0];

/** A worker that gives `services` to its tasks. `load` gives the module of a task by its URL. */
export function isolateThread(services: Services, load: (url: string) => Promise<Record<string, unknown>>): Worker {
  const listeners = new Map<string, Listener>();
  /** Calls the listener of `event` after the code that runs now, as a thread does. */
  const emit = (event: string, value: unknown): void =>
    void Promise.resolve().then(() => listeners.get(event)?.(value));
  // The memory of the isolate is not of one worker: the pool stops none for its memory.
  const serve = serveTasks(
    services,
    (message) => emit("message", message),
    () => 0,
    load,
    () => emit("exit", 0),
  );
  const output = { on: () => undefined };
  const worker = {
    stdout: output,
    stderr: output,
    on: (event: string, listener: Listener) => void listeners.set(event, listener),
    postMessage: (message: ParentMessage) => serve(message),
    // A task that runs goes on: nothing stops the code of an isolate from inside it.
    terminate: () => emit("exit", 1),
  };
  emit("message", { kind: "ready" });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the part of a `Worker` that the pool uses
  return worker as unknown as Worker;
}
