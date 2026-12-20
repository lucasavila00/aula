// The writes of the job states (records.ts, ADR 39): each write changes a row only from its own
// state, so a late write does nothing and an ended job never changes.

import { expect, test } from "vitest";

import type { Built } from "../src/build.ts";
import { isoTime } from "../src/capabilities.ts";
import {
  acceptJob,
  buildsSince,
  jobEnded,
  jobOf,
  jobRunning,
  newPublishJob,
  queueJob,
  setJobStep,
  type JobStart,
} from "../src/records.ts";
import { clockAt, NOW } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

const clock = clockAt(() => NOW);
const at = (ms: number): string => isoTime(NOW + ms);
const input = (commit: string, pushedBy: string): JobStart => ({
  kind: "build",
  project: "finance",
  branch: "ana/intro",
  commit,
  pushedBy,
});
const ANA = "ana@example.com";
const PASSED: Built = { site: "site", videos: ["intro"] };
const FAILED: Built = { errors: "aula build failed", state: "failed" };

test("a commit gets one first job, and a retry gets the next n only when the newest job is ended", async () => {
  const db = memoryD1(async () => {});
  expect(await acceptJob(db, input("a", ANA), 1, at(0))).toBe(true);
  // A second push event, or the proxy and the event: one job.
  expect(await acceptJob(db, input("a", ANA), 1, at(0))).toBe(false);
  // A retry while the job is not ended.
  expect(await acceptJob(db, input("a", ANA), 2, at(0))).toBe(false);
  expect(await jobEnded(clock, db, "finance@a/build/1", FAILED, "aula build")).toBe(true);
  // A number that is not the next one.
  expect(await acceptJob(db, input("a", ANA), 3, at(0))).toBe(false);
  expect(await acceptJob(db, input("a", ANA), 2, at(0))).toBe(true);
  expect(await acceptJob(db, input("a", ANA), 2, at(0))).toBe(false);
  expect((await jobOf(db, "finance@a/build/2"))?.state).toBe("accepted");
});

test("each state moves only from its own state, and an ended job never changes", async () => {
  const db = memoryD1(async () => {});
  const id = "finance@a/build/1";
  await acceptJob(db, input("a", ANA), 1, at(0));
  expect(await jobRunning(db, id)).toBe(false);
  await setJobStep(db, id, "npm ci");
  expect(await jobOf(db, id)).toMatchObject({ state: "accepted", step: null, queued_at: null });

  expect(await queueJob(db, id, at(1000), null)).toBe(true);
  expect(await queueJob(db, id, at(2000), null)).toBe(false);
  expect(await jobOf(db, id)).toMatchObject({ state: "queued", queued_at: at(1000) });
  expect(await jobRunning(db, id)).toBe(true);
  await setJobStep(db, id, "npm ci");
  expect(await jobOf(db, id)).toMatchObject({ state: "running", step: "npm ci" });

  expect(await jobEnded(clock, db, id, PASSED, null)).toBe(true);
  const passed = await jobOf(db, id);
  expect(passed).toMatchObject({ state: "passed", site: "site", step: null, ended_at: at(0) });
  // A late end, step, queue or run of the same job.
  expect(await jobEnded(clock, db, id, FAILED, "aula build")).toBe(false);
  expect(await jobEnded(clock, db, id, { errors: "late", state: "stopped" }, null)).toBe(false);
  await setJobStep(db, id, "late");
  expect(await queueJob(db, id, at(5000), null)).toBe(false);
  expect(await jobRunning(db, id)).toBe(false);
  expect(await jobOf(db, id)).toEqual(passed);
});

test("buildsPerPersonPerHour counts only the jobs that were queued", async () => {
  const db = memoryD1(async () => {});
  const perHour = { pushedBy: "ana@example.com", since: at(-3_600_000), perHour: 1 };
  // A job that ended from `accepted` (it did not start) does not count.
  await acceptJob(db, input("a", ANA), 1, at(0));
  await jobEnded(clock, db, "finance@a/build/1", { errors: "did not start", state: "stopped" }, null);
  await acceptJob(db, input("b", ANA), 1, at(0));
  expect(await queueJob(db, "finance@b/build/1", at(0), perHour)).toBe(true);
  expect(await buildsSince(db, "ana@example.com", perHour.since, "")).toEqual({ count: 1, oldest: at(0) });
  // The second start in the hour is over the limit; another person is not.
  await acceptJob(db, input("c", ANA), 1, at(0));
  expect(await queueJob(db, "finance@c/build/1", at(0), perHour)).toBe(false);
  await acceptJob(db, input("d", "bo@example.com"), 1, at(0));
  expect(await queueJob(db, "finance@d/build/1", at(0), { ...perHour, pushedBy: "bo@example.com" })).toBe(true);
});

test("the job of a publish is made running or passed in one statement", async () => {
  const db = memoryD1(async () => {});
  const merge = await newPublishJob(db, { ...input("m", ""), branch: "main" }, at(0), { state: "running" });
  expect(merge).toMatchObject({ id: "finance@m/build/1", state: "running", queued_at: at(0), ended_at: null });
  const copy = await newPublishJob(db, { ...input("s", ""), branch: "main" }, at(0), { state: "passed", site: "x" });
  expect(copy).toMatchObject({ state: "passed", site: "x", ended_at: at(0) });
  await expect(newPublishJob(db, { ...input("s", ANA), branch: "main" }, at(0), { state: "running" })).rejects.toThrow(
    "UNIQUE constraint failed",
  );
});
