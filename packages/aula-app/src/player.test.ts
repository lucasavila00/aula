import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import type { Changed, Progress } from "./types.ts";
import type {
  AudioCapability,
  BuildCapability,
  ClockCapability,
  VideosCapability,
  ChapterFiles,
} from "./capabilities.ts";
import { createPlayer, type View } from "./player.ts";

const noop = (): void => undefined;

/** Lets pending promise callbacks run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

/** A WAV file of `seconds` of silence at 10 samples per second. */
const wav = (seconds: number): ArrayBuffer => {
  const bytes = new ArrayBuffer(44 + 2 * Math.round(10 * seconds));
  new DataView(bytes).setUint32(24, 10, true);
  return bytes;
};

/** The built part of a chapter: its narrated seconds, and whether it is complete. */
interface Part {
  narrated: number;
  complete: boolean;
}
const done = (narrated: number): Part => ({ narrated, complete: true });
const part = (narrated: number): Part => ({ narrated, complete: false });

/** The build's timeline: each chapter's length, and its built part (null: none yet). */
const timeline = (lengths: number[], parts: (Part | null)[], building = true): Progress => {
  let at = 0;
  const chapters = lengths.map((length, index) => {
    const start = at;
    at += length;
    const built = parts[index] ?? null;
    return {
      title: `S${String(index)}`,
      start,
      ready: built !== null,
      narrated: built?.narrated ?? 0,
      complete: built?.complete ?? false,
    };
  });
  return { building, step: "", chapters, duration: at };
};

/** A fake build and its files, a fake audio clock and a view that records what it shows. */
function setup() {
  const progress: Progress[] = [];
  /** The files the build has: each chapter's part, from the last progress. */
  let built: (Part | null)[] = [];
  const seeks: number[] = [];
  const started: [number, number][] = [];
  const stopped: number[] = [];
  const shown: (number | null)[] = [];
  const loads: number[] = [];
  const errors: string[] = [];
  let wake = noop;
  let time = 0;
  const audio = { time: () => time, advance: (seconds: number) => (time += seconds) };
  const capabilities = Capabilities.create<AudioCapability | BuildCapability | ClockCapability | VideosCapability>({
    videos: {
      list: () => Promise.resolve({ _tag: "Right", right: [] }),
      chapter: (_slug, index): Promise<ChapterFiles> => {
        loads.push(index);
        const files = built[index];
        return Promise.resolve({
          wav: wav(files?.narrated ?? 0),
          animation: { fr: 10, layers: [] },
          complete: files?.complete ?? false,
        });
      },
    },
    build: {
      watch: () => Promise.resolve(),
      seek: (_slug, seconds) => {
        seeks.push(seconds);
        return Promise.resolve();
      },
      progress: () => {
        const next = progress.shift() ?? { building: true, step: "" };
        if (next.chapters)
          built = next.chapters.map((c) => (c.ready ? { narrated: c.narrated, complete: c.complete } : null));
        return Promise.resolve(next);
      },
    },
    clock: { sleep: () => new Promise((resolve) => (wake = resolve)) },
    audio: {
      unlock: () => undefined,
      now: () => time,
      running: () => true,
      sound: (samples, rate) => ({
        duration: samples.length / rate,
        start: (when, offset) => {
          const voice = started.push([when, offset]) - 1;
          return { stop: () => stopped.push(voice) };
        },
      }),
      volume: () => undefined,
    },
  });
  const view: View = {
    add: (_index, animation) => 10 * animation.fr,
    show: (index) => {
      shown.push(index);
    },
    clear: () => undefined,
    chapters: () => undefined,
    status: () => undefined,
    fail: (message, detail) => {
      if (detail === undefined) throw new Error(message);
      errors.push(detail);
    },
    recover: () => {
      errors.length = 0;
    },
    build: () => undefined,
  };
  const player = createPlayer(capabilities, view);
  /** The next progress answer, then one poll. */
  const poll = async (answer: Progress): Promise<void> => {
    progress.push(answer);
    wake();
    await settle();
  };
  /** The audio time and the offset of the last sound started. */
  const last = (): [number, number] => started.at(-1) ?? [NaN, NaN];
  return { player, poll, seeks, started, stopped, last, shown, audio, loads, errors };
}

describe("the player", () => {
  test("plays built chapters back to back and waits where the build has not reached", async () => {
    const { player, poll, started, last, audio } = setup();
    player.choose("a");
    await settle();
    expect(player.tick()?.playback).toBe("waiting");
    await poll(timeline([4, 4], [done(4), null]));
    expect(started).toEqual([[0.03, 0]]);
    audio.advance(1.03);
    expect(player.tick()).toMatchObject({ now: 1, playback: "playing" });
    // Past the built part: the clock waits at the next chapter's start.
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "waiting" });
    await poll(timeline([4, 4], [done(4), done(4)], false));
    expect(last()[1]).toBe(0);
    audio.advance(1.03);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(5);
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 8, playback: "ended" });
  });

  test("starts when 3 s are ready, waits at the narrated end, and continues when 3 s are ready again", async () => {
    const { player, poll, started, last, audio } = setup();
    player.choose("a");
    await poll(timeline([10], [part(2)]));
    expect(player.tick()?.playback).toBe("waiting");
    expect(started).toEqual([]);
    await poll(timeline([10], [part(3.5)]));
    expect(started).toEqual([[0.03, 0]]);
    audio.advance(4);
    // The narrated end of the chapter: playback waits there.
    expect(player.tick()).toMatchObject({ now: 3.5, playback: "waiting" });
    await poll(timeline([10], [part(5)]));
    expect(player.tick()?.playback).toBe("waiting");
    expect(started).toHaveLength(1);
    await poll(timeline([10], [part(7)]));
    expect(started).toHaveLength(2);
    expect(last()[1]).toBeCloseTo(3.5);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("a longer part of the chapter that plays adds only its new sound, from the old end", async () => {
    const { player, poll, started, stopped, audio, loads } = setup();
    player.choose("a");
    await poll(timeline([10, 4], [part(4)]));
    expect(started).toEqual([[0.03, 0]]);
    audio.advance(1.03);
    // The narration is longer than the estimate: chapter 1 moves; the sound that plays stays.
    await poll(timeline([12, 4], [part(6)]));
    expect(loads).toEqual([0, 0]);
    expect(started).toHaveLength(2);
    expect(started[1]?.[0]).toBeCloseTo(4.03);
    expect(started[1]?.[1]).toBe(4);
    expect(stopped).toEqual([]);
    audio.advance(4);
    expect(player.tick()).toMatchObject({ playback: "playing" });
    expect(player.tick()?.now).toBeCloseTo(5);
  });

  test("a longer part of a chapter that does not play schedules no sound", async () => {
    const { player, poll, started, stopped, loads } = setup();
    player.choose("a");
    await poll(timeline([4, 4, 10], [done(4), null, part(1)]));
    expect(started).toEqual([[0.03, 0]]);
    await poll(timeline([4, 4, 10], [done(4), null, part(2)]));
    expect(loads).toEqual([0, 2, 2]);
    expect(started).toHaveLength(1);
    expect(stopped).toEqual([]);
  });

  test("the video does not end at the narrated end of a partial last chapter", async () => {
    const { player, poll, audio } = setup();
    player.choose("a");
    // The narration is longer than the estimate: the timeline ends at the narrated end.
    await poll(timeline([4], [part(4)]));
    audio.advance(4.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "waiting" });
    await poll(timeline([4], [done(4)], false));
    expect(player.tick()).toMatchObject({ now: 4, playback: "ended" });
  });

  test("the last 2 s of a video play at once", async () => {
    const { player, poll, last } = setup();
    player.choose("a");
    await poll(timeline([4, 2], [done(4), done(2)]));
    player.seek(4);
    expect(last()[1]).toBe(0);
    expect(player.tick()).toMatchObject({ now: 4, playback: "playing" });
  });

  test("a build that stops with 1 s ahead plays that second", async () => {
    const { player, poll, started } = setup();
    player.choose("a");
    await poll(timeline([10], [part(1)]));
    expect(started).toEqual([]);
    await poll({ ...timeline([10], [part(1)], false), error: "error: the narrator failed" });
    expect(started).toEqual([[0.03, 0]]);
  });

  test("a seek into a chapter that is not narrated waits for 3 s after the seek point", async () => {
    const { player, poll, seeks, started, last } = setup();
    player.choose("a");
    await poll(timeline([4, 10, 4], [null, null, null]));
    player.seek(10);
    expect(seeks).toEqual([10]);
    await poll(timeline([4, 10, 4], [null, part(7), null]));
    expect(player.tick()).toMatchObject({ now: 10, playback: "waiting" });
    expect(started).toEqual([]);
    await poll(timeline([4, 10, 4], [null, part(9.5), null]));
    expect(last()[1]).toBeCloseTo(6);
  });

  test("a seek past the end of a chapter that is shorter than its estimate moves into the next", async () => {
    const { player, poll, last, shown } = setup();
    player.choose("a");
    await poll(timeline([4, 10, 4], [null, null, null]));
    player.seek(10);
    // Chapter 1 is 5 s: second 10 is 1 s into chapter 2.
    await poll(timeline([4, 5, 4], [null, done(5), null]));
    expect(player.tick()).toMatchObject({ now: 10, playback: "waiting" });
    await poll(timeline([4, 5, 4], [null, done(5), done(4)]));
    expect(last()[1]).toBeCloseTo(1);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a seek moves the clock, tells the build, and shows that chapter once built", async () => {
    const { player, poll, seeks, started, shown } = setup();
    player.choose("a");
    await poll(timeline([2, 2, 2], [null, null, null]));
    player.seek(4.5);
    await settle();
    expect(seeks).toEqual([4.5]);
    expect(player.tick()).toMatchObject({ now: 4.5, playback: "waiting" });
    expect(shown.at(-1)).toBeNull();
    await poll(timeline([2, 2, 2], [null, null, done(2)]));
    expect(started).toEqual([[0.03, 0.5]]);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a change drops the changed chapters, loads them again and keeps the position", async () => {
    const { player, poll, last, audio, loads } = setup();
    player.choose("a");
    await poll(timeline([2, 2], [done(2), done(2)]));
    expect(loads).toEqual([0, 1]);
    audio.advance(2.53);
    expect(player.tick()?.now).toBeCloseTo(2.5);
    // Chapter 1's module changed: the build makes it again.
    const changed: Changed = { type: "changed", revisions: [0, 1] };
    await poll({ ...timeline([2, 2], [done(2), null]), changed });
    expect(player.tick()?.playback).toBe("waiting");
    expect(player.tick()?.now).toBeCloseTo(2.5);
    expect(loads).toEqual([0, 1]);
    await poll({ ...timeline([2, 2], [done(2), done(2)]), changed });
    expect(loads).toEqual([0, 1, 1]);
    // Chapter 1 plays again from the same second.
    expect(last()[1]).toBeCloseTo(0.5);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("the error of a failed import hides once the files import again", async () => {
    const { player, poll, errors } = setup();
    player.choose("a");
    await poll({ ...timeline([2], [done(2)]), error: "error: the import failed" });
    expect(errors).toEqual(["error: the import failed"]);
    await poll(timeline([2], [done(2)]));
    expect(errors).toEqual([]);
  });
});
