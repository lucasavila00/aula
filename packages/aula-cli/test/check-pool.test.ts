// The series check on the worker pool (#1068): the main process checks every video at the same
// time, and each cue is one task of the pool.
// - On a pool that holds each task, every cue of both videos is in the pool before any task
//   ends, and each task is one cue: so every worker has work until the last cue.
// - On a real pool of 1 and of 4 workers, two times each, the stdout lines are the same, and the
//   same as the one-video checks (the order is the completion order, not the series order).
// - A cue that fails fails only its video: the other video prints its normal result.
// It gets aula-voice's files as the CLI does: from the asset cache, downloaded there on first use.
// The real pool runs the model. `pnpm test` runs it with the narration tests.

import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import {
  draftSkipMessage,
  createPool,
  type Pool,
  type PoolCapability,
  type TaskRequest,
  type Transport,
  type WorkerListener,
} from "aula-project";
import { assetCache, CUE_TASK, timeEachCue } from "aula-voice/node";
import { expect, onTestFinished, test } from "vitest";

import { pooledNarrators } from "../src/aula-voice.ts";
import type {
  ClockCapability,
  CueGroupCapability,
  CueTimesCapability,
  EnvCapability,
  LogCapability,
} from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import type { EngineCapability, TexCapability } from "aula-engine";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { checkRoot } from "../src/commands.ts";
import { testPool } from "./fixtures/test-pool.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERIES = path.join(ROOT, "fixtures/series");
const VIDEOS = ["start-here", "next-steps", "wip"];
const ASSETS = assetCache(process.env, os.homedir());

const files = Capabilities.create<EngineCapability | FsCapability | TexCapability>({
  getEngine: nodeEngine().getEngine,
  tex: nodeEngine().tex,
  fs: testFs,
});

/** `aula check` on `pool` (with `--video <video>` when given), with the narrators of the
 * CLI: its stdout, stderr and result. */
async function checkOn(
  pool: Pool,
  folder: string,
  includeDrafts: boolean,
  video?: string | null | undefined,
): Promise<{ ok: boolean; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const log = Capabilities.create<EngineCapability | LogCapability | TexCapability>({
    getEngine: nodeEngine().getEngine,
    tex: nodeEngine().tex,
    log: collectingLog(out, err),
  });
  const narrators = pooledNarrators(
    Capabilities.extend(
      Capabilities.extend(files, log),
      Capabilities.create<CueTimesCapability | PoolCapability>({ pool, cueTimes: timeEachCue }),
    ),
    fetch,
    ASSETS,
  );
  const capabilities = Capabilities.extend(
    Capabilities.extend(files, log),
    Capabilities.create<EngineCapability | ClockCapability | CueGroupCapability | EnvCapability | TexCapability>({
      getEngine: nodeEngine().getEngine,
      tex: nodeEngine().tex,
      clock: stillClock,
      env: { variables: {}, temp: os.tmpdir(), parallelism: 4 },
      cueGroup: () => narrators.group(),
    }),
  );
  const ok = await checkRoot(capabilities, ROOT, folder, [], false, includeDrafts, video);
  return { ok, out, err };
}

/** The answer of a fake worker to a task: its result, or its error. */
type Reply = { kind: "result"; value: unknown } | { kind: "fail"; message: string };

/** The answer of a fake cue worker: the predicted clock of the cue, from the length of its words.
 * `aula check` runs no other task of the cue: no sound, and no clock of the sound. */
function cueReply(request: TaskRequest): Reply {
  const words: unknown = Reflect.get(Object(request.arg), "words");
  if (!Array.isArray(words)) return { kind: "fail", message: "the task is not a cue" };
  const timing = { samples: words.join(" ").length * 6, sampleRate: 100, words: null };
  if (request.name === "predict") return { kind: "result", value: { _tag: "Right", right: timing } };
  return { kind: "fail", message: `check does not run ${request.name}` };
}

/** The worker `listener` answers `request` with `reply`. */
function answerTask(listener: WorkerListener, request: TaskRequest, reply: Reply): void {
  listener.message(
    reply.kind === "result"
      ? { kind: "result", id: request.id, value: reply.value, memory: 1 }
      : { kind: "fail", id: request.id, message: reply.message, memory: 1 },
  );
}

/** The most workers of a fake pool: more than the cues of the series, so no task waits for a worker. */
const FAKE_WORKERS = 256;

/** A pool on the core of the pool, with fake workers. A worker answers each task with
 * `answer(task)` at once, or holds it (`undefined`) until `release`. `sent` has every task that a
 * worker got, `held` the tasks that wait for `release`. */
function fakePool(answer: (request: TaskRequest) => Reply | undefined | null): {
  pool: Pool;
  sent: TaskRequest[];
  held: () => number;
  release: () => void;
} {
  const sent: TaskRequest[] = [];
  const held: { request: TaskRequest; listener: WorkerListener }[] = [];
  const transport: Transport = {
    start(listener) {
      queueMicrotask(() => listener.message({ kind: "ready" }));
      return {
        send(message) {
          if (message.kind === "shutdown") {
            queueMicrotask(() => listener.end({ type: "exit", code: 0, signal: null, stderr: [] }));
            return;
          }
          sent.push(message);
          const reply = answer(message);
          if (reply == null) held.push({ request: message, listener });
          else queueMicrotask(() => answerTask(listener, message, reply));
        },
        kill() {
          queueMicrotask(() => listener.end({ type: "exit", code: null, signal: "SIGTERM", stderr: [] }));
        },
      };
    },
  };
  const pool = createPool(transport, {
    size: FAKE_WORKERS,
    recycleAt: Number.POSITIVE_INFINITY,
    inWorker: false,
    log: () => undefined,
  });
  pool.warm(FAKE_WORKERS);
  onTestFinished(() => pool.close());
  return {
    pool,
    sent,
    held: () => held.length,
    release: () => {
      for (const { request, listener } of held.splice(0)) answerTask(listener, request, cueReply(request));
    },
  };
}

/** One cue task as a text: its task and its argument. */
const cueKey = (request: TaskRequest): string => JSON.stringify([request.module, request.name, request.arg]);

/** The cue tasks of the check of the one video `video` of the series on a fake pool, and its stdout. */
async function oneVideo(video: string): Promise<{ cues: string[]; out: string[] }> {
  const fake = fakePool(cueReply);
  const { ok, out } = await checkOn(fake.pool, SERIES, false, video);
  expect(ok).toBe(true);
  return { cues: fake.sent.map(cueKey), out };
}

/** Waits until `held()` is `count`, or about 30 seconds passed. */
async function heldReaches(held: () => number, count: number): Promise<void> {
  for (let wait = 0; wait < 3000 && held() < count; wait++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

test("a series: every cue of every video is in the pool before any task ends", { timeout: 60_000 }, async () => {
  await using run = await videoRun(nodeEngine());
  const first = await oneVideo(VIDEOS[0] ?? "");
  const second = await oneVideo(VIDEOS[1] ?? "");
  const all = [...first.cues, ...second.cues].toSorted();
  expect(first.cues.length).toBeGreaterThan(0);
  expect(second.cues.length).toBeGreaterThan(0);

  const fake = fakePool(() => undefined);
  const checking = checkOn(fake.pool, SERIES, false);
  await heldReaches(fake.held, all.length);
  // No task ended: the pool holds each one. Each task is one cue of the cue task module.
  expect(fake.held()).toBe(all.length);
  expect(fake.sent.map(cueKey).toSorted()).toEqual(all);
  expect(new Set(fake.sent.map((request) => request.module))).toEqual(new Set([CUE_TASK.href]));
  fake.release();
  const { ok, out } = await checking;
  expect(ok).toBe(true);
  expect(fake.sent).toHaveLength(all.length);
  // The draft resolved while every cue was held, so its line is first. The two results then
  // follow in completion order, each block intact.
  expect(out[0]).toBe(draftSkipMessage("wip"));
  const rest = out.slice(1).join("\n");
  const inOrder = [...first.out, ...second.out].join("\n");
  const swapped = [...second.out, ...first.out].join("\n");
  expect(rest === inOrder || rest === swapped).toBe(true);
});

test("a series: a cue that fails fails only its video", { timeout: 60_000 }, async () => {
  await using run = await videoRun(nodeEngine());
  const first = await oneVideo(VIDEOS[0] ?? "");
  const second = await oneVideo(VIDEOS[1] ?? "");
  const failing = first.cues.find((cue) => !second.cues.includes(cue));
  if (failing == null) throw new Error("the first video has no cue of its own");
  const fake = fakePool((request) =>
    cueKey(request) === failing ? { kind: "fail", message: "the cue failed" } : cueReply(request),
  );
  const { ok, out, err } = await checkOn(fake.pool, SERIES, false);
  expect(ok).toBe(false);
  // The draft's line prints at once; the failed video prints the error of its cue and the second
  // its normal result, in completion order, each block intact.
  expect(out[0]).toBe(draftSkipMessage("wip"));
  const rest = out.slice(1).join("\n");
  expect(rest).toContain("the cue failed");
  const secondText = second.out.join("\n");
  expect(rest.startsWith(secondText) || rest.endsWith(secondText)).toBe(true);
  expect(err.at(-1)).toBe("1 passed, 1 failed, 1 skipped, 0.0 s");
});

test(
  "a series on a real pool of 1 and of 4 workers: the same lines each time, and the same as each video",
  { timeout: 300_000 },
  async () => {
    await using run = await videoRun(nodeEngine());
    const pool = testPool(4, () => undefined);
    const each: string[] = [];
    for (const video of VIDEOS) {
      const { ok, out } = await checkOn(pool, SERIES, true, video);
      expect(ok).toBe(true);
      each.push(...out);
    }
    // Completion order varies with the pool, so compare the lines, not their order.
    const expected = each.toSorted().join("\n");
    for (const size of [1, 4, 1, 4]) {
      const { ok, out } = await checkOn(
        testPool(size, () => undefined),
        SERIES,
        true,
      );
      expect(ok).toBe(true);
      expect(out.toSorted().join("\n")).toBe(expected);
    }
  },
);
