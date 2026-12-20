// The hold of a job's slot (hold.ts): the slot of a job whose Durable Object stopped is free
// again, and a live job keeps its slot.

import { expect, test } from "vitest";

import { Hold, type HoldEnd, type HoldStore } from "../src/hold.ts";
import { Slots } from "../src/slots.ts";

/** A plain fake of the storage of one Job Durable Object, which outlives each of its instances. */
function memoryStore(): HoldStore & { job: string | null | undefined; alarm: boolean } {
  const store: HoldStore & { job: string | null | undefined; alarm: boolean } = {
    job: null,
    alarm: false,
    read: async () => store.job,
    write: async (job: string) => {
      store.job = job;
    },
    clear: async () => {
      store.job = null;
      store.alarm = false;
    },
    wake: async () => {
      store.alarm = true;
    },
  };
  return store;
}

/** The end of a dead hold of the job `key`: its job stops, and its slot of `slots` is free. */
function endOf(slots: Slots, key: string): HoldEnd & { stopped: string[] } {
  const stopped: string[] = [];
  return {
    stopped,
    stopJob: async (job) => {
      stopped.push(job);
    },
    free: async () => {
      slots.release(key);
    },
  };
}

test("the slot of a job whose Durable Object stopped is free again, and its job stops", async () => {
  const slots = new Slots(1, []);
  const store = memoryStore();
  const first = new Hold(store, endOf(slots, "a"));
  // The job a takes the only slot, then its instance stops (a deploy): its work never ends.
  void first.run("a", async () => {
    await slots.acquire("a");
    await new Promise<never>(() => {});
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(slots.activeKeys()).toEqual(["a"]);
  expect(store).toMatchObject({ job: "a", alarm: true });

  // The next instance of the Durable Object gets the alarm.
  const end = endOf(slots, "a");
  await new Hold(store, end).alarm();
  expect(end.stopped).toEqual(["a"]);
  expect(slots.activeKeys()).toEqual([]);
  expect(store).toMatchObject({ job: null, alarm: false });
  await slots.acquire("b");
  expect(slots.activeKeys()).toEqual(["b"]);
});

test("a live job keeps its slot at each alarm, so no more than buildsAtOnce builds run", async () => {
  const slots = new Slots(1, []);
  const store = memoryStore();
  const end = endOf(slots, "a");
  const hold = new Hold(store, end);
  const done = Promise.withResolvers<void>();
  const running = hold.run("a", async () => {
    await slots.acquire("a");
    await done.promise;
    slots.release("a");
    return "passed";
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  store.alarm = false;
  await hold.alarm();
  expect(end.stopped).toEqual([]);
  expect(slots.activeKeys()).toEqual(["a"]);
  expect(store).toMatchObject({ job: "a", alarm: true });

  const order: string[] = [];
  const b = slots.acquire("b").then(() => order.push("b"));
  await Promise.resolve();
  expect(order).toEqual([]);
  done.resolve();
  expect(await running).toBe("passed");
  await b;
  expect(slots.activeKeys()).toEqual(["b"]);
  expect(store).toMatchObject({ job: null, alarm: false });
});

test("a job that threw is stopped by the next alarm, and a new run ends a dead hold first", async () => {
  const slots = new Slots(1, []);
  const store = memoryStore();
  const end = endOf(slots, "publish");
  const hold = new Hold(store, end);
  // A publish has no job until its merge makes one.
  await expect(
    hold.run(null, async () => {
      await hold.setJob("made");
      throw new Error("the gate stopped");
    }),
  ).rejects.toThrow("the gate stopped");
  expect(store).toMatchObject({ job: "made", alarm: true });
  // The next run of the same Durable Object ends the dead hold before it holds a slot.
  await hold.run(null, async () => {
    expect(end.stopped).toEqual(["made"]);
  });
  expect(store).toMatchObject({ job: null, alarm: false });
  // An alarm with no hold does nothing.
  await hold.alarm();
  expect(end.stopped).toEqual(["made"]);
});
