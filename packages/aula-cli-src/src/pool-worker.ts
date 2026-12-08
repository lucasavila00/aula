#!/usr/bin/env node
// One worker process of the worker pool (pool-node.ts): it runs one task at a time, for the life
// of the pool. It reads the tasks on stdin and writes the answers on stdout (pool-protocol.ts).
// Stdout is for the protocol only: other output of the process goes to stderr, which the pool
// writes to its log. Each task gets `TaskCapabilities`: the files, the log (stderr), the narrator
// of this worker (aula-voice, loaded on its first cue) and ffmpeg. It has no pool: `run` in this
// process throws `task-in-task` (the pool gives this process `POOL_WORKER_MARK`).

import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Writable } from "node:stream";

import { Capabilities } from "@beff/diy";
import { serveTasks } from "@beff/aula-project/pool";

import type { FfmpegCapability, FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { createAulaVoice } from "./aula-voice.ts";
import { encodeMessage, MessageReader } from "./pool-protocol.ts";

/** Writes protocol bytes to stdout. */
const protocol = process.stdout.write.bind(process.stdout);
// A chapter module or a library that prints must not break the protocol: its text goes to stderr.
process.stdout.write = process.stderr.write.bind(process.stderr);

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
const models = path.join(os.homedir(), ".cache/aula/models");
const capabilities = Capabilities.extend(
  base,
  Capabilities.create<FfmpegCapability | NarratorCapability>({
    narrator: createAulaVoice(base, fetch, models),
    ffmpeg,
  }),
);

const serve = serveTasks(
  capabilities,
  (message) => protocol(encodeMessage(message)),
  () => process.memoryUsage().rss,
);

protocol(encodeMessage({ kind: "ready" }));

// One task at a time, in the order they came.
const reader = new MessageReader();
let chain = Promise.resolve(true);
process.stdin.on("data", (chunk: Buffer) => {
  for (const message of reader.push(chunk)) {
    const kind: unknown = typeof message === "object" && message !== null ? Reflect.get(message, "kind") : undefined;
    if (kind !== "task" && kind !== "shutdown") {
      process.stderr.write(`pool worker: bad message ${JSON.stringify(message)}\n`);
      continue;
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool wrote this message in the same run: it is read as its type
    const request = message as Parameters<typeof serve>[0];
    chain = chain.then(async (open) => {
      if (!open) return false;
      const more = await serve(request);
      // An idle worker that the pool stops: its answers are all read.
      if (!more) process.exit(0);
      return more;
    });
  }
});
// The pool ended: the worker ends after its task.
process.stdin.on("end", () => {
  void chain.then(() => process.exit(0));
});
