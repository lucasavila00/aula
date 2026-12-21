// The writes of the pipeline states (records.ts, ADR 39): each write changes a row only from its own
// state, so a late write does nothing and an ended pipeline never changes.

import { expect, test } from "vitest";

import { isoTime } from "../src/capabilities.ts";
import {
  acceptPipeline,
  buildsSince,
  pipelineEnded,
  pipelineOf,
  pipelineRunning,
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
const FAILED = { _tag: "failed", error: "aula site failed" } as const;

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
    result: { site: "site", videos: [], initialVoice: "any", script: { aula: "1", videos: [], cues: [] } },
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

test("the pipeline of a publish is made running or passed in one statement", async () => {
  const db = memoryD1(async () => {});
  const merge = await newPublishPipeline(bag(db), { ...input("m", ""), branch: "main" }, at(0), { state: "running" });
  expect(merge).toMatchObject({ id: "finance@m/build/1", state: "running", queued_at: at(0), ended_at: null });
  const copy = await newPublishPipeline(bag(db), { ...input("s", ""), branch: "main" }, at(0), {
    state: "passed",
    site: "x",
    source: "finance@a/build/1",
  });
  expect(copy).toMatchObject({ state: "passed", site: "x", ended_at: at(0) });
  await expect(
    newPublishPipeline(bag(db), { ...input("s", ANA), branch: "main" }, at(0), { state: "running" }),
  ).rejects.toThrow("UNIQUE constraint failed");
});
