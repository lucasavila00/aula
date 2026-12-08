// One worker thread of the worker pool (pool-node.ts): it runs one task at a time, for the life
// of the pool. It gets the tasks as messages and posts the answers; a typed array that has its own
// buffer (the samples of a cue) is transferred, not copied. Its output goes to the log of the
// pool. Each task gets `TaskCapabilities`: the files, the log, the narrator of this worker
// (a narrator for each voice, loaded on its first cue) and ffmpeg. It has no pool: `run` in this thread throws
// `task-in-task` (its `workerData` has `POOL_WORKER_MARK`). The compiled core modules of the engine
// come from the main thread (`workerData.engine`), so the engine is not compiled again.

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import type { Writable } from "node:stream";
import { parentPort, workerData } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { fault } from "@beff/aula-core/errors";
import { assetCache } from "@beff/aula-narration/node";
import { useEngineModules } from "@beff/aula-core/run";
import { type ParentMessage, serveTasks, type WorkerMessage } from "@beff/aula-project/pool";

import type { FfmpegCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { createNarrators } from "./aula-voice.ts";

/** Runs ffmpeg quietly with `args`, writing `input` to its stdin; the error has ffmpeg's message. */
async function ffmpeg(args: readonly string[], input: (stdin: Writable) => Promise<void>): Promise<void> {
  const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args], {
    stdio: ["pipe", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (d: string) => (stderr += d));
  const exited = new Promise<void>((resolve, reject) => {
    child.on("error", (e) => {
      const missing = "code" in e && e.code === "ENOENT";
      reject(new Error(missing ? "ffmpeg is not on the PATH: install ffmpeg" : `cannot run ffmpeg: ${e.message}`));
    });
    child.on("close", (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg failed: ${stderr.trim() || (signal ?? `exit status: ${String(code)}`)}`));
    });
  });
  // A write after ffmpeg stopped fails; the exit then has the reason.
  child.stdin.on("error", () => undefined);
  // ffmpeg can stop while the frames are still being drawn: the writes stop, and its exit has the
  // reason.
  await input(child.stdin);
  child.stdin.end();
  await exited;
}

const base = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: {
    out: (line) => process.stderr.write(`${line}\n`),
    write: (text) => process.stderr.write(text),
    err: (line) => process.stderr.write(`${line}\n`),
  },
});
const cache = assetCache(process.env, os.homedir());
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<FfmpegCapability | NarratorCapability>({
    narrator: createNarrators(base, fetch, cache),
    ffmpeg,
  }),
);

const port = parentPort ?? fault("pool-worker.ts runs only as a worker thread of the pool");
const engine: unknown =
  typeof workerData === "object" && workerData !== null ? Reflect.get(workerData, "engine") : undefined;
if (typeof engine === "object" && engine !== null) useEngineModules(Object.fromEntries(Object.entries(engine)));

/** The buffers of the typed arrays in `value` that own their whole buffer: they are transferred. */
function transferables(value: unknown, found: ArrayBuffer[] = []): ArrayBuffer[] {
  if (ArrayBuffer.isView(value)) {
    const { buffer } = value;
    if (buffer instanceof ArrayBuffer && value.byteOffset === 0 && value.byteLength === buffer.byteLength) {
      if (!found.includes(buffer)) found.push(buffer);
    }
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) transferables(item, found);
  }
  return found;
}

const post = (message: WorkerMessage): void =>
  port.postMessage(message, message.kind === "result" ? transferables(message.value) : []);

/** The memory of this thread: its V8 heap and its external memory (with its WebAssembly memory). */
const memory = (): number => {
  const usage = process.memoryUsage();
  return usage.heapTotal + usage.external;
};

const serve = serveTasks(capabilities, post, memory);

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
