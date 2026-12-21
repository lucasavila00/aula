// The writes of the pipeline states (records.ts, ADR 39): each write changes a row only from its own
// state, so a late write does nothing and an ended pipeline never changes.

import { memoryStorage } from "aula-engine/run-storage";
import { expect, test } from "vitest";

import { isoTime } from "../src/capabilities.ts";
import {
  acceptPipeline,
  buildsSince,
  currentOf,
  getPipelinesMemoized,
  pipelineEnded,
  pipelineOf,
  pipelineRunning,
  pipelinesOfCommits,
  newPublishPipeline,
  queuePipeline,
  beginStep,
  endStep,
  stepsOf,
  type PipelineStart,
} from "../src/records.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

const bag = (db: D1Database) => ({ ...clockAt(() => NOW), ...bindingsOf({ DB: db }) });
const at = (ms: number): string => isoTime(NOW + ms);
const input = (commit: string, pushedBy: string): PipelineStart => ({
  kind: "build",
  repository: "finance",
  branch: "ana/intro",
  commit,
  pushedBy,
});
const ANA = "ana@example.com";
const PASSED = { _tag: "passed", site: "site" } as const;
const FAILED = { _tag: "failed", error: "aula build failed" } as const;

test("a commit gets one first pipeline, and a retry gets the next n only when the newest pipeline is ended", async () => {
  const db = memoryD1(async () => {});
  expect(await acceptPipeline(bag(db), input("a", ANA), 1, at(0))).toBe(true);
  // A second push event, or the proxy and the event: one pipeline.
  expect(await acceptPipeline(bag(db), input("a", ANA), 1, at(0))).toBe(false);
  // A retry while the pipeline is not ended.
  expect(await acceptPipeline(bag(db), input("a", ANA), 2, at(0))).toBe(false);
  expect(await pipelineEnded(bag(db), "finance@a/build/1", FAILED)).toBe(true);
  // A number that is not the next one.
  expect(await acceptPipeline(bag(db), input("a", ANA), 3, at(0))).toBe(false);
  expect(await acceptPipeline(bag(db), input("a", ANA), 2, at(0))).toBe(true);
  expect(await acceptPipeline(bag(db), input("a", ANA), 2, at(0))).toBe(false);
  expect((await pipelineOf(bag(db), "finance@a/build/2"))?.state).toBe("accepted");
});

test("each state moves only from its own state, and an ended pipeline never changes", async () => {
  const db = memoryD1(async () => {});
  const id = "finance@a/build/1";
  await acceptPipeline(bag(db), input("a", ANA), 1, at(0));
  expect(await pipelineRunning(bag(db), id)).toBe(false);
  expect(await beginStep(bag(db), id, "site", null)).toBe(false);
  expect(await pipelineOf(bag(db), id)).toMatchObject({ state: "accepted", step: null, queued_at: null });

  expect(await queuePipeline(bag(db), id, at(1000), null)).toBe(true);
  expect(await queuePipeline(bag(db), id, at(2000), null)).toBe(false);
  expect(await pipelineOf(bag(db), id)).toMatchObject({ state: "queued", queued_at: at(1000) });
  expect(await pipelineRunning(bag(db), id)).toBe(true);
  expect(await beginStep(bag(db), id, "narration", null)).toBe(false);
  expect(await beginStep(bag(db), id, "site", null)).toBe(true);
  expect(await pipelineOf(bag(db), id)).toMatchObject({ state: "running", step: "site" });

  await endStep(bag(db), id, "site", {
    _tag: "passed",
    result: { site: "site", videos: [], script: { aula: "1", videos: [], cues: [] } },
  });
  expect(await beginStep(bag(db), id, "narration", null)).toBe(true);
  await endStep(bag(db), id, "narration", { _tag: "passed", result: { narrators: {}, preparedVoices: [] } });
  expect((await stepsOf(bag(db), id)).map((s) => s.state)).toEqual(["passed", "passed"]);
  expect(await pipelineEnded(bag(db), id, PASSED)).toBe(true);
  const passed = await pipelineOf(bag(db), id);
  expect(passed).toMatchObject({ state: "passed", site: "site", step: null, ended_at: at(0) });
  // A late end, step, queue or run of the same pipeline.
  expect(await pipelineEnded(bag(db), id, FAILED)).toBe(false);
  expect(await pipelineEnded(bag(db), id, { error: "late", _tag: "stopped" })).toBe(false);
  expect(await beginStep(bag(db), id, "site", null)).toBe(false);
  expect(await queuePipeline(bag(db), id, at(5000), null)).toBe(false);
  expect(await pipelineRunning(bag(db), id)).toBe(false);
  expect(await pipelineOf(bag(db), id)).toEqual(passed);
});

test("buildsPerPersonPerHour counts only the pipelines that were queued", async () => {
  const db = memoryD1(async () => {});
  const perHour = { pushedBy: "ana@example.com", since: at(-3_600_000), perHour: 1 };
  // A pipeline that ended from `accepted` (it did not start) does not count.
  await acceptPipeline(bag(db), input("a", ANA), 1, at(0));
  await pipelineEnded(bag(db), "finance@a/build/1", { error: "did not start", _tag: "stopped" });
  await acceptPipeline(bag(db), input("b", ANA), 1, at(0));
  expect(await queuePipeline(bag(db), "finance@b/build/1", at(0), perHour)).toBe(true);
  expect(await buildsSince(bag(db), "ana@example.com", perHour.since, "")).toEqual({ count: 1, oldest: at(0) });
  // The second start in the hour is over the limit; another person is not.
  await acceptPipeline(bag(db), input("c", ANA), 1, at(0));
  expect(await queuePipeline(bag(db), "finance@c/build/1", at(0), perHour)).toBe(false);
  await acceptPipeline(bag(db), input("d", "bo@example.com"), 1, at(0));
  expect(await queuePipeline(bag(db), "finance@d/build/1", at(0), { ...perHour, pushedBy: "bo@example.com" })).toBe(
    true,
  );
});

test("the pipeline of a publish is made passed in one statement", async () => {
  const db = memoryD1(async () => {});
  const copy = await newPublishPipeline(bag(db), { ...input("s", ""), branch: "main" }, at(0), {
    source: "finance@draft/build/1",
    site: "x",
  });
  expect(copy).toMatchObject({ state: "passed", site: "x", ended_at: at(0) });
  await expect(
    newPublishPipeline(bag(db), { ...input("s", ANA), branch: "main" }, at(0), {
      site: "x",
      source: "finance@draft/build/1",
    }),
  ).rejects.toThrow("UNIQUE constraint failed");
});

test("the builds of many commits come in one batch, and the current build is the newest that passed", async () => {
  const db = memoryD1(async () => {});
  await acceptPipeline(bag(db), input("a", ANA), 1, at(0));
  await pipelineEnded(bag(db), "finance@a/build/1", PASSED);
  await acceptPipeline(bag(db), input("a", ANA), 2, at(1000));
  await pipelineEnded(bag(db), "finance@a/build/2", FAILED);
  await acceptPipeline(bag(db), input("b", ANA), 1, at(2000));

  const commits = ["b", "none", "a"].map((commit) => ({ repository: "finance", commit }));
  const builds = await pipelinesOfCommits(bag(db), commits);
  expect(builds.map((rows) => rows.map(({ id }) => id))).toEqual([
    ["finance@b/build/1"],
    [],
    ["finance@a/build/2", "finance@a/build/1"],
  ]);
  expect(builds.map((rows) => currentOf(rows)?.id)).toEqual([undefined, undefined, "finance@a/build/1"]);
  expect(await pipelinesOfCommits(bag(db), [])).toEqual([]);
});

test("two reads of the builds of a commit in one request send one query, and the next request reads again", async () => {
  let queries = 0;
  const db = memoryD1(async () => {
    queries += 1;
  });
  await acceptPipeline(bag(db), input("a", ANA), 1, at(0));
  queries = 0;
  for (const state of ["accepted", "passed"]) {
    await using runStorage = memoryStorage();
    const capabilities = { ...bag(db), runStorage };
    const [first, second] = await Promise.all([
      getPipelinesMemoized(capabilities, "finance", "a"),
      getPipelinesMemoized(capabilities, "finance", "a"),
    ]);
    expect(queries).toBe(1);
    expect(second).toBe(first);
    expect(first[0]?.state).toBe(state);
    await pipelineEnded(bag(db), "finance@a/build/1", PASSED);
    queries = 0;
  }
});
