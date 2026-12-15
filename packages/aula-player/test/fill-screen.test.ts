import { describe, expect, test } from "vitest";

import { fillScreen, type LockWindow } from "../src/fill-screen.ts";

/** A window of `width` by `height`, whose screen has the lock `lock` (undefined: no method). The
 * calls of the lock go to the returned list. */
function fake(width: number, height: number, lock: "locks" | "refuses" | undefined | null) {
  const calls: string[] = [];
  const window: LockWindow = {
    innerWidth: width,
    innerHeight: height,
    screen: {
      orientation:
        lock == null
          ? { type: "portrait-primary" }
          : {
              type: "portrait-primary",
              lock: (orientation) => {
                calls.push(orientation);
                return lock === "locks" ? Promise.resolve() : Promise.reject(new Error("refused"));
              },
            },
    },
  };
  return { window, calls };
}

describe("the orientation lock of full screen", () => {
  test("in portrait it asks for landscape; the lock occurs", async () => {
    const { window, calls } = fake(360, 740, "locks");
    expect(await fillScreen(window)).toBe(false);
    expect(calls).toEqual(["landscape"]);
  });

  test("in landscape it asks for no lock", async () => {
    const { window, calls } = fake(740, 360, "locks");
    expect(await fillScreen(window)).toBe(false);
    expect(calls).toEqual([]);
  });

  test("a refusal: the lock did not occur", async () => {
    const { window, calls } = fake(360, 740, "refuses");
    expect(await fillScreen(window)).toBe(true);
    expect(calls).toEqual(["landscape"]);
  });

  test("a missing method: the lock did not occur", async () => {
    const { window } = fake(360, 740, undefined);
    expect(await fillScreen(window)).toBe(true);
  });
});
