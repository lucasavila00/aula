import type { ClockCapability } from "aula-engine/capability";
import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { WatchCapability } from "../../src/capabilities.ts";
import { QUIET, watcher } from "../../src/dev/reload.ts";
import { stillClock } from "../fixtures/clock.ts";

/** A clock whose timers fire when the test calls `pass()`, and a watcher that the test drives
 * with `touch()`. */
function setup() {
  let timers: { seconds: number; fire: () => void }[] = [];
  const folders: string[] = [];
  const closed: string[] = [];
  let listener: ((path: string) => void) | null | undefined = null;
  const capabilities = Capabilities.create<ClockCapability | WatchCapability>({
    clock: {
      ...stillClock,
      after: (seconds, then) => {
        const timer = { seconds, fire: then };
        timers.push(timer);
        return { [Symbol.dispose]: () => void (timers = timers.filter((one) => one !== timer)) };
      },
      pause: () => Promise.resolve(),
    },
    watch: (folder, changed) => {
      folders.push(folder);
      listener = changed;
      return { close: () => closed.push(folder) };
    },
  });
  const batches: (readonly string[])[] = [];
  const files = watcher(capabilities, (paths) => {
    batches.push(paths);
  });
  return {
    files,
    reloads: () => batches.length,
    batches,
    folders,
    closed,
    timers: () => timers,
    touch: (path: string) => listener?.(path),
    /** The quiet time passes. */
    pass: () => {
      const due = timers;
      timers = [];
      for (const { fire } of due) fire();
    },
  };
}

describe("aula dev reloads", () => {
  test("a burst of changes gives one reload after the quiet time", () => {
    const { files, reloads, folders, touch, pass, timers } = setup();
    files.follow(["/w/videos"]);
    expect(folders).toEqual(["/w/videos"]);
    touch("/w/videos/a.ts");
    touch("/w/videos/a.ts");
    touch("/w/videos/a.ts");
    expect(reloads()).toBe(0);
    expect(timers().map((timer) => timer.seconds)).toEqual([QUIET]);
    pass();
    expect(reloads()).toBe(1);
    touch("/w/videos/a.ts");
    pass();
    expect(reloads()).toBe(2);
  });

  test("two quick writes give one batch with both paths, and the next batch starts empty", () => {
    const { files, batches, touch, pass } = setup();
    files.follow(["/w/videos"]);
    touch("/w/videos/a.ts");
    touch("/w/videos/b.png");
    touch("/w/videos/a.ts");
    pass();
    touch("/w/videos/c.ts");
    pass();
    expect(batches).toEqual([["/w/videos/a.ts", "/w/videos/b.png"], ["/w/videos/c.ts"]]);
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
