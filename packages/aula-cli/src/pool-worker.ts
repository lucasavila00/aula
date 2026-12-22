// One worker thread of the worker pool (pool-node.ts): it runs one task at a time, for the life
// of the pool. It gets the tasks as messages and posts the answers; a typed array that has its own
// buffer (the samples of a cue) is transferred, not copied. Its output goes to the log of the
// pool. Each task gets `TaskCapabilities`: the files, the log, the narrator of this worker
// (a narrator for each voice, loaded on its first cue) and child processes (ffmpeg). It has no pool: `run` in this thread throws
// `task-in-task` (its `workerData` has `POOL_WORKER_MARK`). The compiled core modules of the engine
// come from the main thread (`workerData.engine`), so the engine is not compiled again. It runs at
// nice 10 (`LOW_PRIORITY`, #1221): on Linux nice is per thread.

import { spawn } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import * as fs from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import { parentPort, workerData } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { videoRun } from "@beff/aula";
import {
  type AssetsCapability,
  type EngineModules,
  fault,
  Lazy,
  memoryStorage,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { packagedFiles, requireTex } from "aula-engine/node";
import { type PhononCapability, voiceNarrator, type NarratorCapability } from "aula-voice";
import { assetCache, checkVoiceFiles, type FsCapability, hostedBytes, requirePhonon } from "aula-voice/node";
import { importModule, serveTasks, transferables, type WorkerMessage } from "aula-project";
import type { SpawnCapability } from "aula-project/node";

import { LOW_PRIORITY } from "./pool-node.ts";

if (os.getPriority(0) < LOW_PRIORITY) os.setPriority(0, LOW_PRIORITY);
// Each address of a host of a download has 5 s, as in the main thread (cli.ts): a task keeps this
// event loop busy for longer than Node's 250 ms.
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);

/** The `workerData` that `nodePool` starts this worker with, written by the main thread of
 * this process in the same run: read as its type, with no check. Its `engine` is the
 * compiled core modules of the main thread (`getEngineModulesMemoized`), by the `href` of each file,
 * and its `cloud` the aula-cloud install that the hosted files come from (null: aula's host). */
interface PoolWorkerData {
  readonly engine: EngineModules;
  readonly cloud: string | null | undefined;
}
const data: PoolWorkerData = workerData;

// The values of this worker, and its task modules: it lives until the pool stops it, so they are
// never closed.
const runStorage = memoryStorage();
const lazies = Lazy.scope();
const nodeFs = {
  ...fs,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
};
// The tagger of each language loads from the asset cache on its first use only.
const cache = assetCache(process.env, os.homedir());

/** The files of aula's packages. */
const packaged = packagedFiles((url) => nodeFs.readFile(url));

/** The capabilities of this worker: the effects of its tasks. */
type WorkerCapability =
  | AssetsCapability
  | ClockCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | PhononCapability
  | RunStorageCapability
  | SpawnCapability
  | TexCapability;

const capabilities: Capabilities<WorkerCapability> = Capabilities.create<WorkerCapability>({
  runStorage,
  spawn,
  log: {
    out: (line) => process.stderr.write(`${line}\n`),
    write: (text) => process.stderr.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
  fs: nodeFs,
  assets: {
    packaged: packaged.packaged,
    hosted: (file) => hostedBytes(capabilities, cache, data.cloud, file),
    // The core modules of the engine come from the main thread; the renderer is compiled here.
    wasm: async (url) => data.engine[url.href] ?? (await packaged.wasm(url)),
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
  // The narrator of each voice in this worker, loaded on its first cue.
  narrator: {
    of: (voice, language) => voiceNarrator(capabilities, voice, language),
    files: (voice, language) => checkVoiceFiles(capabilities, cache, data.cloud, voice, language),
  },
});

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

// The run of this worker lives as long as the worker: it opens once, here, not for each task.
await using _aulaRun = await videoRun(capabilities);

// Each task module loads once, a lazy of this worker.
const serve = serveTasks(capabilities, post, memory, lazies.keyed(importModule), () => process.exit(0));

// The pool stops this idle worker: serveTasks calls process.exit(0) after the tasks before it.
port.on("message", serve);

post({ kind: "ready" });
// The worker lives until the pool stops it: keep the run open for the life of the thread.
await new Promise<never>(() => undefined);
