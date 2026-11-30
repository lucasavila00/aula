import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { ClockCapability, WatchCapability } from "../capabilities.ts";
import { Modules } from "../modules.ts";
import { changedChapters } from "./server.ts";
import { commonFolder, QUIET, watcher, type Changes } from "./reload.ts";
import { Build } from "./stream.ts";

const noop = (): void => undefined;

const project = (title: string, chapters: object[]) => ({ title, chapters });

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
    files.follow("/w/videos");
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
    files.follow("/w");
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

  test("following another folder closes the first watch", () => {
    const { files, folders, closed } = setup();
    files.follow("/w/a");
    files.follow("/w/a");
    files.follow("/w");
    files.close();
    expect(folders).toEqual(["/w/a", "/w"]);
    expect(closed).toEqual(["/w/a", "/w"]);
  });

  test("the folder to watch holds every module", () => {
    expect(commonFolder(["/w/videos/index.ts", "/w/videos/one/a.ts"])).toBe("/w/videos");
    expect(commonFolder(["/w/videos/index.ts", "/w/shared/b.ts", "/w/videos-x/c.ts"])).toBe("/w");
  });

  test("a change gives the file and its importers new versions", () => {
    const modules = new Modules();
    expect(modules.version("/w/index.ts")).toBe(0);
    modules.imports("/w/index.ts", "/w/project.ts");
    modules.imports("/w/project.ts", "/w/a.ts");
    modules.imports("/w/project.ts", "/w/b.ts");
    modules.imports("/w/a.ts", "/w/shared.ts");
    expect([...modules.change(["/w/shared.ts", "/w/output/x.json"])]).toEqual([
      "/w/shared.ts",
      "/w/a.ts",
      "/w/project.ts",
      "/w/index.ts",
    ]);
    expect(modules.version("/w/b.ts")).toBe(0);
    expect(modules.version("/w/a.ts")).toBe(1);
    expect(modules.change(["/w/notes.md"]).size).toBe(0);
    expect(modules.change(null).size).toBe(5);
    expect(modules.version("/w/index.ts")).toBe(2);
  });

  test("the changed chapters: new scene objects, a new title, or another chapter count", () => {
    const one = { place: 1 };
    const two = { place: 2 };
    const edited = { place: 2 };
    expect(changedChapters(project("T", [one, two]), project("T", [one, two]))).toEqual([]);
    expect(changedChapters(project("T", [one, two]), project("T", [one, edited]))).toEqual([2]);
    expect(changedChapters(project("T", [one, two]), project("U", [one, two]))).toEqual([0]);
    expect(changedChapters(project("T", [one, two]), project("T", [one]))).toEqual([0, 1]);
  });

  test("a newer build keeps the built chapters that did not change", () => {
    const old = new Build();
    old.start(["Title", "One", "Two"], [2, 2, 2]);
    old.built(0, 3);
    old.built(2, 1);
    const kept = old.keep([2]);
    expect([...kept]).toEqual([[0, 3]]);
    const build = new Build();
    build.start(["Title", "One!", "Two"], [2, 4, 2], kept);
    expect(build.done).toEqual([true, false, false]);
    expect(build.durations).toEqual([3, 4, 2]);
    expect(build.next()).toBe(1);
  });
});
