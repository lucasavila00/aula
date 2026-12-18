// The series check on the worker pool (#1068): the main process checks every video at the same
// time, and each cue is one task of the pool.
// - The cues of every video run on one worker, after one voice start: the worker of the predicted
//   clock of the language. No other worker starts.
// - On a real pool of 1 and of 4 workers, two times each, the stdout lines are the same, and the
//   same as the one-video checks (the order is the completion order, not the series order).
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
import type { EnvCapability, ThreadCapability } from "../src/capabilities.ts";
import type { NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import type { RunStorageCapability, TexCapability, AssetsCapability } from "aula-engine";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, testFs } from "./fixtures/capabilities.ts";
import { checkRoot } from "../src/commands.ts";
import { fakeThreads, type Reply, threads } from "./fixtures/test-pool.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { userCode } from "./user-code.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

/** The line of `aula check` for the draft `wip` that it skips. */
const WIP_SKIPPED = "skipping wip because it is a draft (pass --include-drafts to check it)";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERIES = path.join(ROOT, "fixtures/series");
const VIDEOS = ["start-here", "next-steps", "wip"];
const ASSETS = assetCache(process.env, os.homedir());

const files = Capabilities.create<AssetsCapability | FsCapability | RunStorageCapability | TexCapability>({
  ...tested,
  fs: testFs,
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
  const log = Capabilities.create<AssetsCapability | RunStorageCapability | LogCapability | TexCapability>({
    ...tested,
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
    Capabilities.create<
      AssetsCapability | ClockCapability | EnvCapability | NarratorCapability | RunStorageCapability | TexCapability
    >({
      ...tested,
      clock: stillClock,
      env: { variables: {}, temp: os.tmpdir(), cores: 4, freeMemory: () => Number.POSITIVE_INFINITY },
      narrator,
    }),
  );
  const ok = await checkRoot(
    Capabilities.extend(capabilities, userCode()),
    ROOT,
    folder,
    [],
    false,
    includeDrafts,
    video,
  );
  return { ok, out, err };
}

/** The answer of a fake cue worker: the predicted clock of the cue, from the length of its words,
 * and nothing for the voice start. `aula check` runs no other task of the cue: no sound, and no
 * clock of the sound. */
function cueReply(request: TaskRequest): Reply {
  if (request.name === "prepare") return { kind: "result", value: undefined };
  const words: unknown = Reflect.get(Object(request.arg), "words");
  if (!Array.isArray(words)) return { kind: "fail", message: "the task is not a cue" };
  const timing = { samples: words.join(" ").length * 6, sampleRate: 100, words: null };
  if (request.name === "predict") return { kind: "result", value: { _tag: "Right", right: timing } };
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
  await using run = await videoRun(await nodeEngine());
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
  // The draft resolves first, so its line is first. The two results then follow in completion
  // order, each block intact.
  expect(out[0]).toBe(WIP_SKIPPED);
  const rest = out.slice(1).join("\n");
  const inOrder = [...first.out, ...second.out].join("\n");
  const swapped = [...second.out, ...first.out].join("\n");
  expect(rest === inOrder || rest === swapped).toBe(true);
});

test("a series: a cue that fails fails only its video", { timeout: 60_000 }, async () => {
  await using run = await videoRun(await nodeEngine());
  const first = await oneVideo(VIDEOS[0] ?? "");
  const second = await oneVideo(VIDEOS[1] ?? "");
  const failing = first.cues.find((cue) => !second.cues.includes(cue));
  if (failing == null) throw new Error("the first video has no cue of its own");
  const fake = fakeThreads((request) =>
    cueKey(request) === failing ? { kind: "fail", message: "the cue failed" } : cueReply(request),
  );
  const { ok, out, err } = await checkOn({ run: fake.run, cores: FAKE_WORKERS }, SERIES, false);
  expect(ok).toBe(false);
  // The draft's line prints at once; the failed video prints the error of its cue and the second
  // its normal result, in completion order, each block intact.
  expect(out[0]).toBe(WIP_SKIPPED);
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
    await using run = await videoRun(await nodeEngine());
    const pool = { run: threads(), cores: 4 };
    const each: string[] = [];
    for (const video of VIDEOS) {
      const { ok, out } = await checkOn(pool, SERIES, true, video);
      expect(ok).toBe(true);
      each.push(...out);
    }
    // Completion order varies with the pool, so compare the lines, not their order.
    const expected = each.toSorted().join("\n");
    for (const size of [1, 4, 1, 4]) {
      const { ok, out } = await checkOn({ run: threads(), cores: size }, SERIES, true);
      expect(ok).toBe(true);
      expect(out.toSorted().join("\n")).toBe(expected);
    }
  },
);
