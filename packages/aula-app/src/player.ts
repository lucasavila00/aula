// The player: one video, played while it is built.
//
// The build computes the timeline (the chapters with their start seconds, the video's
// `duration`, the `ready` spans), the status line and the errors, and decides what to build
// next; the player only plays, and reports seeks and its position. It watches the state of the
// build: the build gives the new state after each change. Each built chapter's narration is
// scheduled at its chapter's start on one audio clock, so consecutive chapters play with no
// gap, and on every animation frame the view shows the Lottie frame of the chapter at the
// clock's time.
//
// The build publishes a chapter while it is narrated: its first cues. The player plays a
// chapter up to its narrated end (the length of its samples), and waits there, like a video
// that buffers. It starts, and continues after a wait, when `BUFFER` seconds are ready after the
// position (complete chapters, then the narrated part of the next one), when the rest of the
// video is ready, or when the build stopped. A chapter changes when the build replaces it. When
// a longer part of a chapter arrives (the same revision), the player replaces its picture (the
// old frames are the same) and schedules only the new sound: from the old end, at the old end's
// clock time, after the old sound, with no restart.
//
// After an edit, the build makes chapters again and replaces each chapter that differs with a
// new revision: the player plays the new one from the same position, and the old sound fades out
// while the new one fades in (`CROSS`).
//
// No sound starts or stops at full level: that is an audible click. Each voice rises from 0 when
// it starts and falls to 0 before it stops (`FADE`, the `Voice` of capabilities.ts). The player
// schedules each start `LEAD` seconds ahead, so the audio thread has it before its time.
//
// The browser can stop the audio clock (a page in the background, a call). The player schedules
// sound only on a clock that runs. Each play, and each click on the controls while it plays,
// starts the clock again, and the player schedules when the clock runs. A clock that does not
// start is an error: it goes up to the page's error handler.

import type { Capabilities } from "@beff/diy";
import type { Diagnostic } from "@beff/aula/text";

import type { BuildCapability, BuildState, BuiltChapter, LottieAnimation, TimelineChapter } from "@beff/aula-project";
import type { AudioCapability, Sound, Voice } from "./capabilities.ts";
import { chapterAt } from "./timeline.ts";

/** Seconds between scheduling and the first sample, so no chapter starts late: the audio thread
 * takes the new sources before their time, also when the page's thread is a little late. */
const LEAD = 0.1;
/** Seconds of the rise of a voice at its start and of its fall at its stop: no click. */
const FADE = 0.01;
/** Seconds of the cross-fade when a new revision of a chapter replaces words that play. */
const CROSS = 0.05;
/** Playback starts, or continues after a wait, when this many seconds are ready after the
 * position. */
const BUFFER = 3;

/** True when two timeline chapters show the same. */
const same = (a: TimelineChapter, b: TimelineChapter | undefined): boolean =>
  a.title === b?.title && a.start === b.start && a.complete === b.complete;

export type PlayerCapabilities = Capabilities<AudioCapability | BuildCapability>;

/** What the player shows: the pictures, the chapters, the status line and errors. */
export interface View {
  /** Adds chapter `index`'s animation, hidden; its frame count. */
  add(index: number, animation: LottieAnimation): number;
  /** Shows frame `frame` of chapter `index`, or no picture (null). */
  show(index: number | null, frame: number): void;
  /** Removes every picture, chapter and error. */
  clear(): void;
  chapters(chapters: readonly TimelineChapter[], duration: number): void;
  status(text: string): void;
  fail(message: string, diagnostics?: readonly Diagnostic[]): void;
  /** Hides the error. */
  recover(): void;
  /** Shows the warnings of the built chapters (none: hides them). */
  warn(diagnostics: readonly Diagnostic[]): void;
  build(state: "running" | "failed" | "done"): void;
}

/** The state of the player at one animation frame. */
export interface Moment {
  now: number;
  duration: number;
  ready: readonly (readonly [number, number])[];
  playback: "playing" | "waiting" | "paused" | "ended";
}

interface Loaded {
  /** The build's chapter that it plays. */
  source: BuiltChapter;
  sound: Sound;
  frames: number;
  fps: number;
  /** The seconds of its narration: the length of its samples. */
  narrated: number;
  /** True when all its cues are loaded. */
  complete: boolean;
}

/** The video being watched: its name, the build's timeline and, per built chapter loaded so
 * far (by index), its sound and picture. */
interface Video {
  name: string;
  chapters: TimelineChapter[];
  duration: number;
  ready: [number, number][];
  loaded: (Loaded | undefined)[];
  /** True while the page shows the build's error. */
  failed: boolean;
  /** True while the build runs. */
  building: boolean;
}

/** The controls of the player. */
export interface Player {
  /** Starts watching `name`. Call it inside the click: it unlocks the sound. */
  choose(name: string): void;
  toggle(): void;
  play(): void;
  pause(): void;
  /** Seeks to video second `seconds`; the build makes that chapter next. */
  seek(seconds: number): void;
  /** Seeks to a chapter's start and plays. */
  chapter(start: number): void;
  /** Advances to this animation frame: shows its picture; null before a video is chosen. */
  tick(): Moment | null;
}

export function createPlayer(capabilities: PlayerCapabilities, view: View): Player {
  let video: Video | null = null;
  /** The clock: video second `anchor` at audio time `anchorAt` while `running`. */
  let anchor = 0;
  let anchorAt = 0;
  let running = false;
  /** The last chapter scheduled while running. */
  let through = -1;
  /** True while the viewer wants playback (it may wait for the build). */
  let playing = false;
  let ended = false;
  let voices: Voice[] = [];

  const position = (): number => (running ? anchor + Math.max(0, capabilities.audio.now() - anchorAt) : anchor);

  /** Where the loaded part from chapter `index` on ends: the complete chapters, then the
   * narrated part of the next one; `whole` when it is the end of the video. */
  const playable = (current: Video, index: number): { end: number; whole: boolean } => {
    for (; ; index++) {
      const chapter = current.loaded[index];
      const start = current.chapters[index]?.start;
      if (start === undefined) return { end: current.duration, whole: true };
      if (!chapter) return { end: start, whole: false };
      if (!chapter.complete) return { end: start + chapter.narrated, whole: false };
    }
  };
  const playableFrom = (current: Video, index: number): number => playable(current, index).end;

  /** Fades out every voice from audio time `at` in `fade` seconds. */
  const silence = (at = capabilities.audio.now(), fade = FADE): void => {
    for (const voice of voices) voice.stop(at, fade);
    voices = [];
    running = false;
    through = -1;
  };

  /** Schedules loaded chapter `index` at its chapter's start; its sound rises in `fade`
   * seconds. */
  const queue = (current: Video, index: number, fade: number): void => {
    const sound = current.loaded[index]?.sound;
    const start = current.chapters[index]?.start ?? 0;
    through = index;
    if (!sound || start + sound.duration <= anchor) return;
    voices.push(sound.start(anchorAt + Math.max(0, start - anchor), Math.max(0, anchor - start), fade));
  };

  /** Schedules the loaded chapters from `index` on, up to the first partial one. */
  const queueFrom = (current: Video, index: number, fade = FADE): void => {
    for (let i = index; current.loaded[i]; i++) {
      queue(current, i, fade);
      if (current.loaded[i]?.complete !== true) return;
    }
  };

  /** Plays from `anchor`: its chapter and the loaded ones after it. From a stop, it waits until
   * `BUFFER` seconds are ready, the rest of the video is ready or the build stopped. The voices
   * that play fade out while the new ones fade in, in `fade` seconds. */
  const schedule = (fade = FADE): void => {
    const resumed = running;
    const at = capabilities.audio.now() + LEAD;
    silence(at, fade);
    if (!video || !capabilities.audio.running()) return;
    const current = video;
    const index = chapterAt(current.chapters, anchor);
    if (!playing || !current.loaded[index]) return;
    const { end, whole } = playable(current, index);
    if (anchor >= end) return;
    if (!resumed && end - anchor < BUFFER && !whole && current.building) return;
    anchorAt = at;
    running = true;
    queueFrom(current, index, fade);
  };

  /** The start of the clock in progress, if any. */
  let waking: Promise<void> | null = null;
  /** Starts the clock when it does not run. Call it inside a click. A failure is not caught: it
   * goes up to the page's error handler. */
  const wake = (): void => {
    if (waking || capabilities.audio.running()) return;
    waking = capabilities.audio.resume().finally(() => {
      waking = null;
    });
  };
  // The clock runs again: play from the position.
  capabilities.audio.changed(() => {
    if (playing && !running && capabilities.audio.running()) schedule();
  });

  const play = (): void => {
    if (!video) return;
    wake();
    // It plays already: the clock starts, and the sound scheduled on it plays.
    if (playing) return;
    if (ended) anchor = 0;
    ended = false;
    playing = true;
    schedule();
  };

  const pause = (): void => {
    anchor = position();
    playing = false;
    silence();
  };

  const seek = (seconds: number): void => {
    if (!video) return;
    const current = video;
    anchor = Math.min(Math.max(seconds, 0), current.duration);
    ended = false;
    capabilities.build.seek(current.name, anchor);
    if (playing) wake();
    // A seek starts again: it waits for the buffer after the new position.
    silence();
    schedule();
  };

  /** Shows the frame of video second `now`, or nothing while its chapter is not built. */
  const draw = (current: Video, now: number): void => {
    const index = chapterAt(current.chapters, now);
    const chapter = current.loaded[index];
    if (!chapter) {
      view.show(null, 0);
      return;
    }
    const frame = (now - (current.chapters[index]?.start ?? 0)) * chapter.fps;
    view.show(index, Math.min(Math.max(frame, 0), chapter.frames - 1));
  };

  /** Takes chapter `index` of the build (all of it, or its first cues; undefined: none). A
   * longer part of a chapter that plays adds only its new sound; a new revision of a scheduled
   * chapter plays again from the position. */
  const take = (current: Video, index: number, chapter: BuiltChapter | undefined): void => {
    const old = current.loaded[index];
    if (!chapter) {
      current.loaded[index] = undefined;
      if (running && old && index <= through) {
        anchor = position();
        schedule();
      }
      return;
    }
    const sound = capabilities.audio.sound(chapter.samples, chapter.rate);
    const frames = view.add(index, chapter.animation);
    // The narrated seconds come from the samples: the Lottie can be longer.
    const narrated = chapter.samples.length / chapter.rate;
    const loaded: Loaded = {
      source: chapter,
      sound,
      frames,
      fps: chapter.animation.fr,
      narrated,
      complete: chapter.complete,
    };
    current.loaded[index] = loaded;
    if (!running) return;
    if (old && old.source.revision !== chapter.revision) {
      // New words in a chapter that is scheduled: the new revision plays from the position, and
      // cross-fades with the old one.
      if (index <= through) {
        anchor = position();
        schedule(CROSS);
        return;
      }
    } else if (old && index === through) {
      // The chapter that plays grew: its new sound from the old end, at the old end's time, after
      // the old sound, with no restart.
      const when = anchorAt + (current.chapters[index]?.start ?? 0) + old.narrated - anchor;
      if (when <= capabilities.audio.now()) {
        // The old sound ended already: play again from the position.
        anchor = position();
        schedule();
        return;
      }
      voices.push(sound.start(when, old.narrated, FADE));
      if (loaded.complete) queueFrom(current, index + 1);
      return;
    }
    if (index === through + 1 && current.loaded[through]?.complete === true) queueFrom(current, index);
  };

  /** Takes the build's new timeline, keeping the clock in the chapter it plays. When only
   * chapters after the scheduled ones moved, the sound that plays stays. */
  const retime = (current: Video, chapters: TimelineChapter[]): void => {
    const now = position();
    const index = current.chapters.length ? chapterAt(current.chapters, now) : 0;
    const offset = now - (current.chapters[index]?.start ?? 0);
    const kept = running && chapters.slice(0, through + 1).every((c, i) => c.start === current.chapters[i]?.start);
    current.chapters = chapters;
    if (kept) return;
    anchor = (chapters[index]?.start ?? 0) + offset;
    if (running) schedule();
  };

  /** Takes the build's new state: the timeline, the chapters, the status line and errors. */
  const update = (current: Video, state: BuildState): void => {
    current.building = state.building;
    current.duration = state.duration;
    current.ready = state.ready;
    const timeline = state.timeline;
    if (timeline.length !== current.chapters.length || !timeline.every((c, i) => same(c, current.chapters[i]))) {
      const moved = timeline.some((chapter, i) => chapter.start !== current.chapters[i]?.start);
      if (moved) retime(current, timeline);
      else current.chapters = timeline;
      view.chapters(timeline, current.duration);
    }
    const count = Math.max(state.chapters.length, current.loaded.length);
    for (let index = 0; index < count; index++) {
      const chapter = state.chapters[index];
      if (chapter !== current.loaded[index]?.source) take(current, index, chapter);
    }
    if (playing && !running) schedule();
    view.status(state.status);
    if (state.errors.length > 0) view.fail("The video could not be built.", state.errors);
    else if (current.failed) view.recover();
    view.warn(state.warnings);
    current.failed = state.errors.length > 0;
    view.build(state.errors.length > 0 ? "failed" : state.building ? "running" : "done");
  };

  return {
    choose: (name) => {
      wake();
      silence();
      view.clear();
      anchor = 0;
      ended = false;
      playing = true;
      const current: Video = {
        name,
        chapters: [],
        duration: 0,
        ready: [],
        loaded: [],
        failed: false,
        building: true,
      };
      video = current;
      view.build("running");
      capabilities.build.watch(name, {
        changed: (state) => {
          if (current === video) update(current, state);
        },
        position,
      });
    },
    toggle: () => {
      // While the browser holds the clock, a click starts it again: it does not pause.
      if (playing && capabilities.audio.running()) pause();
      else play();
    },
    play,
    pause,
    seek,
    chapter: (start) => {
      seek(start);
      if (!playing) play();
    },
    tick: () => {
      if (!video) return null;
      const current = video;
      let now = position();
      if (running && now >= playableFrom(current, chapterAt(current.chapters, anchor))) {
        anchor = playableFrom(current, chapterAt(current.chapters, anchor));
        silence();
        now = anchor;
      }
      const last = current.chapters.length - 1;
      if (playing && !running && last >= 0 && current.loaded[last]?.complete === true && anchor >= current.duration) {
        playing = false;
        ended = true;
      }
      draw(current, now);
      return {
        now,
        duration: current.duration,
        ready: current.ready,
        playback: ended
          ? "ended"
          : !playing
            ? "paused"
            : running && capabilities.audio.running()
              ? "playing"
              : "waiting",
      };
    },
  };
}
