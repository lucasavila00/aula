import { describe, expect, test } from "vitest";

import { fillScreen, type LockWindow, TURN_TEXT } from "./fill-screen.ts";

/** A window of `width` by `height`, whose screen has the lock `lock` (undefined: no method). The
 * calls of the lock and the toasts go to the returned lists. */
function fake(width: number, height: number, lock: "locks" | "refuses" | undefined) {
  const calls: string[] = [];
  const toasts: string[] = [];
  const window: LockWindow = {
    innerWidth: width,
    innerHeight: height,
    screen: {
      orientation:
        lock === undefined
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
  return { window, calls, toasts, toast: (text: string) => toasts.push(text) };
}

describe("the orientation lock of full screen", () => {
  test("in portrait it asks for landscape, with no toast when the browser locks", async () => {
    const { window, calls, toasts, toast } = fake(360, 740, "locks");
    await fillScreen(window, toast);
    expect(calls).toEqual(["landscape"]);
    expect(toasts).toEqual([]);
  });

  test("in landscape it asks for no lock", async () => {
    const { window, calls, toasts, toast } = fake(740, 360, "locks");
    await fillScreen(window, toast);
    expect(calls).toEqual([]);
    expect(toasts).toEqual([]);
  });

  test("a refusal shows the toast", async () => {
    const { window, calls, toasts, toast } = fake(360, 740, "refuses");
    await fillScreen(window, toast);
    expect(calls).toEqual(["landscape"]);
    expect(toasts).toEqual([TURN_TEXT]);
  });

  test("a missing method shows the toast", async () => {
    const { window, toasts, toast } = fake(360, 740, undefined);
    await fillScreen(window, toast);
    expect(toasts).toEqual([TURN_TEXT]);
  });
});
