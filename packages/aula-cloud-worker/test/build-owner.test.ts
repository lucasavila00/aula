// The state machine of a build (build-owner.ts, ADR 39): each build that is not ended has one owner, its Builder,
// and one deadline. The tests run the owners of a whole install on fakes: D1 (SQLite), R2, the
// gate, the storage and the alarm of each Builder, and its Container. An instance that stops (a deploy,
// a crash) is an owner whose calls never return; its storage stays for the next instance.

import { expect, test } from "vitest";

import { isoTime } from "../src/capabilities.ts";
import type { HoldState } from "../src/hold.ts";
import { ACCEPTED_MS, buildOwner, type BuildOwner, QUEUED_MS, RUNNING_MS } from "../src/build-owner.ts";
import { type BuildInput, buildOf, type BuildRecord } from "../src/records.ts";
import type { BuildResult } from "../src/results.ts";
import { Slots } from "../src/slots.ts";
import { bindingsOf, NOW } from "./capabilities.ts";
import { memoryD1 } from "./d1.ts";

const MINUTE = 60_000;
const inputOf = (commit: string): BuildInput => ({
  repository: "finance",
  branch: "ana/intro",
  commit,
  pushedBy: "ana@example.com",
});
const idOf = (commit: string, n: number): string => `finance@${commit}/${String(n)}`;

/** The storage of one Builder Durable Object: its hold and its alarm. */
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
  const r2 = new Map<string, BuildResult>();
  const slots = new Slots(options.buildsAtOnce, []);
  const storage = new Map<string, Storage>();
  const containers = new Set<string>();
  const owners = new Map<string, BuildOwner>();

  /** A new instance of the Builder `name`: the alarm goes to it from now on, and no call stops. */
  const restart = (name: string): void => {
    stopping = false;
    instance(name);
  };
  const instance = (name: string): BuildOwner => {
    const kept = storage.get(name) ?? { hold: null, alarm: null };
    storage.set(name, kept);
    const owner = buildOwner(capabilities, {
      name,
      results: {
        read: async (id) => {
          await step();
          return r2.get(id);
        },
        write: async (id, result) => {
          await step();
          const stored = r2.get(id);
          if (stored != null) return stored;
          r2.set(id, result);
          return result;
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
  const owner = (name: string): BuildOwner => owners.get(name) ?? instance(name);

  /** The work of a build: it starts the Container of its Builder and waits for `done`. */
  const build =
    (name: string, done: Promise<BuildResult>) =>
    async (_row: BuildRecord): Promise<BuildResult> => {
      await step();
      containers.add(name);
      return await done;
    };

  return {
    db,
    r2,
    slots,
    storage,
    containers,
    owner,
    restart,
    build,
    calls: () => calls,
    row: async (id: string) => await buildOf(capabilities, id),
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

const PASSED: BuildResult = {
  state: "passed",
  site: "site",
  videos: ["intro"],
  narrators: {},
  preparedVoices: [],
  snapshot: { aula: "1.2.3", videos: [] },
  steps: [],
};
const passed = (): Promise<BuildResult> => Promise.resolve(PASSED);

/** One slot, ten builds an hour, and no instance that stops. */
const BASE = { buildsAtOnce: 1, perHour: 10, stopAt: null };

test("a push whose event never comes ends stopped after 2 minutes, and Retry builds it", async () => {
  const app = install(BASE);
  const first = idOf("a", 1);
  // The git proxy accepted the push; the push event never reaches the Workflow.
  await app.owner(first).accept(inputOf("a"), 1, isoTime(NOW));
  expect(await app.row(first)).toMatchObject({ state: "accepted" });
  await app.wait(ACCEPTED_MS);
  expect(await app.row(first)).toMatchObject({ state: "accepted" });
  await app.wait(MINUTE);
  expect(await app.row(first)).toMatchObject({
    state: "stopped",
    error: "the build did not start: no push event came in 2 minutes. Retry the build.",
  });
  expect(app.storage.get(first)).toEqual({ hold: null, alarm: null });

  // Retry: the next build of the commit, started and run in the same call.
  const second = idOf("a", 2);
  const retry = app.owner(second);
  expect(await retry.accept(inputOf("a"), 2, isoTime(NOW))).toBe(true);
  await retry.run(app.build(second, passed()));
  expect(await app.row(second)).toMatchObject({ state: "passed", site: "site" });
  expect(app.storage.get(second)).toEqual({ hold: null, alarm: null });

  // The push event comes late: it does nothing.
  await app.owner(first).accept(inputOf("a"), 1, isoTime(NOW));
  await app.owner(first).run(app.build(first, passed()));
  expect(await app.row(first)).toMatchObject({ state: "stopped" });
  expect(app.r2.get(first)).toMatchObject({ state: "stopped" });
});

test("two push events build one time, and two Retries at once make one build", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  let builds = 0;
  const work = async (row: BuildRecord): Promise<BuildResult> => {
    builds += 1;
    return await app.build(id, passed())(row);
  };
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  await Promise.all([app.owner(id).run(work), app.owner(id).accept(inputOf("a"), 1, "late"), app.owner(id).run(work)]);
  expect(builds).toBe(1);
  expect(await app.row(id)).toMatchObject({ state: "passed" });

  const retry = app.owner(idOf("a", 2));
  const answers = await Promise.all([
    retry.accept(inputOf("a"), 2, isoTime(NOW)),
    retry.accept(inputOf("a"), 2, isoTime(NOW)),
  ]);
  expect(answers.filter(Boolean)).toEqual([true]);
});

test("a build waits queued for a slot, and never more than buildsAtOnce run", async () => {
  const app = install({ ...BASE, buildsAtOnce: 2 });
  const commits = ["a", "b", "c", "d", "e"];
  const done = new Map(commits.map((commit) => [commit, Promise.withResolvers<BuildResult>()]));
  const runs = commits.map(async (commit) => {
    const id = idOf(commit, 1);
    await app.owner(id).accept(inputOf(commit), 1, isoTime(NOW));
    const end = done.get(commit);
    if (end == null) throw new Error("no end");
    await app.owner(id).run(app.build(id, end.promise));
  });
  await settle();
  const states = async (): Promise<string[]> =>
    await Promise.all(commits.map(async (commit) => (await app.row(idOf(commit, 1)))?.state ?? ""));
  expect(await states()).toEqual(["running", "running", "queued", "queued", "queued"]);
  for (const commit of commits) {
    done.get(commit)?.resolve(PASSED);
    await settle();
    expect((await states()).filter((state) => state === "running").length).toBeLessThanOrEqual(2);
  }
  await Promise.all(runs);
  expect(await states()).toEqual(["passed", "passed", "passed", "passed", "passed"]);
  expect(app.slots.activeKeys()).toEqual([]);
});

test("a queued build stops after 60 minutes and leaves the queue of the gate", async () => {
  const app = install(BASE);
  // Another build has the one slot.
  await app.slots.acquire("other");
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  const run = app.owner(id).run(app.build(id, passed()));
  await settle();
  expect((await app.row(id))?.state).toBe("queued");
  // The live run keeps its hold until the deadline.
  await app.wait(QUEUED_MS - MINUTE);
  expect((await app.row(id))?.state).toBe("queued");
  await app.wait(2 * MINUTE);
  await run;
  expect(await app.row(id)).toMatchObject({
    state: "stopped",
    error: "the build did not start: it waited 60 minutes for a free slot (buildsAtOnce). Retry the build.",
  });
  expect(app.slots.activeKeys()).toEqual(["other"]);
  expect(app.containers.size).toBe(0);
});

test("a running build stops after 60 minutes, and its run that ends late changes nothing", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  const late = Promise.withResolvers<BuildResult>();
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  const run = app.owner(id).run(app.build(id, late.promise));
  await settle();
  expect((await app.row(id))?.state).toBe("running");
  await app.wait(RUNNING_MS - MINUTE);
  expect((await app.row(id))?.state).toBe("running");
  await app.wait(2 * MINUTE);
  expect(await app.row(id)).toMatchObject({
    state: "stopped",
    error: "the build stopped: it ran for more than 60 minutes. Retry the build.",
  });
  expect(app.containers.size).toBe(0);
  expect(app.slots.activeKeys()).toEqual([]);
  // The deadline ended the hold: the run in the instance may start no Container.
  expect(app.owner(id).hold.ended()).toBe(true);
  late.resolve(PASSED);
  await run;
  expect(await app.row(id)).toMatchObject({ state: "stopped", site: null });
  expect(app.r2.get(id)).toMatchObject({ state: "stopped" });
});

test("an alarm that finds the result of a build in R2 ends the row with it", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  app.r2.set(id, PASSED);
  await app.wait(ACCEPTED_MS + MINUTE);
  expect(await app.row(id)).toMatchObject({ state: "passed", site: "site" });
});

test("the row and the slot of a build are final before its Container stops", async () => {
  const app = install(BASE);
  const [first, second] = [idOf("a", 1), idOf("b", 1)];
  await app.slots.acquire(first);
  await app.owner(second).accept(inputOf("b"), 1, isoTime(NOW));
  const next = app.owner(second).run(app.build(second, passed()));
  await app.owner(first).accept(inputOf("a"), 1, isoTime(NOW));
  const seen: unknown[] = [];
  const stop = app.containers.delete.bind(app.containers);
  app.containers.delete = (name) => {
    if (name === first) seen.push(app.slots.activeKeys().includes(first));
    return stop(name);
  };
  await app.owner(first).run(app.build(first, passed()));
  await next;
  expect(seen).toEqual([false]);
  expect(app.containers.size).toBe(0);
});

test("buildsPerPersonPerHour refuses the build with its message, and the hold ends", async () => {
  const app = install({ ...BASE, perHour: 1 });
  for (const commit of ["a", "b"]) {
    await app.owner(idOf(commit, 1)).accept(inputOf(commit), 1, isoTime(NOW));
    await app.owner(idOf(commit, 1)).run(app.build(idOf(commit, 1), passed()));
  }
  expect((await app.row(idOf("a", 1)))?.state).toBe("passed");
  expect(await app.row(idOf("b", 1))).toMatchObject({ state: "refused", queued_at: null });
  expect(app.r2.get(idOf("b", 1))).toMatchObject({ state: "refused" });
  expect(app.storage.get(idOf("b", 1))).toEqual({ hold: null, alarm: null });
});

test("an alarm that throws leaves the next alarm, and the next alarm ends the build", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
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
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  await app.owner(id).run(app.build(id, passed()));
}

test("an instance that stops at any step leaves no build that is not ended, and no slot or Container", async () => {
  // Count the I/O calls of one whole build, then stop the instance at each of them.
  const whole = install(BASE);
  const id = idOf("a", 1);
  await whole.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  await whole.owner(id).run(whole.build(id, passed()));
  expect((await whole.row(id))?.state).toBe("passed");
  const total = whole.calls();

  for (let stopAt = 1; stopAt <= total; stopAt += 1) {
    const app = install({ ...BASE, stopAt });
    void pushAndBuild(app, id);
    await settle();
    // A deploy: a new instance of the Builder gets the alarms.
    app.restart(id);
    await app.wait(ACCEPTED_MS + MINUTE);
    const where = `stopped at call ${String(stopAt)} of ${String(total)}`;
    // No row (it stopped before the row), or an ended row whose R2 result agrees; no hold, alarm,
    // slot or Container.
    const state = (await app.row(id))?.state;
    expect({
      where,
      ended: state == null || state === "passed" || state === "stopped",
      result: app.r2.get(id)?.state,
      storage: app.storage.get(id),
      slots: app.slots.activeKeys(),
      containers: app.containers.size,
    }).toEqual({
      where,
      ended: true,
      result: state,
      storage: { hold: null, alarm: null },
      slots: [],
      containers: 0,
    });
  }
});

test("a failed build gives no link, and its Retry builds the commit from the start", async () => {
  const app = install(BASE);
  const id = idOf("a", 1);
  await app.owner(id).accept(inputOf("a"), 1, isoTime(NOW));
  const failed: BuildResult = { state: "failed", errors: "aula narrate failed:\nno voice", steps: [] };
  await app.owner(id).run(app.build(id, Promise.resolve(failed)));
  expect(await app.row(id)).toMatchObject({ state: "failed", site: null, error: "aula narrate failed:" });
  const next = idOf("a", 2);
  expect(await app.owner(next).accept(inputOf("a"), 2, isoTime(NOW))).toBe(true);
  await app.owner(next).run(app.build(next, passed()));
  expect(await app.row(next)).toMatchObject({ state: "passed", site: "site" });
  expect(app.r2.get(id)).toEqual(failed);
});
