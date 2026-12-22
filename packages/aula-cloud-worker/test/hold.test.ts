// The hold of a build (hold.ts): what the alarm of a Builder does with it. build-owner.test.ts runs the holds of
// whole builds; these are the cases of the hold alone.

import { expect, test } from "vitest";

import { Hold, type HoldCause, type HoldState, type HoldStore } from "../src/hold.ts";
import { NOW } from "./capabilities.ts";

/** A plain fake of the storage of one Builder Durable Object, which outlives each of its instances. */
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
function holdOf(store: HoldStore, ended: (HoldCause | "free")[]): Hold {
  return new Hold(
    store,
    {
      stopBuild: async (cause) => {
        ended.push(cause);
      },
      free: async () => {
        ended.push("free");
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
