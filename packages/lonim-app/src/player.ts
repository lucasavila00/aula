// The player: one video, played while it is built.
//
// The build computes the timeline (`progress`: the chapters with their start seconds, the
// video's `duration`, the `ready` spans), the status line and the error, and decides what to
// build next; the player only plays, and reports seeks. Each built chapter's narration is
// scheduled at its chapter's start on one audio clock, so consecutive chapters play with no
// gap, and on every animation frame the view shows the Lottie frame of the chapter at the
// clock's time. Playback waits where a chapter is not built yet, like a video buffering.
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
import type { LottieAnimation } from "./parsers.ts";
import { chapterAt, samples } from "./timeline.ts";

/** How often the player asks for the build's progress, in milliseconds. */
const POLL_MS = 500;
/** Seconds between scheduling and the first sample, so no chapter starts late. */
const LEAD = 0.03;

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
}

/** The video being watched: its slug, the build's timeline and, per built chapter loaded so
 * far (by index), its sound and picture. */
interface Video {
  slug: string;
  chapters: TimelineChapter[];
  duration: number;
  ready: [number, number][];
  loaded: (Loaded | undefined)[];
  requested: boolean[];
  /** The revision of each chapter as loaded (0 when the build has not changed it). */
  revisions: number[];
  /** True while the page shows the build's error. */
  failed: boolean;
}

/** The controls of the player. */
export interface Player {
  /** Starts watching `slug`. Call it inside the click: it unlocks the sound. */
  choose(slug: string): void;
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

  /** Where the loaded chapters from `index` on end. */
  const playableFrom = (current: Video, index: number): number => {
    while (current.loaded[index]) index++;
    return current.chapters[index]?.start ?? current.duration;
  };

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

  /** Plays from `anchor`: its chapter and the loaded ones after it. */
  const schedule = (): void => {
    silence();
    if (!video) return;
    const current = video;
    const index = chapterAt(current.chapters, anchor);
    if (!playing || !current.loaded[index] || anchor >= playableFrom(current, index)) return;
    anchorAt = capabilities.audio.now() + LEAD;
    running = true;
    for (let i = index; current.loaded[i]; i++) queue(current, i);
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

  const failed =
    (current: Video) =>
    (error: unknown): void => {
      if (current === video) view.fail(`The video could not load: ${String(error)}`);
    };

  const seek = (seconds: number): void => {
    if (!video) return;
    const current = video;
    anchor = Math.min(Math.max(seconds, 0), current.duration);
    ended = false;
    // oxlint-disable-next-line lonim/no-catch -- the app's top level: the player shows the error
    capabilities.build.seek(current.slug, anchor).catch(failed(current));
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

  /** Loads built chapter `index`, then plays it if playback waits for it. */
  const load = async (current: Video, index: number): Promise<void> => {
    const revision = current.revisions[index] ?? 0;
    const files = await capabilities.videos.chapter(current.slug, index);
    const decoded = samples(files.wav);
    if (current !== video) return;
    if ((current.revisions[index] ?? 0) !== revision) {
      // The chapter changed meanwhile: these files may be old. Ask again.
      current.requested[index] = false;
      return;
    }
    const sound = capabilities.audio.sound(decoded.samples, decoded.rate);
    const frames = view.add(index, files.animation);
    current.loaded[index] = { sound, frames, fps: files.animation.fr };
    if (running && index === through + 1) {
      for (let i = index; current.loaded[i]; i++) queue(current, i);
    } else if (playing && !running) schedule();
  };

  /** Takes the build's new timeline, keeping the clock in the chapter it plays. */
  const retime = (current: Video, chapters: TimelineChapter[]): void => {
    const now = position();
    const index = current.chapters.length ? chapterAt(current.chapters, now) : 0;
    const offset = now - (current.chapters[index]?.start ?? 0);
    current.chapters = chapters;
    anchor = (chapters[index]?.start ?? 0) + offset;
    if (running) schedule();
  };

  /** Follows the build until the viewer chooses another video: the timeline, the status line,
   * errors and changes; loads each chapter once it is built. */
  const follow = async (current: Video): Promise<void> => {
    await capabilities.build.watch(current.slug);
    for (;;) {
      const progress = await capabilities.build.progress(current.slug);
      if (current !== video) return;
      let dropped = false;
      progress.changed?.revisions.forEach((revision, index) => {
        if (revision === (current.revisions[index] ?? 0)) return;
        current.revisions[index] = revision;
        current.loaded[index] = undefined;
        current.requested[index] = false;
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
        if (!chapter.ready || current.requested[index]) return;
        current.requested[index] = true;
        // oxlint-disable-next-line lonim/no-catch -- the app's top level: the player shows the error
        load(current, index).catch(failed(current));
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
    choose: (slug) => {
      capabilities.audio.unlock();
      silence();
      view.clear();
      anchor = 0;
      ended = false;
      playing = true;
      const current: Video = {
        slug,
        chapters: [],
        duration: 0,
        ready: [],
        loaded: [],
        requested: [],
        revisions: [],
        failed: false,
      };
      video = current;
      view.build("running");
      // oxlint-disable-next-line lonim/no-catch -- the app's top level: the player shows the error
      follow(current).catch(failed(current));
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
      if (playing && !running && last >= 0 && current.loaded[last] && anchor >= current.duration) {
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
