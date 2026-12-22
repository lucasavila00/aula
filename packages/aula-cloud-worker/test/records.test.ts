// The writes of the build states (records.ts, ADR 39): each write changes a row only from its own
// state, so a late write does nothing and an ended build never changes.

import { memoryStorage } from "aula-engine/run-storage";
import { expect, test } from "vitest";

import { isoTime } from "../src/capabilities.ts";
import {
  acceptBuild,
  buildsSince,
  currentOf,
  getBuildsMemoized,
  buildEnded,
  buildOf,
  buildRunning,
  buildsOfCommits,
  insertPublished,
  queueBuild,
  stepStarted,
  type BuildInput,
} from "../src/records.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

const bag = (db: D1Database) => ({ ...clockAt(() => NOW), ...bindingsOf({ DB: db }) });
const at = (ms: number): string => isoTime(NOW + ms);
const input = (commit: string, pushedBy: string): BuildInput => ({
  repository: "finance",
  branch: "ana/intro",
  commit,
  pushedBy,
});
const ANA = "ana@example.com";
const PASSED = { state: "passed", site: "site" } as const;
const FAILED = { state: "failed", errors: "aula build failed:\nintro: a fault" } as const;

test("a commit gets one first build, and a retry gets the next n only when the newest build is ended", async () => {
  const db = memoryD1(async () => {});
  expect(await acceptBuild(bag(db), input("a", ANA), 1, at(0))).toBe(true);
  // A second push event, or the proxy and the event: one build.
  expect(await acceptBuild(bag(db), input("a", ANA), 1, at(0))).toBe(false);
  // A retry while the build is not ended.
  expect(await acceptBuild(bag(db), input("a", ANA), 2, at(0))).toBe(false);
  expect(await buildEnded(bag(db), "finance@a/1", FAILED)).toBe(true);
  // A number that is not the next one.
  expect(await acceptBuild(bag(db), input("a", ANA), 3, at(0))).toBe(false);
  expect(await acceptBuild(bag(db), input("a", ANA), 2, at(0))).toBe(true);
  expect(await acceptBuild(bag(db), input("a", ANA), 2, at(0))).toBe(false);
  expect((await buildOf(bag(db), "finance@a/2"))?.state).toBe("accepted");
});

test("each state moves only from its own state, and an ended build never changes", async () => {
  const db = memoryD1(async () => {});
  const id = "finance@a/1";
  await acceptBuild(bag(db), input("a", ANA), 1, at(0));
  expect(await buildRunning(bag(db), id)).toBe(false);
  await stepStarted(bag(db), id, "npm ci");
  expect(await buildOf(bag(db), id)).toMatchObject({ state: "accepted", step: null, queued_at: null });

  expect(await queueBuild(bag(db), id, at(1000), null)).toBe(true);
  expect(await queueBuild(bag(db), id, at(2000), null)).toBe(false);
  expect(await buildOf(bag(db), id)).toMatchObject({ state: "queued", queued_at: at(1000) });
  expect(await buildRunning(bag(db), id)).toBe(true);
  await stepStarted(bag(db), id, "npm ci");
  expect(await buildOf(bag(db), id)).toMatchObject({ state: "running", step: "npm ci" });

  expect(await buildEnded(bag(db), id, PASSED)).toBe(true);
  const passed = await buildOf(bag(db), id);
  expect(passed).toMatchObject({ state: "passed", site: "site", step: null, ended_at: at(0) });
  // A late end, step, queue or run of the same build.
  expect(await buildEnded(bag(db), id, FAILED)).toBe(false);
  expect(await buildEnded(bag(db), id, { state: "stopped", errors: "late" })).toBe(false);
  await stepStarted(bag(db), id, "npm ci");
  expect(await queueBuild(bag(db), id, at(5000), null)).toBe(false);
  expect(await buildRunning(bag(db), id)).toBe(false);
  expect(await buildOf(bag(db), id)).toEqual(passed);
});

test("a build that failed keeps the step that failed and the first line of its errors", async () => {
  const db = memoryD1(async () => {});
  const id = "finance@a/1";
  await acceptBuild(bag(db), input("a", ANA), 1, at(0));
  await queueBuild(bag(db), id, at(0), null);
  await buildRunning(bag(db), id);
  await stepStarted(bag(db), id, "aula build");
  expect(await buildEnded(bag(db), id, FAILED)).toBe(true);
  expect(await buildOf(bag(db), id)).toMatchObject({
    state: "failed",
    step: "aula build",
    error: "aula build failed:",
  });
});

test("buildsPerPersonPerHour counts only the builds that were queued", async () => {
  const db = memoryD1(async () => {});
  const perHour = { pushedBy: "ana@example.com", since: at(-3_600_000), perHour: 1 };
  // A build that ended from `accepted` (it did not start) does not count.
  await acceptBuild(bag(db), input("a", ANA), 1, at(0));
  await buildEnded(bag(db), "finance@a/1", { state: "stopped", errors: "did not start" });
  await acceptBuild(bag(db), input("b", ANA), 1, at(0));
  expect(await queueBuild(bag(db), "finance@b/1", at(0), perHour)).toBe(true);
  expect(await buildsSince(bag(db), "ana@example.com", perHour.since, "")).toEqual({ count: 1, oldest: at(0) });
  // The second start in the hour is over the limit; another person is not.
  await acceptBuild(bag(db), input("c", ANA), 1, at(0));
  expect(await queueBuild(bag(db), "finance@c/1", at(0), perHour)).toBe(false);
  await acceptBuild(bag(db), input("d", "bo@example.com"), 1, at(0));
  expect(await queueBuild(bag(db), "finance@d/1", at(0), { ...perHour, pushedBy: "bo@example.com" })).toBe(true);
});

test("the build of a publish is made passed in one statement", async () => {
  const db = memoryD1(async () => {});
  const main = { ...input("s", ""), branch: "main" };
  await insertPublished(bag(db), main, at(0), "x");
  expect(await buildOf(bag(db), "finance@s/1")).toMatchObject({ state: "passed", site: "x", ended_at: at(0) });
  await expect(insertPublished(bag(db), main, at(0), "x")).rejects.toThrow("UNIQUE constraint failed");
});

test("the builds of many commits come in one batch, and the current build is the newest that passed", async () => {
  const db = memoryD1(async () => {});
  await acceptBuild(bag(db), input("a", ANA), 1, at(0));
  await buildEnded(bag(db), "finance@a/1", PASSED);
  await acceptBuild(bag(db), input("a", ANA), 2, at(1000));
  await buildEnded(bag(db), "finance@a/2", FAILED);
  await acceptBuild(bag(db), input("b", ANA), 1, at(2000));

  const commits = ["b", "none", "a"].map((commit) => ({ repository: "finance", commit }));
  const builds = await buildsOfCommits(bag(db), commits);
  expect(builds.map((rows) => rows.map(({ id }) => id))).toEqual([["finance@b/1"], [], ["finance@a/2", "finance@a/1"]]);
  expect(builds.map((rows) => currentOf(rows)?.id)).toEqual([undefined, undefined, "finance@a/1"]);
  expect(await buildsOfCommits(bag(db), [])).toEqual([]);
});

test("two reads of the builds of a commit in one request send one query, and the next request reads again", async () => {
  let queries = 0;
  const db = memoryD1(async () => {
    queries += 1;
  });
  await acceptBuild(bag(db), input("a", ANA), 1, at(0));
  queries = 0;
  for (const state of ["accepted", "passed"]) {
    await using runStorage = memoryStorage();
    const capabilities = { ...bag(db), runStorage };
    const [first, second] = await Promise.all([
      getBuildsMemoized(capabilities, "finance", "a"),
      getBuildsMemoized(capabilities, "finance", "a"),
    ]);
    expect(queries).toBe(1);
    expect(second).toBe(first);
    expect(first[0]?.state).toBe(state);
    await buildEnded(bag(db), "finance@a/1", PASSED);
    queries = 0;
  }
});
