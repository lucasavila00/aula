import { Capabilities } from "@beff/diy";
import type { Diagnostic } from "@beff/aula-core/text";
import { describe, expect, test } from "vitest";

import type { BuildCapability, BuildState, BuildWatcher, BuiltChapter, Place } from "@beff/aula-project";
import { NOT_IN_PLAYLIST_CODE } from "@beff/aula-project";
import type { AudioCapability } from "./capabilities.ts";
import { type Clip, createPlayer, type View } from "./player.ts";

/** One cue of a drawn chapter, at 10 samples a second: its start and its length in seconds,
 * whether it is spoken, and the version of its sound (an edit makes a new one). */
interface CueSpec {
  at: number;
  length: number;
  spoken: boolean;
  version?: number;
}
/** A drawn chapter: its length in seconds, its cues, and the version of its picture. Its audio is
 * one buffer (the engine's mix): a new one for each new set of spoken cues and versions. */
interface Part {
  length: number;
  cues: CueSpec[];
  picture?: number;
  /** Seconds of audio after the end of the chapter (the crossfade of the music). */
  tail?: number;
  /** False while the stems of the music load: the chapter has no audio. */
  audio?: boolean;
  /** The clips of its `embed` rows: start and length in seconds, and the file. */
  clips?: { at: number; seconds: number; path: string }[];
}
/** A chapter of `seconds` with one spoken cue over all of it, with version `version` of its sound
 * and picture. */
const done = (seconds: number, version = 0): Part => ({
  length: seconds,
  cues: [{ at: 0, length: seconds, spoken: true, version }],
  picture: version,
});

/** A chapter of 4 s: a cue of 0.5 s, then a cue of 3.5 s; each spoken or not. */
const twoCues = (first: boolean, second: boolean): Part => ({
  length: 4,
  cues: [
    { at: 0, length: 0.5, spoken: first },
    { at: 0.5, length: 3.5, spoken: second },
  ],
});

/** A chapter of 4 s with four cues of 1 s: the first `spoken` of them are spoken. */
const quarters = (spoken: number): Part => ({
  length: 4,
  cues: [0, 1, 2, 3].map((at) => ({ at, length: 1, spoken: at < spoken })),
});

/** A chapter of 4 s: a spoken cue of 2 s, then a cue of 2 s, spoken or not. */
const halves = (second: boolean): Part => ({
  length: 4,
  cues: [
    { at: 0, length: 2, spoken: true },
    { at: 2, length: 2, spoken: second },
  ],
});

/** A chapter of 6 s: a spoken cue of 2 s, then a spoken cue of 2 s at second `second`. */
const moved = (second: number): Part => ({
  length: 6,
  cues: [
    { at: 0, length: 2, spoken: true },
    { at: second, length: 2, spoken: true },
  ],
});

/** An error diagnostic of the workspace's code. */
const failure = (message: string): Diagnostic => ({ severity: "error", message, stack: [], related: [] });

/** A fake build, a fake audio clock and a view that records what it shows. */
function setup() {
  let watcher: BuildWatcher | null = null;
  /** The build's chapter objects: a chapter that did not change is the same object, and so are
   * its samples and its scene. */
  const built = new Map<string, BuiltChapter>();
  const sounds = new Map<string, Float32Array<ArrayBuffer>>();
  const scenes = new Map<string, Uint8Array<ArrayBuffer>>();
  const chapterOf = (index: number, part: Part | null): BuiltChapter | undefined => {
    if (part === null) return undefined;
    const key = JSON.stringify([index, part]);
    const old = built.get(key);
    if (old) return old;
    const picture = `${String(index)}:${String(part.picture ?? 0)}`;
    // A stand-in for the bytes of a scene: the player only compares and passes them.
    const scene = scenes.get(picture) ?? new Uint8Array(1);
    scenes.set(picture, scene);
    const cues = part.cues.map((cue) => ({
      at: Math.round(10 * cue.at),
      length: Math.round(10 * cue.length),
      spoken: cue.spoken,
    }));
    const heard = JSON.stringify([index, part.length, part.tail ?? 0, part.cues]);
    // At 10 samples per second: silence, and a level for each spoken cue from its version (an
    // edit makes another sound).
    let sound = sounds.get(heard);
    if (!sound) {
      sound = new Float32Array(Math.round(10 * (part.length + (part.tail ?? 0))));
      for (const [i, cue] of part.cues.entries()) {
        if (cue.spoken)
          sound.fill(
            0.1 * (i + 1) + 0.01 * (cue.version ?? 0),
            Math.round(10 * cue.at),
            Math.round(10 * (cue.at + cue.length)),
          );
      }
      sounds.set(heard, sound);
    }
    const chapter: BuiltChapter = {
      scene,
      rate: 10,
      length: Math.round(10 * part.length),
      cues,
      sound: part.audio === false ? undefined : sound,
      embeds: (part.clips ?? []).map(({ at, seconds, path }) => ({
        path,
        kind: "video" as const,
        background: "#000000",
        at: Math.round(10 * at),
        seconds,
      })),
      captions: [],
    };
    built.set(key, chapter);
    return chapter;
  };
  /** The build's state: each chapter's length, and the chapter when it is drawn (null: not yet). */
  const timeline = (lengths: number[], parts: (Part | null)[], building = true, assets = true): BuildState => {
    let at = 0;
    const chapters = lengths.map((length, index) => {
      const start = at;
      at += length;
      return { title: `S${String(index)}`, start };
    });
    return {
      building,
      timeline: chapters,
      duration: at,
      errors: [],
      assets,
      warnings: [],
      chapters: lengths.map((_, index) => chapterOf(index, parts[index] ?? null)),
    };
  };
  const seeks: Place[] = [];
  /** Each start: its audio time and offset. */
  const started: [number, number][] = [];
  /** The seconds of the rise of each start. */
  const rises: number[] = [];
  /** Each stop: the index of its start. */
  const stopped: number[] = [];
  /** Each stop: the audio time of its fall and the seconds of the fall. */
  const falls: [number, number][] = [];
  const shown: (number | null)[] = [];
  /** The frame of each `show`. */
  const frames: number[] = [];
  const clips: (Clip | null)[] = [];
  const loads: number[] = [];
  const removed: number[] = [];
  const errors: string[] = [];
  /** The title of the last fail call (above the diagnostics). */
  const fails: string[] = [];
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
    /** Seconds from the clock to the speaker. */
    latency: 0,
  };
  const capabilities = Capabilities.create<AudioCapability | BuildCapability>({
    build: {
      list: () => Promise.resolve({ _tag: "Right", right: [] }),
      watch: (_name, watching) => {
        watcher = watching;
        watcher.changed({ ...timeline([], []), building: true });
      },
      seek: (_name, place) => {
        seeks.push(place);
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
      heard: () => Math.max(0, time - audio.latency),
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
    add: (index) => {
      loads.push(index);
      return 600;
    },
    remove: (index) => {
      removed.push(index);
    },
    embed: (clip) => {
      clips.push(clip);
    },
    show: (index, frame) => {
      shown.push(index);
      frames.push(frame);
    },
    clear: () => undefined,
    chapters: () => undefined,
    fail: (message, diagnostics) => {
      if (diagnostics === undefined) throw new Error(message);
      fails.push(message);
      errors.push(...diagnostics.map((d) => d.message));
    },
    recover: () => {
      fails.length = 0;
      errors.length = 0;
    },
    build: () => undefined,
    caption: () => undefined,
  };
  const player = createPlayer(capabilities, view);
  /** The build's next state. */
  const publish = (state: BuildState): void => {
    watcher?.changed(state);
  };
  /** The audio time and the offset of the last sound started. */
  const last = (): [number, number] => started.at(-1) ?? [NaN, NaN];
  return {
    player,
    publish,
    timeline,
    seeks,
    started,
    rises,
    stopped,
    falls,
    last,
    shown,
    frames,
    audio,
    loads,
    removed,
    errors,
    fails,
    clips,
  };
}

describe("the player", () => {
  test("a clip of an embed row shows over the picture while the position is in its time, and plays with the clock", () => {
    const { player, publish, timeline, clips, audio } = setup();
    const part: Part = {
      length: 8,
      cues: [{ at: 0, length: 8, spoken: true }],
      clips: [{ at: 2, seconds: 3, path: "clips/a.mp4" }],
    };
    player.choose("a", true);
    publish(timeline([8], [part], false));
    audio.advance(1.1);
    player.tick();
    expect(clips.at(-1)).toBeNull();
    audio.advance(2);
    player.tick();
    expect(clips.at(-1)).toMatchObject({ path: "clips/a.mp4", kind: "video", playing: true });
    expect(clips.at(-1)?.offset).toBeCloseTo(1);
    // A pause holds the clip at its frame.
    player.pause();
    player.tick();
    expect(clips.at(-1)).toMatchObject({ playing: false });
    expect(clips.at(-1)?.offset).toBeCloseTo(1);
    // A seek into the clip shows its frame there, and past the clip shows none.
    player.seek(4);
    player.tick();
    expect(clips.at(-1)?.offset).toBeCloseTo(2);
    player.seek(5.5);
    player.tick();
    expect(clips.at(-1)).toBeNull();
  });

  test("the position follows playback with no seek: the app gives it to the build with an edit", () => {
    const { player, publish, timeline, seeks, audio } = setup();
    expect(player.position()).toBe(0);
    player.choose("a", true);
    publish(timeline([4, 4], [done(4), done(4)]));
    audio.advance(5.1);
    expect(player.position()).toBeCloseTo(5);
    player.pause();
    audio.advance(3);
    expect(player.position()).toBeCloseTo(5);
    expect(seeks).toEqual([]);
  });

  test("plays built chapters back to back and stops where the build has not reached", () => {
    const { player, publish, timeline, started, last, audio } = setup();
    player.choose("a", true);
    expect(player.tick()).toMatchObject({ now: 0, playback: "starting" });
    publish(timeline([4, 4], [done(4), null]));
    expect(started).toEqual([[0.1, 0]]);
    audio.advance(1.1);
    expect(player.tick()).toMatchObject({ now: 1, playback: "playing" });
    // Past the built chapters: the clock stops at the next chapter's start, with no special state.
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "playing" });
    publish(timeline([4, 4], [done(4), done(4)], false));
    expect(last()[1]).toBe(0);
    audio.advance(1.1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(5);
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 8, playback: "ended" });
  });

  test("while playing, when the browser stops the clock and starts it again, playback continues", () => {
    const { player, publish, timeline, started, audio } = setup();
    player.choose("a", true);
    publish(timeline([20], [done(20)], false));
    expect(started).toHaveLength(1);
    audio.advance(2.1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(2);
    // The tab goes to the background while it plays: the browser stops the clock.
    audio.set("suspended");
    // The player freezes at the position and asks the browser to start again.
    expect(audio.resumes.length).toBeGreaterThan(0);
    expect(player.tick()?.now).toBeCloseTo(2);
    expect(player.tick()?.playback).toBe("playing");
    // The tab comes back: the clock runs again, and playback continues with no click.
    audio.set("running");
    expect(started.length).toBeGreaterThan(1);
    expect(started.at(-1)?.[1]).toBeCloseTo(2);
    audio.advance(1.1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("after the browser stops the clock, a click starts it, and the player plays when it runs", () => {
    const { player, publish, timeline, started, audio } = setup();
    player.choose("a", true);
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
    expect(player.tick()?.playback).toBe("playing");
    // A click while it waits for the clock does not pause.
    player.toggle();
    expect(player.tick()?.playback).toBe("playing");
    audio.set("running");
    expect(started).toHaveLength(2);
    expect(started[1]?.[1]).toBeCloseTo(2);
    audio.advance(1.1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("a start of the clock out of a click waits, and each click asks the browser again", () => {
    const { player, publish, timeline, started, audio } = setup();
    // A zip opens after a drop: the player plays, out of a click, and the browser holds the clock.
    audio.set("suspended");
    player.choose("a", true);
    publish(timeline([4], [done(4)], false));
    expect(audio.resumes).toHaveLength(1);
    expect(player.tick()?.playback).toBe("starting");
    // A click on play asks again, while the first start still waits.
    player.toggle();
    expect(audio.resumes).toHaveLength(2);
    expect(player.tick()?.playback).toBe("starting");
    audio.set("running");
    expect(started).toHaveLength(1);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("unlock starts the clock when it does not run, and only then", () => {
    const { player, audio } = setup();
    player.unlock();
    expect(audio.resumes).toEqual([]);
    audio.set("suspended");
    player.unlock();
    expect(audio.resumes).toHaveLength(1);
  });

  test("a video chosen with no play stays paused at 0:00, shows its first frame, and plays on a click", () => {
    const { player, publish, timeline, started, shown, audio } = setup();
    // Before a click, the browser holds the clock.
    audio.set("suspended");
    player.choose("a", false);
    expect(audio.resumes).toEqual([]);
    expect(player.tick()).toMatchObject({ now: 0, playback: "paused" });
    publish(timeline([4, 4], [done(4), null]));
    expect(started).toEqual([]);
    expect(player.tick()).toMatchObject({ now: 0, playback: "paused" });
    expect(shown.at(-1)).toBe(0);
    player.play();
    expect(audio.resumes).toHaveLength(1);
    expect(player.tick()?.playback).toBe("starting");
    audio.set("running");
    expect(started).toEqual([[0.1, 0]]);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("a chosen video is starting until its first sound, then playing; a later wait stays playing", () => {
    const { player, publish, timeline, started } = setup();
    player.choose("a", true);
    expect(player.tick()?.playback).toBe("starting");
    publish(timeline([4, 4, 4], [null, null, null]));
    expect(player.tick()?.playback).toBe("starting");
    publish(timeline([4, 4, 4], [done(4), null, null]));
    expect(started).toHaveLength(1);
    expect(player.tick()?.playback).toBe("playing");
    // A seek into a chapter that is not loaded: it waits, with no state of its own.
    player.seek(9);
    expect(player.tick()).toMatchObject({ now: 9, playback: "playing" });
    // Another video starts again.
    player.choose("b", true);
    expect(player.tick()?.playback).toBe("starting");
  });

  test("it waits while a wanted chapter is not ready, and not while it plays, pauses or holds no clock", () => {
    const { player, publish, timeline, audio } = setup();
    player.choose("a", false);
    publish(timeline([4, 4, 4], [done(4), done(4), null]));
    // Paused: no wait.
    expect(player.tick()).toMatchObject({ waiting: false, chapter: 0 });
    // A click on a chapter that is ready: it plays at once, with no wait.
    player.chapter(4);
    expect(player.tick()).toMatchObject({ waiting: false, chapter: 1, playback: "playing" });
    // A click on a chapter that is not drawn: it waits until the build gives it.
    player.chapter(8);
    expect(player.tick()).toMatchObject({ waiting: true, chapter: 2 });
    publish(timeline([4, 4, 4], [done(4), done(4), done(4)]));
    expect(player.tick()).toMatchObject({ waiting: false, chapter: 2, playback: "playing" });
    // A pause during a wait: no wait.
    player.seek(0);
    publish(timeline([4, 4, 4], [null, null, done(4)]));
    expect(player.tick()?.waiting).toBe(true);
    player.pause();
    expect(player.tick()?.waiting).toBe(false);
    // The browser holds the clock: the page waits for a click, not for the build.
    audio.set("suspended");
    player.play();
    expect(player.tick()?.waiting).toBe(false);
    audio.set("running");
    publish(timeline([4, 4, 4], [null, null, done(4)]));
    expect(player.tick()?.waiting).toBe(true);
  });

  test("a late cue is a wait", () => {
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [halves(false)]));
    audio.advance(3);
    expect(player.tick()).toMatchObject({ now: 2, waiting: true });
    publish(timeline([4], [halves(true)]));
    expect(player.tick()?.waiting).toBe(false);
  });

  test("the last 2 s of a video play at once", () => {
    const { player, publish, timeline, last } = setup();
    player.choose("a", true);
    publish(timeline([4, 2], [done(4), done(2)]));
    player.seek(4);
    expect(last()[1]).toBe(0);
    expect(player.tick()).toMatchObject({ now: 4, playback: "playing" });
  });

  test("a seek starts again when 1 s is ready after the seek point", () => {
    const { player, publish, timeline, seeks, started, last } = setup();
    player.choose("a", true);
    publish(timeline([4, 10, 4], [null, null, null]));
    player.seek(13.5);
    expect(seeks).toEqual([{ chapter: 1, seconds: 9.5 }]);
    // Only 0.5 s is ready after the seek point.
    publish(timeline([4, 10, 4], [null, done(10), null]));
    expect(player.tick()).toMatchObject({ now: 13.5, playback: "starting" });
    expect(started).toEqual([]);
    publish(timeline([4, 10, 4], [null, done(10), done(4)]));
    // Chapter 1 from the seek point, then chapter 2 from its start.
    expect(started).toHaveLength(2);
    expect(started[0]?.[1]).toBeCloseTo(9.5);
    expect(last()[1]).toBe(0);
  });

  test("a seek past the end of a chapter that is shorter than its estimate moves into the next", () => {
    const { player, publish, timeline, last, shown } = setup();
    player.choose("a", true);
    publish(timeline([4, 10, 4], [null, null, null]));
    player.seek(10);
    // Chapter 1 is 5 s: second 10 is 1 s into chapter 2.
    publish(timeline([4, 5, 4], [null, done(5), null]));
    expect(player.tick()).toMatchObject({ now: 10, playback: "starting" });
    publish(timeline([4, 5, 4], [null, done(5), done(4)]));
    expect(last()[1]).toBeCloseTo(1);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a seek and the place of an edit are on the player's timeline, which the build's newer timeline does not change", () => {
    const { player, publish, timeline, seeks } = setup();
    player.choose("a", true);
    publish(timeline([4, 10, 4], [null, null, null]));
    expect(player.place()).toEqual({ chapter: 0, seconds: 0 });
    // The build drew chapter 1 and it is 5 s: second 10 is in chapter 2 of its timeline, and in
    // chapter 1 of the page's until the page takes the new timeline.
    player.seek(10);
    expect(seeks).toEqual([{ chapter: 1, seconds: 6 }]);
    expect(player.place()).toEqual({ chapter: 1, seconds: 6 });
    // The new timeline keeps the position in seconds: now it is in the next chapter.
    publish(timeline([4, 5, 4], [null, done(5), null]));
    expect(player.position()).toBe(10);
    expect(player.place()).toEqual({ chapter: 2, seconds: 1 });
  });

  test("the place is the start before a video is chosen", () => {
    const { player } = setup();
    expect(player.place()).toEqual({ chapter: 0, seconds: 0 });
  });

  test("a seek moves the clock, tells the build, and shows that chapter once built", () => {
    const { player, publish, timeline, seeks, started, shown } = setup();
    player.choose("a", true);
    publish(timeline([2, 2, 2], [null, null, null]));
    player.seek(4.5);
    expect(seeks).toEqual([{ chapter: 2, seconds: 0.5 }]);
    expect(player.tick()).toMatchObject({ now: 4.5, playback: "starting" });
    expect(shown.at(-1)).toBeNull();
    publish(timeline([2, 2, 2], [null, null, done(2)]));
    expect(started).toEqual([[0.1, 0.5]]);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a new sound of a chapter takes the place of the old one at the position", () => {
    const { player, publish, timeline, last, audio, loads } = setup();
    player.choose("a", true);
    publish(timeline([2, 2], [done(2), done(2)]));
    expect(loads).toEqual([0, 1]);
    audio.advance(2.6);
    expect(player.tick()?.now).toBeCloseTo(2.5);
    // Chapter 1's module changed: the build replaces it with a new drawing and a new sound.
    publish(timeline([2, 2], [done(2), done(2, 1)]));
    expect(loads).toEqual([0, 1, 1]);
    // The new audio of chapter 1 starts 0.1 s (LEAD) after now, at its place: the clock does not
    // move.
    expect(last()[1]).toBeCloseTo(0.6);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(2.5);
  });

  test("a state that does not change a chapter loads nothing", () => {
    const { player, publish, timeline, loads, started } = setup();
    player.choose("a", true);
    publish(timeline([2, 2], [done(2), done(1)]));
    expect(started).toHaveLength(2);
    publish(timeline([2, 2], [done(2), done(1)], false));
    expect(loads).toEqual([0, 1]);
    expect(started).toHaveLength(2);
  });

  test("the error of a failed import hides once the files import again", () => {
    const { player, publish, timeline, errors } = setup();
    player.choose("a", true);
    publish({ ...timeline([2], [done(2)]), errors: [failure("the import failed")] });
    expect(errors).toEqual(["the import failed"]);
    publish(timeline([2], [done(2)]));
    expect(errors).toEqual([]);
  });

  test("a not-in-playlist error shows a clear message and does not look like a build crash", () => {
    const { player, publish, timeline, errors, fails } = setup();
    player.choose("gone", false);
    publish({
      ...timeline([], [], false),
      errors: [{ ...failure("This video is not in the playlist (gone)."), code: NOT_IN_PLAYLIST_CODE }],
    });
    expect(fails).toEqual(["This video is not in the playlist."]);
    expect(errors).toEqual(["This video is not in the playlist (gone)."]);
  });
});

describe("the player with cues", () => {
  test("the picture of a drawn chapter shows with no sound, also when paused", () => {
    const { player, publish, timeline, started, shown, loads } = setup();
    player.choose("a", true);
    player.pause();
    publish(timeline([4], [{ length: 4, cues: [{ at: 0, length: 4, spoken: false }] }]));
    expect(loads).toEqual([0]);
    expect(player.tick()).toMatchObject({ now: 0, playback: "paused" });
    expect(shown.at(-1)).toBe(0);
    expect(started).toEqual([]);
  });

  test("the start rule: it waits while the cue at the position has no sound, and starts when 1 s is ready", () => {
    const { player, publish, timeline, started } = setup();
    player.choose("a", true);
    publish(timeline([4], [twoCues(false, false)]));
    expect(started).toEqual([]);
    // Only 0.5 s is ready.
    publish(timeline([4], [twoCues(true, false)]));
    expect(started).toEqual([]);
    // No sound of this video yet: it is starting.
    expect(player.tick()).toMatchObject({ now: 0, playback: "starting" });
    publish(timeline([4], [twoCues(true, true)]));
    // One voice: the audio of the chapter.
    expect(started).toEqual([[0.1, 0]]);
  });

  test("no video plays before the stems of its music load, and the indicator says that the music loads", () => {
    const { player, publish, timeline, started, audio } = setup();
    player.choose("a", true);
    // The chapter is drawn and spoken, and the stems load: no audio yet.
    publish(timeline([4], [{ ...done(4), audio: false }], true, false));
    expect(started).toEqual([]);
    expect(player.tick()).toMatchObject({ playback: "starting", waiting: true, loading: false, music: true });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ playback: "starting", loading: true, music: true });
    // The stems are loaded: the build mixes the chapter, and it plays.
    publish(timeline([4], [done(4)]));
    expect(started).toEqual([[expect.closeTo(0.3), 0]]);
    expect(player.tick()).toMatchObject({ playback: "playing", loading: false, music: false });
  });

  test("a wait for a chapter says only that it loads", () => {
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [null]));
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ loading: true, music: false });
  });

  test("stems that do not load: the build fails, and the player does not wait for them", () => {
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish({
      ...timeline([4], [{ ...done(4), audio: false }], false, false),
      errors: [failure("The music could not load: HTTP 404")],
    });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ playback: "starting", waiting: false, loading: false, music: false });
  });

  test("the audio of a chapter plays on under the next chapter, also when the build drops the chapter", () => {
    const { player, publish, timeline, started, stopped, audio } = setup();
    player.choose("a", true);
    // Chapter 0 has 1 s of music after its end: it crossfades into chapter 1.
    publish(timeline([4, 4], [{ ...done(4), tail: 1 }, done(4)]));
    expect(started).toEqual([
      [0.1, 0],
      [4.1, 0],
    ]);
    audio.advance(4.3);
    player.tick();
    // The build keeps chapters 1 and 2: it drops chapter 0, whose last second still plays.
    publish(timeline([4, 4], [null, done(4)]));
    expect(stopped).toEqual([]);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("a seek into the first second of a chapter also plays the last second of the chapter before", () => {
    const { player, publish, timeline, started } = setup();
    player.choose("a", false);
    publish(timeline([4, 4], [{ ...done(4), tail: 1 }, done(4)]));
    player.seek(4.5);
    player.play();
    expect(started.map(([, offset]) => offset)).toEqual([expect.closeTo(4.5), expect.closeTo(0.5)]);
  });

  test("silence between cues is ready when its chapter is drawn", () => {
    const { player, publish, timeline, started, audio } = setup();
    player.choose("a", true);
    publish(
      timeline(
        [10],
        [
          {
            length: 10,
            cues: [
              { at: 0, length: 1, spoken: true },
              { at: 6, length: 4, spoken: false },
            ],
          },
        ],
      ),
    );
    player.seek(2);
    // From second 2, the silence to second 6 is ready: it plays, with no voice.
    expect(started).toHaveLength(1);
    audio.advance(1.1);
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("a late cue: the clock stops at its start, and playback starts again when its sound comes", () => {
    const { player, publish, timeline, started, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [halves(false)]));
    expect(started).toEqual([[0.1, 0]]);
    audio.advance(3);
    expect(player.tick()).toMatchObject({ now: 2, playback: "playing" });
    audio.advance(1);
    expect(player.tick()).toMatchObject({ now: 2, playback: "playing" });
    publish(timeline([4], [halves(true)]));
    expect(started).toHaveLength(2);
    expect(started[1]?.[0]).toBeCloseTo(4.1);
    expect(started[1]?.[1]).toBeCloseTo(2);
    audio.advance(0.6);
    expect(player.tick()?.now).toBeCloseTo(2.5);
  });

  test("a cue spoken while its chapter plays: the new audio takes the place of the old one, and the clock does not move", () => {
    const { player, publish, timeline, started, stopped, falls, rises, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [halves(false)]));
    audio.advance(0.5);
    publish(timeline([4], [halves(true)]));
    // The audios are the same up to the new cue: the voice that plays stops at the place of the
    // new cue, and a block of the new audio continues it there, sample for sample, with no fall
    // and no rise.
    expect(started).toEqual([
      [0.1, 0],
      [expect.closeTo(2.1), expect.closeTo(2)],
    ]);
    expect(stopped).toEqual([0]);
    expect(falls).toEqual([[expect.closeTo(2.1), 0]]);
    expect(rises).toEqual([0.01, 0]);
    expect(player.tick()?.now).toBeCloseTo(0.4);
    audio.advance(3.7);
    expect(player.tick()).toMatchObject({ now: 4, playback: "ended" });
  });

  test("cues spoken one after the other while the chapter plays: one timeline of blocks, each from the sample where the one before stops", () => {
    const { player, publish, timeline, started, falls, rises, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [quarters(2)]));
    audio.advance(0.3);
    player.tick();
    publish(timeline([4], [quarters(3)]));
    audio.advance(0.3);
    player.tick();
    publish(timeline([4], [quarters(4)]));
    // Block 0 from 0.1 s, block 1 at the place of cue 2 (2 s), block 2 at the place of cue 3.
    expect(started).toEqual([
      [0.1, 0],
      [expect.closeTo(2.1), expect.closeTo(2)],
      [expect.closeTo(3.1), expect.closeTo(3)],
    ]);
    // Each block stops where the next one starts, with no fall; no block rises but the first.
    expect(falls).toEqual([
      [expect.closeTo(2.1), 0],
      [expect.closeTo(3.1), 0],
    ]);
    expect(rises).toEqual([0.01, 0, 0]);
    audio.advance(3.6);
    expect(player.tick()).toMatchObject({ playback: "ended" });
  });

  test("the picture and the time follow the audio time at the speaker, and skip to it after a late frame", () => {
    const { player, publish, timeline, frames, audio } = setup();
    audio.latency = 0.2;
    player.choose("a", true);
    publish(timeline([4], [done(4)]));
    // The sound starts at audio time 0.1; the speaker plays it 0.2 s later.
    audio.advance(0.3);
    expect(player.tick()?.now).toBeCloseTo(0);
    audio.advance(0.5);
    expect(player.tick()?.now).toBeCloseTo(0.5);
    // A frame 1.5 s late: the picture shows the frame of the sound, and skips the frames between.
    audio.advance(1.5);
    expect(player.tick()?.now).toBeCloseTo(2);
    expect(frames.at(-1)).toBeCloseTo(2 * 60);
    // The scheduled sound is on the clock: the position that the build gets is 0.2 s ahead.
    expect(player.position()).toBeCloseTo(2.2);
  });

  test("a new audio of a chapter that has not started: its old voice plays up to the new cue, and a block of the new audio continues it", () => {
    const { player, publish, timeline, started, falls, rises } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4), halves(false)]));
    expect(started).toEqual([
      [0.1, 0],
      [4.1, 0],
    ]);
    publish(timeline([4, 4], [done(4), halves(true)]));
    // The old voice plays up to the new cue, and a block of the new audio continues it there.
    expect(falls).toEqual([[expect.closeTo(6.1), 0]]);
    expect(started[2]).toEqual([expect.closeTo(6.1), expect.closeTo(2)]);
    expect(rises).toEqual([0.01, 0.01, 0]);
  });

  test("a chapter before the position gets its drawing: the position moves with its chapter, and no voice changes", () => {
    const { player, publish, timeline, started, stopped, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [null, null]));
    player.seek(5);
    publish(timeline([4, 4], [null, done(4)]));
    expect(started).toEqual([[0.1, 1]]);
    audio.advance(0.6);
    expect(player.position()).toBeCloseTo(5.5);
    // Chapter 0 is 3 s, not 4: chapter 1 starts at 3.
    publish(timeline([3, 4], [{ length: 3, cues: [{ at: 0, length: 3, spoken: false }] }, done(4)]));
    expect(player.position()).toBeCloseTo(4.5);
    expect(started).toHaveLength(1);
    expect(stopped).toEqual([]);
  });

  test("an edit of a picture alone: the new picture loads, and no voice changes", () => {
    const { player, publish, timeline, started, stopped, loads, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4)]));
    audio.advance(1);
    publish(timeline([4], [{ ...done(4), picture: 1 }]));
    expect(loads).toEqual([0, 0]);
    expect(started).toHaveLength(1);
    expect(stopped).toEqual([]);
  });

  test("an edit that moves a scheduled sound: it plays again from the position, with the cross-fade", () => {
    const { player, publish, timeline, started, stopped, falls, rises, audio } = setup();
    player.choose("a", true);
    publish(timeline([6], [moved(3)]));
    expect(started).toHaveLength(1);
    audio.advance(1.1);
    // The second cue starts 1 s later: a wait before it.
    publish(timeline([7], [{ ...moved(4), length: 7 }]));
    expect(stopped).toEqual([0]);
    expect(falls.map(([, fade]) => fade)).toEqual([0.05]);
    expect(started.slice(1).map(([at, offset]) => [at, offset])).toEqual([[expect.closeTo(1.2), expect.closeTo(1)]]);
    expect(rises.slice(1)).toEqual([0.05]);
  });

  test("a cue that loses its sound: its voice fades out, and the clock waits for the new sound", () => {
    const { player, publish, timeline, stopped, started, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4)]));
    audio.advance(1.1);
    publish(timeline([4], [{ length: 4, cues: [{ at: 0, length: 4, spoken: false, version: 1 }], picture: 1 }]));
    expect(stopped).toEqual([0]);
    audio.advance(1);
    expect(player.tick()).toMatchObject({ playback: "playing" });
    expect(player.tick()?.now).toBeCloseTo(1);
    publish(timeline([4], [done(4, 1)]));
    expect(started).toHaveLength(2);
    expect(started[1]?.[1]).toBeCloseTo(1);
  });
});

describe("the sound has no clicks", () => {
  test("each voice rises from 0 at its start, and a pause makes it fall to 0 from the clock's time", () => {
    const { player, publish, timeline, rises, falls, audio } = setup();
    player.choose("a", true);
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

  test("a new sound of the cue that plays cross-fades with it, at the position", () => {
    const { player, publish, timeline, started, rises, stopped, falls, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4)], false));
    audio.advance(2.1);
    // New words in the chapter: the old voice falls while the new one rises, at the same time
    // and at the same place.
    publish(timeline([4], [done(4, 1)], false));
    expect(stopped).toEqual([0]);
    expect(falls[0]?.[0]).toBeCloseTo(2.2);
    expect(falls[0]?.[1]).toBe(0.05);
    expect(started[1]?.[0]).toBeCloseTo(2.2);
    expect(started[1]?.[1]).toBeCloseTo(2.1);
    expect(rises[1]).toBe(0.05);
  });
});

describe("the chapter window", () => {
  test("when playback enters the next chapter, the player notifies the build once and drops old drawings via view.remove", () => {
    const { player, publish, timeline, seeks, loads, removed, stopped, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4, 4], [done(4), done(4), null]));
    expect(loads).toEqual([0, 1]);
    audio.advance(2.1);
    player.tick();
    expect(seeks).toEqual([]);
    // Cross into chapter 1: notifies the build once.
    audio.advance(2.05);
    player.tick();
    expect(seeks).toHaveLength(1);
    expect(seeks[0]?.chapter).toBe(1);
    expect(seeks[0]?.seconds).toBeCloseTo(0.05);
    // Subsequent ticks in chapter 1 do not notify again.
    audio.advance(1);
    player.tick();
    expect(seeks).toHaveLength(1);
    // Build drops chapter 0 and adds chapter 2: view.remove(0) runs, no voice stops.
    publish(timeline([4, 4, 4], [null, done(4), done(4)], false));
    expect(removed).toEqual([0]);
    expect(loads).toEqual([0, 1, 2]);
    expect(stopped).toEqual([]);
    // Playback keeps advancing through chapter 1 and into chapter 2 without snapping back to 0.
    audio.advance(2);
    const mid = player.tick();
    expect(mid?.playback).toBe("playing");
    expect(mid?.now).toBeCloseTo(7.05);
    audio.advance(1);
    const ch2 = player.tick();
    expect(ch2?.playback).toBe("playing");
    expect(ch2?.now).toBeCloseTo(8.05);
    expect(seeks).toHaveLength(2);
    expect(seeks[1]?.chapter).toBe(2);
  });

  test("dropping the previous chapter at the exact chapter boundary does not cross-fade the playing audio", () => {
    const { player, publish, timeline, seeks, stopped, removed, audio } = setup();
    player.choose("a", true);
    publish(timeline([2, 2, 2], [done(2), done(2), null]));
    // Advance to the exact boundary of chapter 1 (2.0 s after LEAD 0.1 s: 2.1 - 0.1 === 2.0).
    audio.advance(2.1);
    player.tick();
    expect(seeks).toEqual([{ chapter: 1, seconds: 0 }]);
    publish(timeline([2, 2, 2], [null, done(2), done(2)], false));
    expect(removed).toEqual([0]);
    expect(stopped).toEqual([]);
  });

  test("playing again after the video ended notifies the build to move back to chapter 0", () => {
    const { player, publish, timeline, seeks, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4), done(4)], false));
    audio.advance(4.5);
    player.tick();
    expect(seeks).toHaveLength(1);
    expect(seeks[0]?.chapter).toBe(1);
    audio.advance(4.5);
    expect(player.tick()?.playback).toBe("ended");
    player.play();
    expect(seeks).toHaveLength(2);
    expect(seeks[1]).toEqual({ chapter: 0, seconds: 0 });
  });
});
