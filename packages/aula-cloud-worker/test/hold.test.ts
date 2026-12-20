// The hold of a pipeline (hold.ts): what the alarm of a Pipeline does with it. pipeline.test.ts runs the holds of
// whole pipelines; these are the cases of the hold alone.

import { expect, test } from "vitest";

import { Hold, type HoldCause, type HoldState, type HoldStore } from "../src/hold.ts";
import { NOW } from "./capabilities.ts";

/** A plain fake of the storage of one Pipeline Durable Object, which outlives each of its instances. */
function memoryStore(): HoldStore & { hold: HoldState | null | undefined; alarm: boolean } {
  const store: HoldStore & { hold: HoldState | null | undefined; alarm: boolean } = {
    hold: null,
    alarm: false,
    read: async () => store.hold,
    write: async (hold) => {
      store.hold = hold;
      store.alarm = true;
    },
    clear: async () => {
      store.hold = null;
      store.alarm = false;
    },
    wake: async () => {
      store.alarm = true;
    },
  };
  return store;
}

/** A hold of `store` whose ends are in `ended`. */
function holdOf(store: HoldStore, ended: [string, HoldCause | "free"][]): Hold {
  return new Hold(
    store,
    {
      stopPipeline: async (pipeline, cause) => {
        ended.push([pipeline, cause]);
      },
      free: async () => {
        ended.push(["", "free"]);
      },
    },
    () => NOW,
  );
}

test("an alarm with no hold deletes the alarm", async () => {
  const store = memoryStore();
  store.alarm = true;
  await holdOf(store, []).alarm();
  expect(store).toMatchObject({ hold: null, alarm: false });
});

test("a publish that stopped before its pipeline existed frees its slot, and a new publish ends its hold first", async () => {
  const store = memoryStore();
  const ended: [string, HoldCause | "free"][] = [];
  const hold = holdOf(store, ended);
  await hold.set({ pipeline: "", until: NOW + 60_000, taken: true });
  await expect(
    hold.run(async () => {
      throw new Error("the gate stopped");
    }),
  ).rejects.toThrow("the gate stopped");
  expect(store.hold).toEqual({ pipeline: "", until: NOW + 60_000, taken: true });
  await hold.endLeft();
  // No pipeline to stop: only the slot and the Container.
  expect(ended).toEqual([["", "free"]]);
  expect(store).toMatchObject({ hold: null, alarm: false });
});
