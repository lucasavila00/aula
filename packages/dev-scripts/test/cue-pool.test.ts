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
// It gets the weight file as the CLI does (assets.ts: the asset cache, downloaded on first use).
// It runs the model. `pnpm test` runs it with the narration tests.

import type { Clock, ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";

import { Capabilities } from "@beff/diy";
import {
  type RunStorageCapability,
  narrationScript,
  type ScriptCue,
  type TexCapability,
  type AssetsCapability,
} from "aula-engine";
import { expect, test } from "vitest";

import { narrateScript, type NarratedChapter, voiceNarrator } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { texts } from "../../aula-video/src/chapters.ts";
import { fixtureVideo } from "./fixture-video.ts";
import { pooledNarrators } from "../../aula-cli/src/aula-voice.ts";
import type { EnvCapability, RepositoryModulesCapability, ThreadCapability } from "../../aula-cli/src/capabilities.ts";
import { testStorage } from "../../aula-cli/test/fixtures/test-pool.ts";
import { ASSETS, sharedStorage, voiceBag } from "../assets.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { nodeModules } from "../../aula-cli/src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const FIXTURE = path.join(ROOT, "fixtures/bank-funding-and-solvency");

const files = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | LogCapability | TexCapability
>({
  ...tested,
  fs: { ...fs, existsSync, statSync, readFileSync },
  repositoryModules: nodeModules,
  log: { out: () => undefined, write: () => undefined, err: (line) => console.error(line) },
});

/** The bag of a pool and of the narrators on it. */
type PoolBag = Capabilities<
  | AssetsCapability
  | ClockCapability
  | EnvCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** A clock that stands still and never fires. */
const idleClock: Clock = {
  now: () => 0,
  wall: () => 0,
  timeout: () => new AbortController().signal,
  pause: () => Promise.resolve(),
  after: () => ({ [Symbol.dispose]: () => undefined }),
};

/** The bag of a pool of `size` worker threads (`getPoolMemoized`); whether each thread that it
 * started ended; and the most threads that had a task at the same time (a task is sent, and its
 * result or error not yet back). */
function poolOf(size: number): { capabilities: PoolBag; ended: () => boolean[]; mostBusy: () => number } {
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
    Capabilities.create<ClockCapability | EnvCapability | HttpCapability | RunStorageCapability | ThreadCapability>({
      runStorage: testStorage(),
      http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
      env: { variables: {}, temp: "", cores: size, freeMemory: () => Number.POSITIVE_INFINITY },
      clock: idleClock,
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
    capabilities,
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

/** The narrator of the CLI on the pool of `capabilities`, with the folder of the kept cue times of
 * the CLI: the narration speaks, and a spoken cue is not kept. */
const voiceOn = (capabilities: PoolBag) =>
  pooledNarrators(capabilities, ASSETS, path.join(ASSETS, "cues")).of("aula/george", "en");

/** The script of the example: the cues of each chapter. */
async function script(): Promise<ScriptCue[][]> {
  const loaded = await fixtureVideo(files, ROOT, path.dirname(FIXTURE), path.basename(FIXTURE));
  return narrationScript(tested, loaded.video, texts(loaded.video, loaded.host));
}

/** The narration of `chapters` on a pool of `size` workers, and the most threads that had a cue
 * at the same time. */
async function narrated(
  chapters: ScriptCue[][],
  size: number,
): Promise<{ chapters: NarratedChapter[]; mostBusy: number }> {
  const { capabilities, mostBusy } = poolOf(size);
  // The pool closes with the values of this narration.
  await using _runStorage = capabilities.runStorage;
  const voice = voiceOn(capabilities);
  const result = await narrateScript(
    tested,
    (words, text) => voice.speak(words, text),
    chapters,
    () => undefined,
  );
  return { chapters: result, mostBusy: mostBusy() };
}

/** The bytes of the samples of each speech of each chapter. */
const bytesOf = (chapters: readonly NarratedChapter[]): Buffer[] =>
  chapters.flatMap((c) =>
    c.speeches.map(({ samples }) => Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)),
  );

test(
  "the cues of a video give the same bytes with 1 and 4 workers, and 4 workers run cues at the same time",
  { timeout: 900_000 },
  async () => {
    await using _run = await videoRun(await nodeEngine());
    // Four headings (the title and three chapter headings) give work to all four workers with
    // short speeches: equality and dispatch are per cue, so more cues only speak again.
    const chapters = [
      (await script())
        .flat()
        .filter((cue) => cue.kind === "title" || cue.kind === "heading")
        .slice(0, 4),
    ];
    expect(chapters.flat().length).toBe(4);
    // The model files are in the models folder before the pools start (the main process makes the
    // weight file once).
    const here = voiceNarrator(voiceBag(sharedStorage), "aula/george", "en");
    const one = await narrated(chapters, 1);
    const four = await narrated(chapters, 4);
    // One cue in this process compares the engine of the browser too.
    const inProcess = await narrateScript(
      tested,
      (words, text) => here.speak(words, text),
      chapters.map((chapter) => chapter.slice(0, 1)),
      () => undefined,
    );
    expect(bytesOf(four.chapters)).toEqual(bytesOf(one.chapters));
    expect(bytesOf(one.chapters).slice(0, 1)).toEqual(bytesOf(inProcess));
    expect(four.chapters.map((c) => c.narration)).toEqual(one.chapters.map((c) => c.narration));
    expect(one.mostBusy).toBe(1);
    expect(four.mostBusy).toBe(4);
  },
);

test("a cue that fails stops the narration with its error, and no worker is left", { timeout: 300_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  const chapters = await script();
  const cues = chapters.flat();
  // A cue with no phonemes: the narrator cannot say it.
  const bad: ScriptCue = { ...cues[0]!, text: "…", words: ["…"] };
  const broken = [cues.slice(0, 4), [bad], cues.slice(4, 6)];
  const { capabilities, ended } = poolOf(4);
  {
    await using _runStorage = capabilities.runStorage;
    const voice = voiceOn(capabilities);
    await expect(
      narrateScript(
        tested,
        (words, text) => voice.speak(words, text),
        broken,
        () => undefined,
      ),
    ).rejects.toThrow("Nothing to say");
  }
  expect(ended().length).toBeGreaterThan(0);
  expect(ended().every(Boolean)).toBe(true);
});
