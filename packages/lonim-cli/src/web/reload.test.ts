import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { ClockCapability, RunnerLike, ScenesCapability, WatchCapability } from "../capabilities.ts";
import { Problems } from "../problems.ts";
import type { Project } from "../project.ts";
import type { SceneRequest, SceneResult } from "./protocol.ts";
import { QUIET, watcher, type Changes } from "./reload.ts";
import { answer, scenes as createScenes } from "./scenes.ts";
import { Build } from "./stream.ts";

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

  test("a scene process answers; a change stops the processes that imported a changed file", async () => {
    const pool = fakeScenes();
    const scenes = createScenes(pool.capabilities, pool.answer);
    const listed = scenes.runner.projects();
    expect(pool.started).toEqual(1);
    pool.reply(0, { kind: "projects", projects: [PROJECT] }, ["/w/videos/index.ts", "/w/kit/index.ts"]);
    expect(await listed).toEqual([PROJECT]);
    expect(pool.answered).toBe(1);
    const text = scenes.runner.chapterText(PROJECT, 1);
    expect(pool.started).toEqual(2);
    expect(pool.sent.at(-1)).toEqual({ id: 2, kind: "chapterText", slug: "demo", index: 1 });
    // The kit changes while the project's process works: it stops once it has answered.
    expect([...scenes.change(["/w/kit/index.ts"])].toSorted()).toEqual(["", "demo"]);
    expect(pool.killed).toEqual([0]);
    pool.reply(1, { kind: "chapterText", ok: true, diagnostics: [] }, ["/w/videos/a.ts"]);
    expect(await text).toEqual({ kind: "chapterText", ok: true, diagnostics: [] });
    expect(pool.killed).toEqual([0, 1]);
    // The folders stay watched while new processes start.
    expect(scenes.folders()).toEqual(["/w/kit", "/w/videos"]);
    expect(scenes.change(["/w/notes.md"]).size).toBe(0);
    // The next request starts a new process; an error carries its diagnostics.
    const failed = scenes.runner.projects();
    expect(pool.started).toEqual(3);
    pool.reply(2, { kind: "error", message: "E", diagnostics: [] }, []);
    await expect(failed).rejects.toBeInstanceOf(Problems);
    // A process that exits fails its requests.
    const lost = scenes.runner.chapterText(PROJECT, 1);
    pool.exit(3);
    await expect(lost).rejects.toThrow("the scene process stopped");
  });

  test("a scene process answers each request with the runner, and errors as results", async () => {
    const runner: RunnerLike = {
      projects: () => Promise.resolve([{ ...PROJECT, chapters: [() => undefined] }]),
      projectsAt: () => Promise.resolve([]),
      chapterText: () => Promise.resolve({ ok: true, diagnostics: [] }),
      buildChapter: () => Promise.reject(new Problems([])),
    };
    // The scenes do not cross the process boundary.
    expect(await answer(Promise.resolve(runner), { id: 1, kind: "projects" })).toEqual({
      kind: "projects",
      projects: [PROJECT],
    });
    expect(await answer(Promise.resolve(runner), { id: 2, kind: "chapterText", slug: "demo", index: 1 })).toEqual({
      kind: "chapterText",
      ok: true,
      diagnostics: [],
      text: undefined,
    });
    const options = { fps: 15, lint: false, cues: null, text: null, lottiePath: null };
    expect(
      await answer(Promise.resolve(runner), {
        id: 3,
        kind: "buildChapter",
        slug: "demo",
        index: 1,
        metaJson: "",
        options,
      }),
    ).toEqual({ kind: "error", message: "", diagnostics: [] });
    expect(await answer(Promise.reject(new Error("no theme")), { id: 4, kind: "projects" })).toEqual({
      kind: "error",
      message: "no theme",
    });
  });

  test("a build after a change keeps the narration of chapters whose text did not change", () => {
    const old = new Build();
    old.start(["Title", "One", "Two"], [2, 2, 2], ["T", "1", "2"]);
    old.built(0, 3, "m0");
    old.built(1, 1, "m1");
    old.built(2, 1, "m2");
    expect(old.progress().changed).toBeUndefined();
    const build = new Build(old);
    // Chapter 2's text changed: it is built again; 0 and 1 keep their narration.
    expect([...build.start(["Title", "One", "Two!"], [2, 2, 4], ["T", "1", "2!"])]).toEqual([0, 1]);
    expect(build.done).toEqual([true, true, false]);
    expect(build.durations).toEqual([3, 1, 4]);
    expect(build.revisions).toEqual([0, 0, 1]);
    // The kept chapters get their pictures from the new scenes; only a different one counts.
    expect(build.next()).toBe(0);
    build.checked(0, false);
    build.checked(1, true);
    expect(build.next()).toBe(2);
    build.built(2, 4, "m2!");
    expect(build.next()).toBeNull();
    expect(build.progress().changed).toEqual({ type: "changed", revisions: [0, 1, 1] });
    // Another chapter count builds every chapter again.
    const fewer = new Build(build);
    expect(fewer.start(["Title", "One"], [2, 2], ["T", "1"]).size).toBe(0);
    expect(fewer.revisions).toEqual([1, 2]);
  });
});

/** A plain project. */
const PROJECT: Project = {
  file: "/w/videos/demo.ts",
  folder: "/w/videos",
  slug: "demo",
  title: "Demo",
  article: "",
  storyboard: "",
  scenes: ["/w/videos/a.ts"],
  names: ["00-title", "01-a"],
  output: "/w/output/demo",
};

/** Scene processes that the test answers: `reply(n, ...)` answers the last request to process n. */
function fakeScenes() {
  const listeners: ((message: unknown) => void)[] = [];
  const exits: (() => void)[] = [];
  const last: number[] = [];
  const sent: SceneRequest[] = [];
  const killed: number[] = [];
  const counts = { started: 0, answered: 0 };
  const capabilities = Capabilities.create<ScenesCapability>({
    scenes: () => {
      const n = counts.started;
      counts.started += 1;
      return {
        send: (request) => {
          sent.push(request);
          last[n] = request.id;
        },
        onMessage: (listener) => (listeners[n] = listener),
        onExit: (listener) => (exits[n] = listener),
        kill: () => killed.push(n),
      };
    },
  });
  return {
    get started(): number {
      return counts.started;
    },
    get answered(): number {
      return counts.answered;
    },
    answer: () => (counts.answered += 1),
    sent,
    killed,
    capabilities,
    reply: (n: number, result: SceneResult, modules: string[]) => {
      listeners[n]?.({ id: last[n], result, modules });
    },
    exit: (n: number) => exits[n]?.(),
  };
}
