import {
  type SiteRun,
  type StepOutcome,
  type StoredFile,
  type PipelineFile,
  stepFileKey,
  pipelineFileKey,
} from "../src/pipeline-types.ts";
// The state machine of a pipeline (pipeline.ts, ADR 39): each pipeline that is not ended has one owner, its Pipeline,
// and one deadline. The tests run the owners of a whole install on fakes: D1 (SQLite), R2, the
// gate, the storage and the alarm of each Pipeline, and its Container. An instance that stops (a deploy,
// a crash) is an owner whose calls never return; its storage stays for the next instance.

import { expect, test } from "vitest";

import { isoTime } from "../src/capabilities.ts";
import type { HoldState } from "../src/hold.ts";
import { ACCEPTED_MS, type PipelineOwner, pipelineOwner, type Ran, QUEUED_MS, RUNNING_MS } from "../src/pipeline.ts";
import { stepsOf, pipelineOf, type PipelineRecord, type PipelineStart } from "../src/records.ts";
import { Slots } from "../src/slots.ts";
import { bindingsOf, NOW } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

const MINUTE = 60_000;
const PASSED: StepOutcome<"narration"> = { _tag: "passed", result: { narrators: {}, preparedVoices: [] } };
const passNarration = async (): Promise<StepOutcome<"narration">> => PASSED;

const inputOf = (commit: string): PipelineStart => ({
  kind: "build",
  repository: "finance",
  branch: "ana/intro",
  commit,
  pushedBy: "ana@example.com",
});
const idOf = (commit: string, n: number): string => `finance@${commit}/build/${String(n)}`;

/** The storage of one Pipeline Durable Object: its hold and its alarm. */
interface Storage {
  hold: HoldState | null | undefined;
  alarm: number | null | undefined;
}

/** An install on fakes. `stopAt` makes the call number `stopAt` (counted from 1) of the I/O of the
 * owners never return: the instance stops there. */
function install(options: {
  readonly buildsAtOnce: number;
  readonly perHour: number;
  readonly stopAt: number | null | undefined;
}) {
  let now = NOW;
  let calls = 0;
  let stopping = options.stopAt != null;
  const step = async (): Promise<void> => {
    calls += 1;
    if (stopping && calls === options.stopAt) await new Promise<never>(() => {});
  };
  const db = memoryD1(step);
  const capabilities = {
    clock: { wall: () => now },
    ...bindingsOf({ DB: db, BUILDS_PER_PERSON_PER_HOUR: options.perHour, BUILDS_AT_ONCE: options.buildsAtOnce }),
  };
  const snapshots = new Map<string, string>();
  const r2 = new Map<string, StoredFile>();
  const slots = new Slots(options.buildsAtOnce, []);
  const storage = new Map<string, Storage>();
  const containers = new Set<string>();
  const owners = new Map<string, PipelineOwner>();
  let mostContainers = 0;
  let started = 0;

  /** A new instance of the Pipeline `name`: the alarm goes to it from now on, and no call stops. */
  const restart = (name: string): void => {
    stopping = false;
    instance(name);
  };
  const instance = (name: string): PipelineOwner => {
    const kept = storage.get(name) ?? { hold: null, alarm: null };
    storage.set(name, kept);
    const owner = pipelineOwner(capabilities, {
      name,
      results: {
        read: async (pipeline) => {
          await step();
          return r2.get(pipeline);
        },
        snapshot: async (pipeline) => {
          await step();
          return snapshots.get(pipeline);
        },
        write: async (pipeline, built, snapshot) => {
          if (built.outcome._tag === "passed" && snapshot != null) {
            await step();
            const dest = "step" in built ? pipeline + "/" + built.step : pipeline;
            if (!snapshots.has(dest)) snapshots.set(dest, snapshot);
          }
          await step();
          const key = "step" in built ? stepFileKey(pipeline, built.step) : pipelineFileKey(pipeline);
          const stored = r2.get(key);
          if (stored != null) return stored;
          r2.set(key, built);
          return built;
        },
      },
      gate: {
        acquire: async (key) => {
          await step();
          return await slots.acquire(key);
        },
        release: async (key) => {
          await step();
          slots.release(key);
        },
      },
      store: {
        read: async () => {
          await step();
          return kept.hold;
        },
        write: async (hold) => {
          await step();
          kept.hold = hold;
          kept.alarm = now + MINUTE;
        },
        clear: async () => {
          await step();
          kept.hold = null;
          kept.alarm = null;
        },
        wake: async () => {
          await step();
          kept.alarm = now + MINUTE;
        },
      },
      stopContainer: async () => {
        await step();
        containers.delete(name);
      },
    });
    owners.set(name, owner);
    return owner;
  };
  const owner = (name: string): PipelineOwner => owners.get(name) ?? instance(name);

  /** A site step that starts the Container of its Pipeline and waits for `done`. */
  const build =
    (name: string, done: Promise<SiteRun>) =>
    async (_row: PipelineRecord): Promise<Ran> => {
      await step();
      containers.add(name);
      started += 1;
      mostContainers = Math.max(mostContainers, containers.size);
      return { built: await done, snapshot: "site snapshot" };
    };

  return {
    db,
    r2,
    snapshots,
    slots,
    storage,
    containers,
    owner,
    restart,
    build,
    mostContainers: () => mostContainers,
    started: () => started,
    calls: () => calls,
    stages: async (id: string) => await stepsOf(capabilities, id),
    row: async (id: string) => await pipelineOf(capabilities, id),
    /** Moves the clock by `ms`, one minute at a time, and runs each alarm that is due. */
    wait: async (ms: number): Promise<void> => {
      const end = now + ms;
      while (now < end) {
        now = Math.min(end, now + MINUTE);
        for (const [name, kept] of storage) {
          if (kept.alarm != null && kept.alarm <= now) {
            kept.alarm = null;
            await owner(name).hold.alarm();
          }
        }
      }
    },
  };
}

/** Lets the pending promises of the owners go on. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

const SITE: SiteRun = {
  site: "site",
  videos: ["intro"],
  script: { videos: [], cues: [] },
};
const final: PipelineFile = {
  kind: "build",
  times: [],
  phases: [],
  outcome: {
    _tag: "passed",
    results: {
      site: { site: "site", videos: ["intro"], script: { videos: [], cues: [] } },
      narration: { narrators: {}, preparedVoices: [] },
    },
  },
};
const passed = (): Promise<SiteRun> => Promise.resolve(SITE);

/** One slot, ten builds an hour, and no instance that stops. */
const BASE = { buildsAtOnce: 1, perHour: 10, stopAt: null };

test("a push whose event never comes ends stopped after 2 minutes, and Retry builds it", async () => {
  const app = install(BASE);
  const first = idOf("a", 1);
  // The git proxy accepted the push; the push event never reaches the Workflow.
  await app.owner(first).accept(inputOf("a"), isoTime(NOW));
  expect(await app.row(first)).toMatchObject({ state: "accepted" });
  await app.wait(ACCEPTED_MS);
  expect(await app.row(first)).toMatchObject({ state: "accepted" });
  await app.wait(MINUTE);
  expect(await app.row(first)).toMatchObject({
    state: "stopped",
    error: "the build did not start: no push event came in 2 minutes. Retry the pipeline.",
  });
  expect(app.storage.get(first)).toEqual({ hold: null, alarm: null });

  // Retry: the next pipeline of the commit, started and run in the same call.
  const second = idOf("a", 2);
  const retry = app.owner(second);
  expect(await retry.start(inputOf("a"), 2)).toBe(true);
  await retry.run(app.build(second, passed()), passNarration);
  expect(await app.row(second)).toMatchObject({ state: "passed", site: "site" });
  expect(app.storage.get(second)).toEqual({ hold: null, alarm: null });

  // The push event comes late: it does nothing.
  await app.owner(first).accept(inputOf("a"), isoTime(NOW));
  await app.owner(first).run(app.build(first, passed()), passNarration);
  expect(await app.row(first)).toMatchObject({ state: "stopped" });
  expect(app.r2.get(pipelineFileKey(first))?.outcome).toMatchObject({ _tag: "stopped" });
});

test("two push events build one time, and two Retries at once make one pipeline", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  let builds = 0;
  const work = async (row: PipelineRecord): Promise<Ran> => {
    builds += 1;
    return await app.build(id, passed())(row);
  };
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  await Promise.all([
    app.owner(id).run(work, passNarration),
    app.owner(id).accept(inputOf("a"), "late"),
    app.owner(id).run(work, passNarration),
  ]);
  expect(builds).toBe(1);
  expect(await app.row(id)).toMatchObject({ state: "passed" });

  const retry = app.owner(idOf("a", 2));
  const answers = await Promise.all([retry.start(inputOf("a"), 2), retry.start(inputOf("a"), 2)]);
  expect(answers.filter(Boolean)).toEqual([true]);
});

test("a pipeline waits queued for a slot, and never more than buildsAtOnce run", async () => {
  const app = install({ ...BASE, buildsAtOnce: 2 });
  const commits = ["a", "b", "c", "d", "e"];
  const done = new Map(commits.map((commit) => [commit, Promise.withResolvers<SiteRun>()]));
  const runs = commits.map(async (commit) => {
    const id = idOf(commit, 1);
    await app.owner(id).accept(inputOf(commit), isoTime(NOW));
    const end = done.get(commit);
    if (end == null) throw new Error("no end");
    await app.owner(id).run(app.build(id, end.promise), passNarration);
  });
  await settle();
  const states = async (): Promise<string[]> =>
    await Promise.all(commits.map(async (commit) => (await app.row(idOf(commit, 1)))?.state ?? ""));
  expect(await states()).toEqual(["running", "running", "queued", "queued", "queued"]);
  for (const commit of commits) {
    done.get(commit)?.resolve(SITE);
    await settle();
    expect((await states()).filter((state) => state === "running").length).toBeLessThanOrEqual(2);
  }
  await Promise.all(runs);
  expect(await states()).toEqual(["passed", "passed", "passed", "passed", "passed"]);
  expect(app.mostContainers()).toBe(2);
  expect(app.slots.activeKeys()).toEqual([]);
});

test("a queued pipeline stops after 60 minutes and leaves the queue of the gate", async () => {
  const app = install(BASE);
  // Another build has the one slot.
  await app.slots.acquire("other");
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  const run = app.owner(id).run(app.build(id, passed()), passNarration);
  await settle();
  expect((await app.row(id))?.state).toBe("queued");
  // The live run keeps its hold until the deadline.
  await app.wait(QUEUED_MS - MINUTE);
  expect((await app.row(id))?.state).toBe("queued");
  await app.wait(2 * MINUTE);
  await run;
  expect(await app.row(id)).toMatchObject({
    state: "stopped",
    error: "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the pipeline.",
  });
  expect(app.slots.activeKeys()).toEqual(["other"]);
  expect(app.containers.size).toBe(0);
});

test("a running pipeline stops after 60 minutes, and its run that ends late changes nothing", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  const late = Promise.withResolvers<SiteRun>();
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  const run = app.owner(id).run(app.build(id, late.promise), passNarration);
  await settle();
  expect((await app.row(id))?.state).toBe("running");
  await app.wait(RUNNING_MS - MINUTE);
  expect((await app.row(id))?.state).toBe("running");
  await app.wait(2 * MINUTE);
  expect(await app.row(id)).toMatchObject({
    state: "stopped",
    error: "the build stopped: it ran for more than 60 minutes. Retry the pipeline.",
  });
  expect(app.containers.size).toBe(0);
  expect(app.slots.activeKeys()).toEqual([]);
  // The deadline ended the hold: the run in the instance may start no Container.
  expect(app.owner(id).hold.ended()).toBe(true);
  late.resolve(SITE);
  await run;
  expect(await app.row(id)).toMatchObject({ state: "stopped", site: null });
  expect(app.r2.get(pipelineFileKey(id))?.outcome).toMatchObject({ _tag: "stopped" });
});

test("recovery restores the missing snapshot even when the final result already exists", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  app.r2.set(pipelineFileKey(id), final);
  app.snapshots.set(id + "/site", "saved");
  await app.wait(ACCEPTED_MS + MINUTE);
  expect(await app.row(id)).toMatchObject({ state: "passed", site: "site" });
  expect(app.snapshots.get(id)).toBe("saved");
});

test("recovery stops with a site retry when neither snapshot exists", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  app.r2.set(pipelineFileKey(id), final);
  await app.wait(ACCEPTED_MS + MINUTE);
  expect(await app.row(id)).toMatchObject({
    state: "stopped",
    error: "the site snapshot is missing: retry from site",
  });
  expect(app.slots.activeKeys()).toEqual([]);
});

test("buildsPerPersonPerHour refuses the pipeline with its message, and the hold ends", async () => {
  const app = install({ ...BASE, perHour: 1 });
  for (const commit of ["a", "b"]) {
    await app.owner(idOf(commit, 1)).accept(inputOf(commit), isoTime(NOW));
    await app.owner(idOf(commit, 1)).run(app.build(idOf(commit, 1), passed()), passNarration);
  }
  expect((await app.row(idOf("a", 1)))?.state).toBe("passed");
  expect(await app.row(idOf("b", 1))).toMatchObject({ state: "refused", queued_at: null });
  expect(app.r2.get(pipelineFileKey(idOf("b", 1)))?.outcome).toMatchObject({ _tag: "refused" });
  expect(app.storage.get(idOf("b", 1))).toEqual({ hold: null, alarm: null });
});

test("an alarm that throws leaves the next alarm, and the next alarm ends the pipeline", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  await app.wait(ACCEPTED_MS);
  // R2 fails one time: the end of the hold throws.
  const write = app.r2.set.bind(app.r2);
  let fail = true;
  app.r2.set = (key, value) => {
    if (fail) {
      fail = false;
      throw new Error("R2 is down");
    }
    return write(key, value);
  };
  await expect(app.wait(MINUTE)).rejects.toThrow("R2 is down");
  expect(app.storage.get(id)?.alarm).not.toBeNull();
  expect((await app.row(id))?.state).toBe("accepted");
  await app.wait(MINUTE);
  expect((await app.row(id))?.state).toBe("stopped");
});

/** The push of the commit a, and its build. */
async function pushAndBuild(app: ReturnType<typeof install>, id: string): Promise<void> {
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  await app.owner(id).run(app.build(id, passed()), passNarration);
}

test("an instance that stops at any step leaves no pipeline that is not ended, and no slot or Container", async () => {
  // Count the I/O calls of one whole build, then stop the instance at each of them.
  const whole = install(BASE);
  const id = idOf("a", 1);
  await whole.owner(id).accept(inputOf("a"), isoTime(NOW));
  await whole.owner(id).run(whole.build(id, passed()), passNarration);
  expect((await whole.row(id))?.state).toBe("passed");
  const total = whole.calls();

  for (let stopAt = 1; stopAt <= total; stopAt += 1) {
    const app = install({ ...BASE, stopAt });
    void pushAndBuild(app, id);
    await settle();
    // A deploy: a new instance of the Pipeline gets the alarms.
    app.restart(id);
    await app.wait(ACCEPTED_MS + MINUTE);
    const where = `stopped at call ${String(stopAt)} of ${String(total)}`;
    // No row (it stopped before the row), or an ended row whose R2 result agrees; no hold, alarm,
    // slot or Container.
    const state = (await app.row(id))?.state;
    expect({
      where,
      snapshot: state === "passed" ? app.snapshots.get(id) : "site snapshot",
      recovered: app.r2.get(stepFileKey(id, "narration"))?.outcome._tag !== "passed" || state === "passed",
      ended: state == null || state === "passed" || state === "stopped",
      result: state === "passed" ? app.r2.get(pipelineFileKey(id))?.outcome : final.outcome,
      storage: app.storage.get(id),
      slots: app.slots.activeKeys(),
      containers: app.containers.size,
    }).toEqual({
      where,
      snapshot: "site snapshot",
      recovered: true,
      ended: true,
      result: final.outcome,
      storage: { hold: null, alarm: null },
      slots: [],
      containers: 0,
    });
  }
});

test("site and narration have separate deadlines, and keep one slot and one Container until both pass", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  const site = Promise.withResolvers<SiteRun>();
  const speech = Promise.withResolvers<StepOutcome<"narration">>();
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  const run = app.owner(id).run(app.build(id, site.promise), async (input) => {
    expect(input).toMatchObject(SITE);
    return await speech.promise;
  });
  await settle();
  await app.wait(RUNNING_MS - MINUTE);
  site.resolve(SITE);
  await settle();
  expect(await app.stages(id)).toMatchObject([
    { step: "site", state: "passed" },
    { step: "narration", state: "running" },
  ]);
  expect(app.r2.get(stepFileKey(id, "site"))).toMatchObject({
    step: "site",
    outcome: { _tag: "passed", result: { site: "site" } },
  });
  expect(app.r2.has(pipelineFileKey(id))).toBe(false);
  await app.wait(RUNNING_MS - MINUTE);
  expect(app.slots.activeKeys()).toEqual([id]);
  expect([...app.containers]).toEqual([id]);
  expect(await app.row(id)).toMatchObject({ state: "running", site: null });
  speech.resolve(PASSED);
  await run;
  expect(await app.row(id)).toMatchObject({ state: "passed", site: "site" });
  expect(app.started()).toBe(1);
  expect(app.containers.size).toBe(0);
  expect(app.slots.activeKeys()).toEqual([]);
});

test("a failed narration leaves a reusable site and no links until the retry passes", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), isoTime(NOW));
  await app.owner(id).run(app.build(id, passed()), async () => ({ _tag: "failed", error: "provider failed" }));
  expect(await app.row(id)).toMatchObject({ state: "failed", site: null, step: "narration", error: "provider failed" });
  expect(await app.stages(id)).toMatchObject([{ state: "passed" }, { state: "failed", error: "provider failed" }]);
  const next = idOf("a", 2);
  await app.owner(next).start(inputOf("a"), 2);
  await app.owner(next).run(
    async () => {
      const built = app.r2.get(stepFileKey(id, "site"));
      if (built == null || !("step" in built) || built.step !== "site" || built.outcome._tag !== "passed")
        throw new Error("no site");
      return {
        built: built.outcome.result,
        snapshot: app.snapshots.get(id + "/site"),
      };
    },
    passNarration,
    id,
  );
  expect(await app.stages(next)).toMatchObject([
    { state: "passed", copied_from: id },
    { state: "passed", copied_from: null },
  ]);
  expect(await app.row(next)).toMatchObject({ state: "passed", site: "site" });
  expect(app.r2.get(stepFileKey(next, "site"))).toMatchObject({ copiedFrom: id, ms: null });
  expect(app.r2.get(pipelineFileKey(next))).toMatchObject({ outcome: final.outcome, times: [{ step: "narration" }] });
  expect(app.snapshots.get(next + "/site")).toBe("site snapshot");
  expect(app.snapshots.get(next)).toBe("site snapshot");
  expect(app.snapshots.has(id)).toBe(false);
  expect(app.r2.get(pipelineFileKey(id))?.outcome).toMatchObject({ _tag: "failed" });
});
