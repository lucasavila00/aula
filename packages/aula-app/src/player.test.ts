import { Capabilities } from "@beff/diy";
import type { Diagnostic } from "@beff/aula/text";
import { describe, expect, test } from "vitest";

import type { BuildCapability, BuildState, BuildWatcher, BuiltChapter } from "@beff/aula-project";
import type { AudioCapability } from "./capabilities.ts";
import { createPlayer, type View } from "./player.ts";

/** The built part of a chapter: its narrated seconds, whether it is complete, and its revision. */
interface Part {
  narrated: number;
  complete: boolean;
  revision: number;
}
const done = (narrated: number, revision = 0): Part => ({ narrated, complete: true, revision });
const part = (narrated: number): Part => ({ narrated, complete: false, revision: 0 });

/** An error diagnostic of the workspace's code. */
const failure = (message: string): Diagnostic => ({ severity: "error", message, stack: [], related: [] });

/** A fake build, a fake audio clock and a view that records what it shows. */
function setup() {
  let watcher: BuildWatcher | null = null;
  /** The build's chapter objects: a part that did not change is the same object. */
  const built: (BuiltChapter | undefined)[] = [];
  const chapterOf = (index: number, piece: Part | null): BuiltChapter | undefined => {
    if (piece === null) return undefined;
    const old = built[index];
    if (
      old &&
      old.samples.length === Math.round(10 * piece.narrated) &&
      old.complete === piece.complete &&
      old.revision === piece.revision
    ) {
      return old;
    }
    // Silence at 10 samples per second.
    const chapter: BuiltChapter = {
      samples: new Float32Array(Math.round(10 * piece.narrated)),
      rate: 10,
      animation: { fr: 10, layers: [] },
      complete: piece.complete,
      revision: piece.revision,
    };
    built[index] = chapter;
    return chapter;
  };
  /** The build's state: each chapter's length, and its built part (null: none yet). */
  const timeline = (lengths: number[], parts: (Part | null)[], building = true): BuildState => {
    let at = 0;
    const chapters = lengths.map((length, index) => {
      const start = at;
      at += length;
      return { title: `S${String(index)}`, start, complete: parts[index]?.complete ?? false };
    });
    const ready: [number, number][] = [];
    return {
      building,
      timeline: chapters,
      duration: at,
      ready,
      status: "",
      errors: [],
      warnings: [],
      chapters: lengths.map((_, index) => chapterOf(index, parts[index] ?? null)),
    };
  };
  const seeks: number[] = [];
  /** Each start: its audio time and offset. */
  const started: [number, number][] = [];
  /** The seconds of the rise of each start. */
  const rises: number[] = [];
  /** Each stop: the index of its start. */
  const stopped: number[] = [];
  /** Each stop: the audio time of its fall and the seconds of the fall. */
  const falls: [number, number][] = [];
  const shown: (number | null)[] = [];
  const loads: number[] = [];
  const errors: string[] = [];
  let time = 0;
  /** The clock's state: the browser can stop it. */
  let clock: "running" | "suspended" = "running";
  const listeners: (() => void)[] = [];
  /** The starts of the clock that the player asked for. */
  const resumes: number[] = [];
  const audio = {
    time: () => time,
    advance: (seconds: number) => (clock === "running" ? (time += seconds) : time),
    /** The browser stops or starts the clock. */
    set: (state: "running" | "suspended") => {
      clock = state;
      for (const listener of listeners) listener();
    },
    resumes,
  };
  const capabilities = Capabilities.create<AudioCapability | BuildCapability>({
    build: {
      list: () => Promise.resolve({ _tag: "Right", right: [] }),
      watch: (_name, watching) => {
        watcher = watching;
        watcher.changed({ ...timeline([], []), building: true });
      },
      seek: (_name, seconds) => {
        seeks.push(seconds);
      },
    },
    audio: {
      resume: () => {
        resumes.push(time);
        return Promise.resolve();
      },
      changed: (listener) => {
        listeners.push(listener);
      },
      now: () => time,
      running: () => clock === "running",
      sound: (samples, rate) => ({
        duration: samples.length / rate,
        start: (when, offset, fade) => {
          const voice = started.push([when, offset]) - 1;
          rises.push(fade);
          return {
            stop: (at, out) => {
              stopped.push(voice);
              falls.push([at, out]);
            },
          };
        },
      }),
      volume: () => undefined,
    },
  });
  const view: View = {
    add: (index, animation) => {
      loads.push(index);
      return 10 * animation.fr;
    },
    show: (index) => {
      shown.push(index);
    },
    clear: () => undefined,
    chapters: () => undefined,
    status: () => undefined,
    fail: (message, diagnostics) => {
      if (diagnostics === undefined) throw new Error(message);
      errors.push(...diagnostics.map((d) => d.message));
    },
    recover: () => {
      errors.length = 0;
    },
    warn: () => undefined,
    build: () => undefined,
  };
  const player = createPlayer(capabilities, view);
  /** The build's next state. */
  const publish = (state: BuildState): void => {
    watcher?.changed(state);
  };
  /** The audio time and the offset of the last sound started. */
  const last = (): [number, number] => started.at(-1) ?? [NaN, NaN];
  return { player, publish, timeline, seeks, started, rises, stopped, falls, last, shown, audio, loads, errors };
}

describe("the player", () => {
  test("plays built chapters back to back and waits where the build has not reached", () => {
    const { player, publish, timeline, started, last, audio } = setup();
    player.choose("a");
    expect(player.tick()?.playback).toBe("waiting");
    publish(timeline([4, 4], [done(4), null]));
    expect(started).toEqual([[0.1, 0]]);
    audio.advance(1.1);
    expect(player.tick()).toMatchObject({ now: 1, playback: "playing" });
    // Past the built part: the clock waits at the next chapter's start.
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "waiting" });
    publish(timeline([4, 4], [done(4), done(4)], false));
    expect(last()[1]).toBe(0);
    audio.advance(1.1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(5);
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 8, playback: "ended" });
  });

  test("after the browser stops the clock, a click starts it, and the player plays when it runs", () => {
    const { player, publish, timeline, started, audio } = setup();
    player.choose("a");
    publish(timeline([20], [done(20)], false));
    expect(started).toHaveLength(1);
    audio.advance(2.1);
    player.toggle();
    expect(player.tick()).toMatchObject({ playback: "paused" });
    expect(player.tick()?.now).toBeCloseTo(2);
    // The page goes to the background: the browser stops the clock.
    audio.set("suspended");
    player.toggle();
    // No sound on a clock that does not run: the player starts it and waits for it.
    expect(audio.resumes).toHaveLength(1);
    expect(started).toHaveLength(1);
    expect(player.tick()?.playback).toBe("waiting");
    // A click while it waits for the clock does not pause.
    player.toggle();
    expect(player.tick()?.playback).toBe("waiting");
    audio.set("running");
    expect(started).toHaveLength(2);
    expect(started[1]?.[1]).toBeCloseTo(2);
    audio.advance(1.1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("starts when 3 s are ready, waits at the narrated end, and continues when 3 s are ready again", () => {
    const { player, publish, timeline, started, last, audio } = setup();
    player.choose("a");
    publish(timeline([10], [part(2)]));
    expect(player.tick()?.playback).toBe("waiting");
    expect(started).toEqual([]);
    publish(timeline([10], [part(3.5)]));
    expect(started).toEqual([[0.1, 0]]);
    audio.advance(4);
    // The narrated end of the chapter: playback waits there.
    expect(player.tick()).toMatchObject({ now: 3.5, playback: "waiting" });
    publish(timeline([10], [part(5)]));
    expect(player.tick()?.playback).toBe("waiting");
    expect(started).toHaveLength(1);
    publish(timeline([10], [part(7)]));
    expect(started).toHaveLength(2);
    expect(last()[1]).toBeCloseTo(3.5);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("a longer part of the chapter that plays adds only its new sound, from the old end", () => {
    const { player, publish, timeline, started, stopped, audio, loads } = setup();
    player.choose("a");
    publish(timeline([10, 4], [part(4)]));
    expect(started).toEqual([[0.1, 0]]);
    audio.advance(1.1);
    // The narration is longer than the estimate: chapter 1 moves; the sound that plays stays.
    publish(timeline([12, 4], [part(6)]));
    expect(loads).toEqual([0, 0]);
    expect(started).toHaveLength(2);
    expect(started[1]?.[0]).toBeCloseTo(4.1);
    expect(started[1]?.[1]).toBe(4);
    expect(stopped).toEqual([]);
    audio.advance(4);
    expect(player.tick()).toMatchObject({ playback: "playing" });
    expect(player.tick()?.now).toBeCloseTo(5);
  });

  test("a longer part of a chapter that does not play schedules no sound", () => {
    const { player, publish, timeline, started, stopped, loads } = setup();
    player.choose("a");
    publish(timeline([4, 4, 10], [done(4), null, part(1)]));
    expect(started).toEqual([[0.1, 0]]);
    publish(timeline([4, 4, 10], [done(4), null, part(2)]));
    expect(loads).toEqual([0, 2, 2]);
    expect(started).toHaveLength(1);
    expect(stopped).toEqual([]);
  });

  test("the video does not end at the narrated end of a partial last chapter", () => {
    const { player, publish, timeline, audio } = setup();
    player.choose("a");
    // The narration is longer than the estimate: the timeline ends at the narrated end.
    publish(timeline([4], [part(4)]));
    audio.advance(4.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "waiting" });
    publish(timeline([4], [done(4)], false));
    expect(player.tick()).toMatchObject({ now: 4, playback: "ended" });
  });

  test("the last 2 s of a video play at once", () => {
    const { player, publish, timeline, last } = setup();
    player.choose("a");
    publish(timeline([4, 2], [done(4), done(2)]));
    player.seek(4);
    expect(last()[1]).toBe(0);
    expect(player.tick()).toMatchObject({ now: 4, playback: "playing" });
  });

  test("a build that stops with 1 s ahead plays that second", () => {
    const { player, publish, timeline, started } = setup();
    player.choose("a");
    publish(timeline([10], [part(1)]));
    expect(started).toEqual([]);
    publish({ ...timeline([10], [part(1)], false), errors: [failure("the narrator failed")] });
    expect(started).toEqual([[0.1, 0]]);
  });

  test("a seek into a chapter that is not narrated waits for 3 s after the seek point", () => {
    const { player, publish, timeline, seeks, started, last } = setup();
    player.choose("a");
    publish(timeline([4, 10, 4], [null, null, null]));
    player.seek(10);
    expect(seeks).toEqual([10]);
    publish(timeline([4, 10, 4], [null, part(7), null]));
    expect(player.tick()).toMatchObject({ now: 10, playback: "waiting" });
    expect(started).toEqual([]);
    publish(timeline([4, 10, 4], [null, part(9.5), null]));
    expect(last()[1]).toBeCloseTo(6);
  });

  test("a seek past the end of a chapter that is shorter than its estimate moves into the next", () => {
    const { player, publish, timeline, last, shown } = setup();
    player.choose("a");
    publish(timeline([4, 10, 4], [null, null, null]));
    player.seek(10);
    // Chapter 1 is 5 s: second 10 is 1 s into chapter 2.
    publish(timeline([4, 5, 4], [null, done(5), null]));
    expect(player.tick()).toMatchObject({ now: 10, playback: "waiting" });
    publish(timeline([4, 5, 4], [null, done(5), done(4)]));
    expect(last()[1]).toBeCloseTo(1);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a seek moves the clock, tells the build, and shows that chapter once built", () => {
    const { player, publish, timeline, seeks, started, shown } = setup();
    player.choose("a");
    publish(timeline([2, 2, 2], [null, null, null]));
    player.seek(4.5);
    expect(seeks).toEqual([4.5]);
    expect(player.tick()).toMatchObject({ now: 4.5, playback: "waiting" });
    expect(shown.at(-1)).toBeNull();
    publish(timeline([2, 2, 2], [null, null, done(2)]));
    expect(started).toEqual([[0.1, 0.5]]);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a new revision of a chapter plays again from the position", () => {
    const { player, publish, timeline, last, audio, loads } = setup();
    player.choose("a");
    publish(timeline([2, 2], [done(2), done(2)]));
    expect(loads).toEqual([0, 1]);
    audio.advance(2.6);
    expect(player.tick()?.now).toBeCloseTo(2.5);
    // Chapter 1's module changed: the build replaces it with its new revision.
    publish(timeline([2, 2], [done(2), done(2, 1)]));
    expect(loads).toEqual([0, 1, 1]);
    // Chapter 1 plays again from the same second.
    expect(last()[1]).toBeCloseTo(0.5);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(2.5);
  });

  test("a state that does not change a chapter loads nothing", () => {
    const { player, publish, timeline, loads, started } = setup();
    player.choose("a");
    publish(timeline([2, 2], [done(2), part(1)]));
    expect(started).toHaveLength(2);
    publish({ ...timeline([2, 2], [done(2), part(1)]), status: "Narrating chapter 2 of 2…" });
    expect(loads).toEqual([0, 1]);
    expect(started).toHaveLength(2);
  });

  test("the error of a failed import hides once the files import again", () => {
    const { player, publish, timeline, errors } = setup();
    player.choose("a");
    publish({ ...timeline([2], [done(2)]), errors: [failure("the import failed")] });
    expect(errors).toEqual(["the import failed"]);
    publish(timeline([2], [done(2)]));
    expect(errors).toEqual([]);
  });
});

describe("the sound has no clicks", () => {
  test("each voice rises from 0 at its start, and a pause makes it fall to 0 from the clock's time", () => {
    const { player, publish, timeline, rises, falls, audio } = setup();
    player.choose("a");
    publish(timeline([4, 4], [done(4), done(4)], false));
    // The second chapter starts at its own time: each voice rises.
    expect(rises).toEqual([0.01, 0.01]);
    audio.advance(1.1);
    player.toggle();
    expect(player.tick()?.playback).toBe("paused");
    expect(falls).toEqual([
      [1.1, 0.01],
      [1.1, 0.01],
    ]);
  });

  test("a new revision of the chapter that plays cross-fades with it, at the position", () => {
    const { player, publish, timeline, started, rises, stopped, falls, audio } = setup();
    player.choose("a");
    publish(timeline([4], [done(4)], false));
    audio.advance(2.1);
    // New words in the chapter: the old voice falls while the new one rises, at the same time.
    publish(timeline([4], [done(4, 1)], false));
    expect(stopped).toEqual([0]);
    expect(falls[0]?.[0]).toBeCloseTo(2.2);
    expect(falls[0]?.[1]).toBe(0.05);
    expect(started[1]?.[0]).toBeCloseTo(2.2);
    expect(started[1]?.[1]).toBeCloseTo(2);
    expect(rises[1]).toBe(0.05);
  });

  test("a longer part that comes just before the old end follows the old sound, with no restart", () => {
    const { player, publish, timeline, started, stopped, audio } = setup();
    player.choose("a");
    publish(timeline([10], [part(4)]));
    // The old sound ends at audio time 4.1: the new part comes 0.05 s before.
    audio.advance(4.05);
    publish(timeline([10], [part(6)]));
    expect(stopped).toEqual([]);
    expect(started[1]?.[0]).toBeCloseTo(4.1);
    expect(started[1]?.[1]).toBe(4);
  });
});
