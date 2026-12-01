// The player: one video, played while it is built.
//
// The build computes the timeline (`progress`: the chapters with their start seconds and
// narrated seconds, the video's `duration`, the `ready` spans), the status line and the error,
// and decides what to build next; the player only plays, and reports seeks and its position.
// Each built chapter's narration is scheduled at its chapter's start on one audio clock, so
// consecutive chapters play with no gap, and on every animation frame the view shows the
// Lottie frame of the chapter at the clock's time.
//
// The build publishes a chapter while it is narrated: its first cues. The player plays a
// chapter up to its narrated end (the length of its WAV), and waits there, like a video that
// buffers. It starts, and continues after a wait, when `BUFFER` seconds are ready after the
// position (complete chapters, then the narrated part of the next one), when the rest of the
// video is ready, or when the build stopped. When a longer part of a chapter arrives, the
// player replaces its picture (the old frames are the same) and schedules only the new sound:
// from the old end, at the old end's clock time.
//
// The player follows the build also after it ends. After an edit, the build makes chapters
// again and its progress carries a "changed" event with each chapter's revision: the player
// drops each chapter whose revision is new, loads it again once it is built, and keeps the
// position.

import type { Capabilities } from "@beff/diy";

import type { TimelineChapter } from "./types.ts";
import type {
  AudioCapability,
  BuildCapability,
  ClockCapability,
  VideosCapability,
  Sound,
  Voice,
} from "./capabilities.ts";
import type { LottieAnimation } from "./capabilities.ts";
import { chapterAt, samples } from "./timeline.ts";

/** How often the player asks for the build's progress, in milliseconds. */
const POLL_MS = 500;
/** Seconds between scheduling and the first sample, so no chapter starts late. */
const LEAD = 0.03;
/** Playback starts, or continues after a wait, when this many seconds are ready after the
 * position. */
const BUFFER = 3;

export type PlayerCapabilities = Capabilities<AudioCapability | BuildCapability | ClockCapability | VideosCapability>;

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
  fail(message: string, detail?: string): void;
  /** Hides the error. */
  recover(): void;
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
  sound: Sound;
  frames: number;
  fps: number;
  /** The seconds of its narration: the length of its WAV. */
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
  /** The part of each chapter last asked for (its narrated seconds and whether it is complete),
   * or undefined. */
  requested: (string | undefined)[];
  /** The revision of each chapter as loaded (0 when the build has not changed it). */
  revisions: number[];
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

  const silence = (): void => {
    for (const voice of voices) voice.stop();
    voices = [];
    running = false;
    through = -1;
  };

  /** Schedules loaded chapter `index` at its chapter's start. */
  const queue = (current: Video, index: number): void => {
    const sound = current.loaded[index]?.sound;
    const start = current.chapters[index]?.start ?? 0;
    through = index;
    if (!sound || start + sound.duration <= anchor) return;
    voices.push(sound.start(anchorAt + Math.max(0, start - anchor), Math.max(0, anchor - start)));
  };

  /** Schedules the loaded chapters from `index` on, up to the first partial one. */
  const queueFrom = (current: Video, index: number): void => {
    for (let i = index; current.loaded[i]; i++) {
      queue(current, i);
      if (current.loaded[i]?.complete !== true) return;
    }
  };

  /** Plays from `anchor`: its chapter and the loaded ones after it. From a stop, it waits until
   * `BUFFER` seconds are ready, the rest of the video is ready or the build stopped. */
  const schedule = (): void => {
    const resumed = running;
    silence();
    if (!video) return;
    const current = video;
    const index = chapterAt(current.chapters, anchor);
    if (!playing || !current.loaded[index]) return;
    const { end, whole } = playable(current, index);
    if (anchor >= end) return;
    if (!resumed && end - anchor < BUFFER && !whole && current.building) return;
    anchorAt = capabilities.audio.now() + LEAD;
    running = true;
    queueFrom(current, index);
  };

  const play = (): void => {
    if (!video) return;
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
    void capabilities.build.seek(current.name, anchor);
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

  /** Loads built chapter `index` (all of it, or its first cues), then plays it if playback
   * waits for it. A longer part of a chapter that plays adds only its new sound. */
  const load = async (current: Video, index: number): Promise<void> => {
    const revision = current.revisions[index] ?? 0;
    const files = await capabilities.videos.chapter(current.name, index);
    // The build stopped before this chapter: its progress shows why.
    if (files === null) {
      current.requested[index] = undefined;
      return;
    }
    const decoded = samples(files.wav);
    if (current !== video) return;
    if ((current.revisions[index] ?? 0) !== revision) {
      // The chapter changed meanwhile: these files may be old. Ask again.
      current.requested[index] = undefined;
      return;
    }
    // The narrated seconds come from the WAV: the Lottie can be longer.
    const narrated = decoded.samples.length / decoded.rate;
    const old = current.loaded[index];
    // Of one revision, only a longer part replaces a loaded chapter.
    if (old && narrated <= old.narrated && (old.complete || !files.complete)) return;
    const sound = capabilities.audio.sound(decoded.samples, decoded.rate);
    const frames = view.add(index, files.animation);
    const chapter: Loaded = { sound, frames, fps: files.animation.fr, narrated, complete: files.complete };
    current.loaded[index] = chapter;
    if (!running) {
      if (playing) schedule();
      return;
    }
    if (old && index === through) {
      // The chapter that plays grew: its new sound from the old end, at the old end's time.
      const when = anchorAt + (current.chapters[index]?.start ?? 0) + old.narrated - anchor;
      if (when - capabilities.audio.now() <= LEAD) {
        anchor = position();
        schedule();
        return;
      }
      voices.push(sound.start(when, old.narrated));
      if (chapter.complete) queueFrom(current, index + 1);
    } else if (index === through + 1 && current.loaded[through]?.complete === true) {
      queueFrom(current, index);
    }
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

  /** Follows the build until the viewer chooses another video: the timeline, the status line,
   * errors and changes; loads each chapter once it is built. */
  const follow = async (current: Video): Promise<void> => {
    await capabilities.build.watch(current.name);
    for (;;) {
      const progress = await capabilities.build.progress(current.name, position());
      if (current !== video) return;
      current.building = progress.building;
      let dropped = false;
      progress.changed?.revisions.forEach((revision, index) => {
        if (revision === (current.revisions[index] ?? 0)) return;
        current.revisions[index] = revision;
        current.loaded[index] = undefined;
        current.requested[index] = undefined;
        dropped = true;
      });
      if (running && dropped) {
        anchor = position();
        schedule();
      }
      const chapters = progress.chapters ?? [];
      current.duration = progress.duration ?? 0;
      current.ready = progress.ready ?? [];
      if (JSON.stringify(chapters) !== JSON.stringify(current.chapters)) {
        const moved = chapters.some((chapter, i) => chapter.start !== current.chapters[i]?.start);
        if (moved) retime(current, chapters);
        else current.chapters = chapters;
        view.chapters(chapters, current.duration);
      }
      chapters.forEach((chapter, index) => {
        const part = `${String(chapter.narrated)}${chapter.complete ? " complete" : ""}`;
        if (!chapter.ready || current.requested[index] === part) return;
        current.requested[index] = part;
        void load(current, index);
      });
      if (playing && !running) schedule();
      view.status(progress.status ?? "");
      if (progress.error) view.fail("The video could not be built.", progress.error);
      else if (current.failed) view.recover();
      current.failed = progress.error !== undefined;
      view.build(progress.error ? "failed" : progress.building ? "running" : "done");
      await capabilities.clock.sleep(POLL_MS);
    }
  };

  return {
    choose: (name) => {
      capabilities.audio.unlock();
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
        requested: [],
        revisions: [],
        failed: false,
        building: true,
      };
      video = current;
      view.build("running");
      void follow(current);
    },
    toggle: () => {
      capabilities.audio.unlock();
      if (playing) pause();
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
