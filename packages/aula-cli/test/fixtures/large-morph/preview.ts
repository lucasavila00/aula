// `aula preview` of the fixture project under plain Node, with a narrator that says each word in
// 0.3 s and the renderer on a worker pool of one worker: prints `{ ok, written, maxRss }` as JSON (`maxRss` in
// bytes, the peak memory of this process). large-morph.test.ts runs it in a process of its own,
// so the peak is the peak of the preview.
//
// On Linux the peak is `VmHWM` of /proc/self/status: the peak of this program. `maxRSS` of
// `process.resourceUsage()` keeps the peak across `execve`, and Node starts this process with a
// fork of the test's worker, whose copy holds all the memory of that worker: with Vitest's
// `isolate: false`, also the memory of each test file that ran in it before.
import type { ClockCapability, LogCapability } from "aula-engine/capability";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getG2pMemoized,
  memoryStorage,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { FsCapability } from "aula-voice/node";
import { nodeEngine } from "@beff/aula/node";

import type { DrawCapability, EnvCapability, ThreadCapability } from "../../../src/capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import { stillClock } from "../clock.ts";
import { collectingLog, oneNarrator } from "../capabilities.ts";
import { preview } from "../../../src/commands.ts";
import { renderPictures } from "../../../src/render.ts";
import project from "./index.ts";
import { resolveChapters, resolveVideo, videoRun } from "@beff/aula";
import { EN } from "../../test-inputs.ts";

const out: string[] = [];
const ROOT = fileURLToPath(new URL("../../../../..", import.meta.url));
const [work = ""] = process.argv.slice(2);
/** The timing of `words`: 0.3 s for each word, at 24 kHz. */
const timing = (words: readonly string[]) => ({
  samples: words.length * 7200,
  sampleRate: 24_000,
  words: Uint32Array.from({ length: words.length }, (_, i) => i * 7200),
});
// The values of this run: the worker pool of one worker (`cores: 1`) closes with them.
await using runStorage = memoryStorage();
const capabilities = Capabilities.create<
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FsCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
  | TexCapability
  | ThreadCapability
>({
  ...(await nodeEngine()),
  runStorage,
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: collectingLog(out, out),
  clock: stillClock,
  env: { variables: process.env, temp: work, cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
  thread: (entry, options) => new Worker(entry, options),
  draw: {
    pictures: (job): Promise<string> => renderPictures(capabilities, job),
    firstFrame: () => Promise.reject(new Error("the preview of a chapter draws no thumbnail")),
    clip: () => Promise.reject(new Error("a preview encodes no video")),
    renderer: () => Promise.reject(new Error("a preview has no hash")),
  },
  narrator: oneNarrator({
    speak: () => Promise.reject(new Error("preview does not speak")),
    time: () => Promise.reject(new Error("preview does not time the sound")),
    tryTime: () => Promise.reject(new Error("preview does not time the sound")),
    predict: (words) => Promise.resolve({ tag: "timing" as const, val: timing(words) }),
  }),
});
// The engine of this bag is its own (its `runStorage` is not the one of `nodeEngine()`): it reads
// words with its G2P data, and the video resolves in the run of this bag.
await using _run = await videoRun(capabilities);
await getG2pMemoized(capabilities);
const video = await resolveChapters(resolveVideo(project, EN));
const ok = await preview(capabilities, ROOT, ROOT, video, `${work}/out`, ["1"], false);
/** The peak memory of this program, in bytes. */
function peak(): number {
  if (process.platform !== "linux") return process.resourceUsage().maxRSS * 1024;
  const kb = /^VmHWM:\s+(\d+) kB$/m.exec(readFileSync("/proc/self/status", "utf8"))?.[1];
  if (kb == null) throw new Error("/proc/self/status has no VmHWM line");
  return Number(kb) * 1024;
}
console.log(JSON.stringify({ ok, out, maxRss: peak() }));
