// One worker thread of the worker pool (pool-node.ts): it runs one task at a time, for the life
// of the pool. It gets the tasks as messages and posts the answers; a typed array that has its own
// buffer (the samples of a cue) is transferred, not copied. Its output goes to the log of the
// pool. Each task gets `TaskCapabilities`: the files, the log, the narrator of this worker
// (a narrator for each voice, loaded on its first cue) and ffmpeg. It has no pool: `run` in this thread throws
// `task-in-task` (its `workerData` has `POOL_WORKER_MARK`). The compiled core modules of the engine
// come from the main thread (`workerData.engine`), so the engine is not compiled again. It runs at
// nice 10 (`LOW_PRIORITY`, #1221): on Linux nice is per thread.

import { spawn } from "node:child_process";
import os from "node:os";
import { parentPort, workerData } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { type EngineModules, fault, Lazy, type LaziesCapability } from "aula-engine";
import { assetCache } from "aula-voice/node";
import { importModule, type ParentMessage, serveTasks, transferables, type WorkerMessage } from "aula-project";

import type { FfmpegCapability, LogCapability, NarratorCapability, SpawnCapability } from "./capabilities.ts";
import { cachedNarrators, cachedText } from "./aula-voice.ts";
import { ffmpegFed } from "./media.ts";
import { nodeCapabilities } from "./node-capabilities.ts";
import { LOW_PRIORITY } from "./pool-node.ts";

if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);

/** The `workerData` that `nodePool` starts this worker with, written by the main thread of
 * this process in the same run: read as its type, with no check. Its `engine` is the
 * compiled core modules of the main thread. */
interface PoolWorkerData {
  readonly engine: EngineModules;
}
const data: PoolWorkerData = workerData;

// The lazies of this worker: it lives until the pool stops it, so its scope is never closed.
const lazies = Lazy.scope();
const entryBag = Capabilities.create<LaziesCapability | LogCapability>({
  lazies,
  log: {
    out: (line) => process.stderr.write(`${line}\n`),
    write: (text) => process.stderr.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
});
const node = Capabilities.extend(entryBag, nodeCapabilities(entryBag, data.engine));
const cache = assetCache(process.env, os.homedir());
// The tagger of each language of the engine loads from the asset cache on its first use only.
const base = Capabilities.extend(node, cachedText(node, fetch, cache));
const spawning = Capabilities.create<SpawnCapability>({ spawn });
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<FfmpegCapability | NarratorCapability>({
    narrator: cachedNarrators(base, fetch, cache),
    ffmpeg: (args, input) => ffmpegFed(spawning, args, input),
  }),
);

const port = parentPort ?? fault("pool-worker.ts runs only as a worker thread of the pool");

/** The buffers that a result posts by transfer: the `ArrayBuffer`s the shared walker finds. */
const post = (message: WorkerMessage): void =>
  port.postMessage(
    message,
    message.kind === "result" ? transferables(message.value).filter((item) => item instanceof ArrayBuffer) : [],
  );

/** The memory of this thread: its V8 heap and its external memory (with its WebAssembly memory). */
const memory = (): number => {
  const usage = process.memoryUsage();
  return usage.heapTotal + usage.external;
};

// Each task module loads once, a lazy of this worker.
const serve = serveTasks(capabilities, post, memory, lazies.keyed(importModule));

// One task at a time, in the order they came.
let chain = Promise.resolve(true);
port.on("message", (message: ParentMessage) => {
  chain = chain.then(async (open) => {
    if (!open) return false;
    const more = await serve(message);
    // The pool stops this idle worker: its answers are all posted.
    if (!more) process.exit(0);
    return more;
  });
});

post({ kind: "ready" });
