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
import {
  type AssetsCapability,
  type EngineModules,
  fault,
  Lazy,
  type RunStorageCapability,
  type TexCapability,
  memoryStorage,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { requireTex } from "aula-engine/node";
import { voiceNarrator, type PhononCapability } from "aula-voice";
import { assetCache, type FsCapability, checkVoiceFiles, hostedBytes, requirePhonon } from "aula-voice/node";
import { importModule, type ParentMessage, serveTasks, transferables, type WorkerMessage } from "aula-project";

import type { FfmpegCapability, NarratorCapability, SpawnCapability } from "./capabilities.ts";
import { ffmpegFed } from "./media.ts";
import { LOW_PRIORITY } from "./pool-node.ts";

if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);

/** The `workerData` that `nodePool` starts this worker with, written by the main thread of
 * this process in the same run: read as its type, with no check. Its `engine` is the
 * compiled core modules of the main thread (`engineModules`), by the `href` of each file. */
interface PoolWorkerData {
  readonly engine: EngineModules;
}
const data: PoolWorkerData = workerData;

// The values of this worker, and its task modules: it lives until the pool stops it, so they are
// never closed.
const runStorage = memoryStorage();
const lazies = Lazy.scope();
const nodeFs = { ...fs, existsSync, statSync, readFileSync };
const log = {
  out: (line: string) => process.stderr.write(`${line}\n`),
  write: (text: string) => process.stderr.write(text),
  err: (line: string) => process.stderr.write(`${line}\n`),
};
// The tagger of each language loads from the asset cache on its first use only.
const cache = assetCache(process.env, os.homedir());
const base: Capabilities<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | HttpCapability
  | RunStorageCapability
  | LogCapability
  | PhononCapability
  | SpawnCapability
  | TexCapability
> = Capabilities.create<
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | HttpCapability
  | RunStorageCapability
  | LogCapability
  | PhononCapability
  | SpawnCapability
  | TexCapability
>({
  runStorage,
  spawn,
  log,
  fs: nodeFs,
  assets: {
    packaged: (url) => nodeFs.readFile(new URL(url.href)),
    hosted: (file) => hostedBytes(base, cache, file),
    // The core modules that the main thread compiled.
    wasm: async (url) =>
      data.engine[url.href] ?? fault(`the main thread shares no compiled module ${url.href}`, "report it"),
  },
  tex: { sync: requireTex },
  http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
  phonon: requirePhonon,
  clock: {
    now: () => performance.now(),
    wall: () => Date.now(),
    timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)),
    pause: () => new Promise((done) => setImmediate(done)),
    after: (seconds, then) => {
      const timeout = setTimeout(then, seconds * 1000);
      return { [Symbol.dispose]: () => clearTimeout(timeout) };
    },
  },
});
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<FfmpegCapability | NarratorCapability>({
    // The narrator of each voice in this worker, loaded on its first cue.
    narrator: {
      of: (voice, language) => voiceNarrator(base, voice, language),
      files: (voice, language) => checkVoiceFiles(base, cache, voice, language),
    },
    ffmpeg: (args, input) => ffmpegFed(base, args, input),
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
