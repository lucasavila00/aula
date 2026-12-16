// One worker thread of the worker pool (pool-node.ts): it runs one task at a time, for the life
// of the pool. It gets the tasks as messages and posts the answers; a typed array that has its own
// buffer (the samples of a cue) is transferred, not copied. Its output goes to the log of the
// pool. Each task gets `TaskCapabilities`: the files, the log, the narrator of this worker
// (a narrator for each voice, loaded on its first cue) and ffmpeg. It has no pool: `run` in this thread throws
// `task-in-task` (its `workerData` has `POOL_WORKER_MARK`). The compiled core modules of the engine
// come from the main thread (`workerData.engine`), so the engine is not compiled again. It runs at
// nice 10 (`LOW_PRIORITY`, #1221): on Linux nice is per thread.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import { parentPort, workerData } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { fault, useEngineModules } from "aula-engine";
import { assetCache } from "aula-voice/node";
import { importModule, type ParentMessage, serveTasks, transferables, type WorkerMessage } from "aula-project";

import type { FfmpegCapability, LogCapability, NarratorCapability, SpawnCapability } from "./capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { createNarrators, useCachedTaggers } from "./aula-voice.ts";
import { ffmpegFed } from "./media.ts";
import { LOW_PRIORITY } from "./pool-node.ts";

if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);

const base = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: {
    out: (line) => process.stderr.write(`${line}\n`),
    write: (text) => process.stderr.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
});
const spawning = Capabilities.create<SpawnCapability>({ spawn });
const cache = assetCache(process.env, os.homedir());
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<FfmpegCapability | NarratorCapability>({
    narrator: createNarrators(base, fetch, cache),
    ffmpeg: (args, input) => ffmpegFed(spawning, args, input),
  }),
);

// The tagger of each language of the engine loads from the asset cache on its first use only.
useCachedTaggers(base, fetch, cache);

const port = parentPort ?? fault("pool-worker.ts runs only as a worker thread of the pool");
/** The `workerData` that `nodePool` starts this worker with, written by the main thread of
 * this process in the same run: read as its type, with no check. Its `engine` is the
 * compiled core modules, or absent when the main thread had not loaded them. */
interface PoolWorkerData {
  readonly engine?: Readonly<Record<string, unknown>> | null | undefined;
}
const data: PoolWorkerData | undefined | null = workerData;
if (data?.engine != null) useEngineModules(data.engine);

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

const serve = serveTasks(capabilities, post, memory, importModule);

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
