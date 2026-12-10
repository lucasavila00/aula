// The cues of a video on the worker pool (#935): the narrator of the CLI gives each cue to the
// next free worker (cue-task.ts), and each worker runs its own instance of aula-voice on aula's
// engine. The tests narrate the script of examples/bank-funding-and-solvency:
// - with 1 worker and with 4 workers, and in this process (the engine of the browser too): the
//   same bytes;
// - 4 workers take less time than 1 (a loose bound: CI has 4 CPUs);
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

import { narrateScript, type NarratedChapter } from "../aula-narration/src/index.ts";
import { aulaVoice, type FsCapability, timeEachCue } from "../aula-narration/src/node.ts";
import { texts } from "../aula-video/src/chapters.ts";
import { host, loadVideo } from "../aula-video/src/node.ts";
import type { Pool, PoolCapability } from "../aula-video/src/pool.ts";
import { pooledNarrators } from "../aula-cli-src/src/aula-voice.ts";
import type {
  CueTimesCapability,
  FreeMemoryCapability,
  LogCapability,
  ThreadCapability,
  TimerCapability,
} from "../aula-cli-src/src/capabilities.ts";
import { nodePool } from "../aula-cli-src/src/pool-node.ts";
import { ASSETS, noDownload } from "./assets.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const EXAMPLE = path.join(ROOT, "examples/bank-funding-and-solvency");

const files = Capabilities.create<FsCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: { out: () => undefined, write: () => undefined, err: (line) => console.error(line) },
});

/** A pool of `size` worker threads, and whether each thread that it started ended. */
function poolOf(size: number): { pool: Pool; ended: () => boolean[] } {
  const threads: { done: boolean }[] = [];
  const capabilities = Capabilities.extend(
    files,
    Capabilities.create<FreeMemoryCapability | ThreadCapability | TimerCapability>({
      freeMemory: () => Number.POSITIVE_INFINITY,
      timer: () => ({ [Symbol.dispose]: () => undefined }),
      thread: (entry, options) => {
        const worker = new Worker(entry, options);
        const thread = { done: false };
        threads.push(thread);
        worker.once("exit", () => (thread.done = true));
        return worker;
      },
    }),
  );
  return { pool: nodePool(capabilities, size), ended: () => threads.map((t) => t.done) };
}

/** The narrator of the CLI on `pool`. */
const voiceOn = (pool: Pool) =>
  pooledNarrators(
    Capabilities.extend(
      files,
      Capabilities.create<CueTimesCapability | PoolCapability>({ pool, cueTimes: timeEachCue }),
    ),
    noDownload,
    ASSETS,
  ).of("aula/aula");

/** The script of the example: the cues of each chapter. */
async function script(): Promise<ScriptCue[][]> {
  const project = await loadVideo(files, (url) => import(url), ROOT, EXAMPLE);
  return narrationScript(project, texts(project, host(files, ROOT)));
}

/** The narration of `chapters` on a pool of `size` workers, and its seconds (with the start of
 * the workers). */
async function narrated(
  chapters: ScriptCue[][],
  size: number,
): Promise<{ chapters: NarratedChapter[]; seconds: number }> {
  await using pool = poolOf(size).pool;
  const voice = voiceOn(pool);
  const start = performance.now();
  const result = await narrateScript(
    (words, text) => voice.speak(words, text),
    chapters,
    () => undefined,
  );
  return { chapters: result, seconds: (performance.now() - start) / 1000 };
}

/** The bytes of the samples of each chapter. */
const bytesOf = (chapters: readonly NarratedChapter[]): Buffer[] =>
  chapters.map((c) => Buffer.from(c.samples.buffer, c.samples.byteOffset, c.samples.byteLength));

test(
  "the cues of a video give the same bytes with 1 and 4 workers, and 4 take less time",
  { timeout: 900_000 },
  async () => {
    const chapters = await script();
    const count = chapters.flat().length;
    expect(count).toBeGreaterThan(20);
    // The model files are in the models folder before the timing (the main process makes the
    // weight file once).
    const here = aulaVoice(files, { fetch: noDownload, cache: ASSETS, downloading: () => undefined });
    const one = await narrated(chapters, 1);
    const four = await narrated(chapters, 4);
    const inProcess = await narrateScript(
      (words, text) => here.speak(words, text),
      chapters,
      () => undefined,
    );
    console.log(
      `cue pool: ${String(count)} cues: 1 worker ${one.seconds.toFixed(1)} s, 4 workers ${four.seconds.toFixed(1)} s`,
    );
    expect(bytesOf(four.chapters)).toEqual(bytesOf(one.chapters));
    expect(bytesOf(one.chapters)).toEqual(bytesOf(inProcess));
    expect(four.chapters.map((c) => c.narration)).toEqual(one.chapters.map((c) => c.narration));
    expect(four.seconds).toBeLessThan(one.seconds * 0.8);
  },
);

test("a cue that fails stops the narration with its error, and no worker is left", { timeout: 300_000 }, async () => {
  const chapters = await script();
  const cues = chapters.flat();
  // A cue with no phonemes: the narrator cannot say it.
  const bad: ScriptCue = { ...cues[0]!, text: "…", words: ["…"] };
  const broken = [cues.slice(0, 8), [bad], cues.slice(8, 20)];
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
