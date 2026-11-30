import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { ClockCapability, WatchCapability } from "../capabilities.ts";
import { QUIET, watcher, type Changes } from "./reload.ts";

const noop = (): void => undefined;

/** Lets pending promise callbacks run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A clock whose timeouts fire when the test calls `pass()`, and a watcher that the test drives
 * with `touch(file)`. */
function setup() {
  let timers: { seconds: number; controller: AbortController }[] = [];
  const folders: string[] = [];
  const closed: string[] = [];
  let listener: ((file: string | null) => void) | null = null;
  const capabilities = Capabilities.create<ClockCapability | WatchCapability>({
    clock: {
      now: () => 0,
      timeout: (seconds) => {
        const controller = new AbortController();
        timers.push({ seconds, controller });
        return controller.signal;
      },
    },
    watch: (folder, changed) => {
      folders.push(folder);
      listener = changed;
      return { close: () => closed.push(folder) };
    },
  });
  const reloads: Changes[] = [];
  let finish = noop;
  const files = watcher(capabilities, (changes) => {
    reloads.push(changes);
    return new Promise((resolve) => (finish = resolve));
  });
  return {
    files,
    reloads,
    folders,
    closed,
    timers: () => timers,
    touch: (file: string | null) => listener?.(file),
    /** The quiet time passes. */
    pass: () => {
      const due = timers;
      timers = [];
      for (const { controller } of due) controller.abort();
    },
    /** The running reload ends. */
    finish: async () => {
      finish();
      await settle();
    },
  };
}

describe("lonim web reloads", () => {
  test("a burst of changes gives one reload after the quiet time", () => {
    const { files, reloads, folders, touch, pass, timers } = setup();
    files.follow(["/w/videos"]);
    expect(folders).toEqual(["/w/videos"]);
    touch("/w/videos/b.ts");
    touch("/w/videos/a.ts");
    touch("/w/videos/a.ts");
    expect(reloads).toEqual([]);
    expect(timers().map((timer) => timer.seconds)).toEqual([QUIET, QUIET, QUIET]);
    pass();
    expect(reloads).toEqual([["/w/videos/a.ts", "/w/videos/b.ts"]]);
  });

  test("changes during a reload give one more reload after it", async () => {
    const { files, reloads, touch, pass, finish } = setup();
    files.follow(["/w"]);
    touch("/w/a.ts");
    pass();
    touch("/w/b.ts");
    touch(null);
    pass();
    expect(reloads).toEqual([["/w/a.ts"]]);
    await finish();
    // The system did not name one file: any file may have changed.
    expect(reloads).toEqual([["/w/a.ts"], null]);
    await finish();
    expect(reloads).toHaveLength(2);
  });

  test("following other folders closes the watches of the old ones", () => {
    const { files, folders, closed } = setup();
    files.follow(["/w/a", "/w/b"]);
    files.follow(["/w/b", "/w/c"]);
    files.close();
    expect(folders).toEqual(["/w/a", "/w/b", "/w/c"]);
    expect(closed).toEqual(["/w/a", "/w/b", "/w/c"]);
  });
});
