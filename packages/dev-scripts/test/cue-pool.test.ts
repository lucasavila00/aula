// The cues of a video on the worker pool (#935): the narrator of the CLI gives each cue to the
// next free worker (cue-task.ts), and each worker runs its own instance of aula-voice on aula's
// engine. The tests narrate the script of fixtures/bank-funding-and-solvency:
// - with 1 worker and with 4 workers, and in this process (the engine of the browser too): the
//   same bytes. The first cues of the example (title, heading and the first paragraphs) go
//   through the three modes: the equality and the dispatch to free workers are per cue, so the
//   remaining cues add no new path through the pool, only three more narrations of every cue;
// - with 4 workers, 4 threads have a cue at the same time (with 1 worker, 1 thread). The test
//   does not compare the wall clock of the two runs: in `pnpm test vitest` other test files share
//   the cores, and the workers run at nice 10 (#1221), so their time depends on the other files;
// - a cue that fails stops the narration with its error, and no worker is left after close.
// It reads the weight file from the models folder and never downloads (fetch-assets.ts puts the
// release files there). It runs the model. `pnpm test` runs it with the narration tests.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import { narrationScript, type ScriptCue } from "@beff/aula-core/text";
import { expect, test } from "vitest";

import { narrateScript, type NarratedChapter } from "../../aula-narration/src/index.ts";
import { aulaVoice, type FsCapability, timeEachCue } from "../../aula-narration/src/node.ts";
import { texts } from "../../aula-video/src/chapters.ts";
import { host, loadVideo } from "../../aula-video/src/node.ts";
import type { Pool, PoolCapability } from "../../aula-video/src/pool.ts";
import { pooledNarrators } from "../../aula-cli-src/src/aula-voice.ts";
import type {
  CueTimesCapability,
  FreeMemoryCapability,
  LogCapability,
  ThreadCapability,
  TimerCapability,
} from "../../aula-cli-src/src/capabilities.ts";
import { nodePool, POOL_WORKER } from "../../aula-cli-src/src/pool-node.ts";
import { ASSETS, noDownload } from "../assets.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = path.join(ROOT, "fixtures/bank-funding-and-solvency");

const files = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: { out: () => undefined, write: () => undefined, err: (line) => console.error(line) },
});

/** A pool of `size` worker threads; whether each thread that it started ended; and the most
 * threads that had a task at the same time (a task is sent, and its result or error not yet back). */
function poolOf(size: number): { pool: Pool; ended: () => boolean[]; mostBusy: () => number } {
  const threads: { done: boolean }[] = [];
  let busy = 0;
  let mostBusy = 0;
  /** A worker thread that counts its tasks: the pool sends a thread one task at a time. */
  class CountedWorker extends Worker {
    override postMessage(...args: Parameters<Worker["postMessage"]>): void {
      if (isTask(args[0])) mostBusy = Math.max(mostBusy, ++busy);
      super.postMessage(...args);
    }
  }
  const capabilities = Capabilities.extend(
    files,
    Capabilities.create<FreeMemoryCapability | ThreadCapability | TimerCapability>({
      freeMemory: () => Number.POSITIVE_INFINITY,
      timer: () => ({ [Symbol.dispose]: () => undefined }),
      thread: (entry, options) => {
        const worker = new CountedWorker(entry, options);
        const thread = { done: false };
        threads.push(thread);
        worker.on("message", (message: unknown) => {
          if (isAnswer(message)) busy--;
        });
        worker.once("exit", () => (thread.done = true));
        return worker;
      },
    }),
  );
  return {
    pool: nodePool(capabilities, size, POOL_WORKER, undefined),
    ended: () => threads.map((t) => t.done),
    mostBusy: () => mostBusy,
  };
}

/** The `kind` of a message of the pool, or undefined. */
const kindOf = (message: unknown): unknown =>
  typeof message === "object" && message != null ? Reflect.get(message, "kind") : undefined;
/** True when `message` is a task from the pool to a worker. */
const isTask = (message: unknown): boolean => kindOf(message) === "task";
/** True when `message` is the result or the error of a task, from a worker. */
const isAnswer = (message: unknown): boolean => kindOf(message) === "result" || kindOf(message) === "fail";

/** The narrator of the CLI on `pool`. */
const voiceOn = (pool: Pool) =>
  pooledNarrators(
    Capabilities.extend(
      files,
      Capabilities.create<CueTimesCapability | PoolCapability>({ pool, cueTimes: timeEachCue }),
    ),
    noDownload,
    ASSETS,
  ).of("aula/aula", "en");

/** The script of the example: the cues of each chapter. */
async function script(): Promise<ScriptCue[][]> {
  const project = await loadVideo(files, (url) => import(url), ROOT, FIXTURE, [], [], undefined);
  return narrationScript(project, texts(project, host(files, ROOT, [])));
}

/** The narration of `chapters` on a pool of `size` workers, and the most threads that had a cue
 * at the same time. */
async function narrated(
  chapters: ScriptCue[][],
  size: number,
): Promise<{ chapters: NarratedChapter[]; mostBusy: number }> {
  const { pool: workers, mostBusy } = poolOf(size);
  await using pool = workers;
  const voice = voiceOn(pool);
  const result = await narrateScript(
    (words, text) => voice.speak(words, text),
    chapters,
    () => undefined,
  );
  return { chapters: result, mostBusy: mostBusy() };
}

/** The bytes of the samples of each chapter. */
const bytesOf = (chapters: readonly NarratedChapter[]): Buffer[] =>
  chapters.map((c) => Buffer.from(c.samples.buffer, c.samples.byteOffset, c.samples.byteLength));

test(
  "the cues of a video give the same bytes with 1 and 4 workers, and 4 workers run cues at the same time",
  { timeout: 900_000 },
  async () => {
    const chapters = [(await script()).flat().slice(0, 8)];
    expect(chapters.flat().length).toBe(8);
    // The model files are in the models folder before the pools start (the main process makes the
    // weight file once).
    const here = aulaVoice(
      files,
      {
        fetch: noDownload,
        sleep: () => Promise.resolve(),
        cache: ASSETS,
        downloading: () => undefined,
        downloadTried: () => undefined,
      },
      "en",
    );
    const one = await narrated(chapters, 1);
    const four = await narrated(chapters, 4);
    const inProcess = await narrateScript(
      (words, text) => here.speak(words, text),
      chapters,
      () => undefined,
    );
    expect(bytesOf(four.chapters)).toEqual(bytesOf(one.chapters));
    expect(bytesOf(one.chapters)).toEqual(bytesOf(inProcess));
    expect(four.chapters.map((c) => c.narration)).toEqual(one.chapters.map((c) => c.narration));
    expect(one.mostBusy).toBe(1);
    expect(four.mostBusy).toBe(4);
  },
);

test("a cue that fails stops the narration with its error, and no worker is left", { timeout: 300_000 }, async () => {
  const chapters = await script();
  const cues = chapters.flat();
  // A cue with no phonemes: the narrator cannot say it.
  const bad: ScriptCue = { ...cues[0]!, text: "…", words: ["…"] };
  const broken = [cues.slice(0, 4), [bad], cues.slice(4, 6)];
  const { pool: workers, ended } = poolOf(4);
  {
    await using pool = workers;
    const voice = voiceOn(pool);
    await expect(
      narrateScript(
        (words, text) => voice.speak(words, text),
        broken,
        () => undefined,
      ),
    ).rejects.toThrow("Nothing to say");
  }
  expect(ended().length).toBeGreaterThan(0);
  expect(ended().every(Boolean)).toBe(true);
});
