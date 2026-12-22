// The series check on the worker pool (#1068): the main process checks every video at the same
// time, and each cue is one task of the pool.
// - The cues of every video run on one worker, after one voice start: the worker of the predicted
//   clock of the language. No other worker starts.
// - On a real pool of 1 and of 4 workers, the stdout lines are the same, and the same as the
//   one-video checks (the order is the completion order, not the series order).
// - A cue that fails fails only its video: the other video prints its normal result.
// It gets aula-voice's files as the CLI does: from the asset cache, downloaded there on first use.
// The real pool runs the model. `pnpm test` runs it with the narration tests.

import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { TaskRequest } from "aula-project";
import { assetCache, CUE_TASK } from "aula-voice/node";
import { expect, test } from "vitest";

import { pooledNarrators } from "../src/aula-voice.ts";
import type { EnvCapability, RepositoryModulesCapability, ThreadCapability } from "../src/capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import type { RunStorageCapability, TexCapability, AssetsCapability } from "aula-engine";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { checkRepository } from "../src/commands.ts";
import { fakeThreads, type Reply, threads } from "./fixtures/test-pool.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { nodeModules } from "../src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERIES = path.join(ROOT, "fixtures/series");
const VIDEOS = ["start-here", "next-steps", "wip"];
const ASSETS = assetCache(process.env, os.homedir());

const files = Capabilities.create<
  AssetsCapability | FsCapability | RepositoryModulesCapability | RunStorageCapability | TexCapability
>({
  ...tested,
  fs: testFs,
  repositoryModules: nodeModules,
});

/** The threads of a pool of `cores` workers, and the `runStorage` that keeps it. */
interface PoolRun {
  run: ReturnType<typeof threads>;
  cores: number;
}

/** `aula check` on the pool of `pool` (with `--video <video>` when given), with the narrators of
 * the CLI: its stdout, stderr and result. */
async function checkOn(
  pool: PoolRun,
  folder: string,
  includeDrafts: boolean,
  video?: string | null | undefined,
): Promise<{ ok: boolean; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  // A new folder of kept cue times: each check times its cues.
  await using cues = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-cues-"));
  const log = Capabilities.create<LogCapability>({
    log: collectingLog(out, err),
  });
  const narrator = pooledNarrators(
    Capabilities.extend(
      Capabilities.extend(files, log),
      Capabilities.create<ClockCapability | EnvCapability | HttpCapability | RunStorageCapability | ThreadCapability>({
        ...pool.run,
        clock: stillClock,
        env: { variables: {}, temp: os.tmpdir(), cores: pool.cores, freeMemory: () => Number.POSITIVE_INFINITY },
        http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
      }),
    ),
    ASSETS,
    cues.path,
  );
  const capabilities = Capabilities.extend(
    Capabilities.extend(files, log),
    Capabilities.create<ClockCapability | EnvCapability | NarratorCapability>({
      clock: stillClock,
      env: { variables: {}, temp: os.tmpdir(), cores: 4, freeMemory: () => Number.POSITIVE_INFINITY },
      narrator,
    }),
  );
  const ok = await checkRepository(capabilities, ROOT, folder, [], false, includeDrafts, video);
  return { ok, out, err };
}

/** The answer of a fake cue worker: the predicted clock of the cue, from the length of its words,
 * and nothing for the voice start. `aula check` runs no other task of the cue: no sound, and no
 * clock of the sound. */
function cueReply(request: TaskRequest): Reply {
  if (request.name === "prepare") return { kind: "result", value: undefined };
  const words: unknown = Reflect.get(Object(request.arg), "words");
  if (!Array.isArray(words)) return { kind: "fail", message: "the task is not a cue" };
  const timing = { samples: words.join(" ").length * 6, sampleRate: 100 };
  if (request.name === "predict") return { kind: "result", value: { tag: "timing", val: timing } };
  return { kind: "fail", message: `check does not run ${request.name}` };
}

/** One cue task as a text: its task and its argument. */
const cueKey = (request: TaskRequest): string => JSON.stringify([request.module, request.name, request.arg]);

/** A pool of fake workers: more than the cues of the series, so no task waits for a worker. */
const FAKE_WORKERS = 256;

/** The cue tasks of `sent`, with no voice start. */
const cueTasks = (sent: readonly TaskRequest[]): string[] =>
  sent.filter((request) => request.name !== "prepare").map(cueKey);

/** The cue tasks of the check of the one video `video` of the series on a fake pool, and its stdout. */
async function oneVideo(video: string): Promise<{ cues: string[]; out: string[] }> {
  const fake = fakeThreads(cueReply);
  const { ok, out } = await checkOn({ run: fake.run, cores: FAKE_WORKERS }, SERIES, false, video);
  expect(ok).toBe(true);
  return { cues: cueTasks(fake.sent), out };
}

test("a series: every cue of every video runs on one worker, after one voice start", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  const first = await oneVideo(VIDEOS[0] ?? "");
  const second = await oneVideo(VIDEOS[1] ?? "");
  // A cue that both videos have is timed one time.
  const all = [...new Set([...first.cues, ...second.cues])].toSorted();
  expect(first.cues.length).toBeGreaterThan(0);
  expect(second.cues.length).toBeGreaterThan(0);

  const fake = fakeThreads(cueReply);
  const { ok, out } = await checkOn({ run: fake.run, cores: FAKE_WORKERS }, SERIES, false);
  expect(ok).toBe(true);
  expect(fake.started()).toBe(1);
  expect(fake.sent.map((request) => request.name)).toEqual(["prepare", ...all.map(() => "predict")]);
  expect(cueTasks(fake.sent).toSorted()).toEqual(all);
  expect(new Set(fake.sent.map((request) => request.module))).toEqual(new Set([CUE_TASK.href]));
  expect(out.some((line) => line.includes("skipping"))).toBe(false);
  expect(out.at(-1)).toMatch(/^series: 2 videos, 0 errors, \d+ warnings, \d+ open moves, \d+ notes, 1 draft skipped$/);
});

test("a series: a cue that fails fails only its video", { timeout: 60_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  const first = await oneVideo(VIDEOS[0] ?? "");
  const second = await oneVideo(VIDEOS[1] ?? "");
  const failing = first.cues.find((cue) => !second.cues.includes(cue));
  if (failing == null) throw new Error("the first video has no cue of its own");
  const fake = fakeThreads((request) =>
    cueKey(request) === failing ? { kind: "fail", message: "the cue failed" } : cueReply(request),
  );
  const { ok, out, err } = await checkOn({ run: fake.run, cores: FAKE_WORKERS }, SERIES, false);
  expect(ok).toBe(false);
  expect(out.join("\n")).toContain("the cue failed");
  expect(out).toContain("start-here: 1 errors, 0 warnings, 0 open moves, 0 notes");
  expect(err).toEqual([]);
});

test("a series on a real pool of 1 and of 4 workers: the same lines each time", { timeout: 300_000 }, async () => {
  await using _run = await videoRun(await nodeEngine());
  const first = await checkOn({ run: threads(), cores: 1 }, SERIES, true);
  expect(first.ok).toBe(true);
  const expected = first.out.join("\n");
  expect(expected).not.toBe("");
  for (const size of [4]) {
    const { ok, out } = await checkOn({ run: threads(), cores: size }, SERIES, true);
    expect(ok).toBe(true);
    expect(out.join("\n")).toBe(expected);
  }
});
