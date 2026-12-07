// The player: one video, played while it is built.
//
// The state of the player (paused, waiting, playing, ...) is in playback.ts: one state, and one
// pure function `next` that changes it. Each event (a click, a new state of the build, a change
// of the audio clock, an animation frame) goes through `dispatch`, which calls `next` and then
// runs the effects of the change: it schedules or stops the sound, tells the build where the
// position is, and starts the audio clock. The page shows only what the state gives (`shown`).
//
// A video is chosen to play (a click) or paused at 0:00 (the first video when the page opens: the
// build runs, and the page shows its first frame). The choice acts at once: the sound of the video
// before it stops, and the stage and the chapters are empty until the build gives chapters. Until
// the first sound of the chosen video, a wanted playback is `starting`; it is `playing` from the
// first sound on.
//
// The build computes the timeline (the chapters with their start seconds, the video's
// `duration`) and the errors, and decides what to make next; the player only plays, and reports
// seeks and its position. It watches the state of the build: the build gives the new state after
// each change. The build draws each chapter on the narrator's clock, then speaks its cues one at a
// time. The player holds, for each drawn chapter, its picture and, for each spoken cue, its sound.
//
// A clip of an `embed` row plays over the picture of its chapter, while the position is in the
// clip's time (the silence of the cue sound, where the wait of the narration is). The player
// gives the page the clip and its offset on each animation frame, and the page plays the clip
// to that offset.
//
// The picture of a drawn chapter shows at once, also when it is paused or when no sound is ready.
// On every animation frame the view shows the Lottie frame of the chapter at the clock's time.
//
// The ready part from a position goes to the start of the first cue with no sound at or after the
// position (a cue that contains the position counts), or to the start of the first chapter with
// no drawing, or to the end of the video. Silence between cues is ready when its chapter is drawn.
// Playback starts, and starts again after a seek, when `BUFFER` seconds after the position are
// ready (or the rest of the video, when less is left). After that it does not wait: the narrator
// is much faster than playback. If a cue is late (it should not be), the clock stops at the end of
// the ready part and the picture holds, with no special state. Playback starts again by the same
// rule.
//
// The music bed of a chapter (a cue with `music`, at sample 0) does not hold playback: the video
// plays while its stems load, and the music joins at its place when it comes. It is 1 second longer
// than its chapter, and crossfades into the music of the next chapter. A music voice always rises
// from 0 over `MUSIC_FADE` seconds (the engine's first-chapter fade), also when it joins late: the
// short `FADE` of speech would start the bed at full level.
//
// While it plays, the player schedules a voice for each cue sound of the ready part, at the audio
// time of its start on one audio clock. A new sound that continues the ready part is scheduled,
// and the voices that play do not change. When the timeline moves (a chapter before the position
// is drawn, or an edit), the position keeps its place in its chapter. If a scheduled sound is then
// a new object, has a new time or has no sound, the player schedules again from the position: the
// old sound fades out while the new one fades in (`CROSS`). A new picture alone never touches the
// sound.
//
// No sound starts or stops at full level: that is an audible click. Each voice rises from 0 when
// it starts and falls to 0 before it stops (`FADE`, the `Voice` of capabilities.ts). A voice that
// plays to its end has no fall: a cue sound ends in the silence of the model's pad. The player
// schedules each start `LEAD` seconds ahead, so the audio thread has it before its time.
//
// While the viewer wants playback and the clock waits for the ready part (a click on a chapter
// that is not built, or a late cue), the state is `waiting`: after `DELAY`, the page shows a
// loading indicator.
//
// The browser can stop the audio clock (a page in the background, a call). The player schedules
// sound only on a clock that runs. When the clock stops while playback is wanted, the player
// freezes at the position and asks the browser to start again, and it schedules when the clock
// runs (a return to the tab can continue with no click when the browser allows it). Each play,
// and each click on the controls while it plays, also starts the clock again. A clock that does
// not start is an error: it goes up to the page's error handler.

import type { Capabilities } from "@beff/diy";
import type { Diagnostic } from "@beff/aula-core/text";

import type {
  BuildCapability,
  BuildState,
  BuiltChapter,
  LottieAnimation,
  Place,
  TimelineChapter,
} from "@beff/aula-project";
import { NOT_IN_PLAYLIST_CODE } from "@beff/aula-project";
import type { AudioCapability, Sound, Voice } from "./capabilities.ts";
import {
  CROSS,
  type Event,
  FADE,
  type Facts,
  IDLE,
  LEAD,
  next,
  position as positionOf,
  shown,
  type State,
  wants,
} from "./playback.ts";
import { chapterAt, placeAt } from "./timeline.ts";

/** Seconds of the rise of a music bed voice: from silence to its level (FADE_IN of the engine). */
const MUSIC_FADE = 4;
/** Two audio times closer than this are the same time. */
const SAME = 1e-6;

/** True when two timeline chapters show the same. */
const same = (a: TimelineChapter, b: TimelineChapter | undefined): boolean =>
  a.title === b?.title && a.start === b.start;

export type PlayerCapabilities = Capabilities<AudioCapability | BuildCapability>;

/** What the player shows: the pictures, the chapters and errors. */
export interface View {
  /** Adds chapter `index`'s animation, hidden; its frame count. */
  add(index: number, animation: LottieAnimation): number;
  /** Removes chapter `index`'s animation, if loaded. */
  remove(index: number): void;
  /** Shows frame `frame` of chapter `index`, or no picture (null). */
  show(index: number | null, frame: number): void;
  /** Shows the clip of an `embed` row over the picture, or no clip (null). The player calls it at
   * each animation frame: the page follows the clip to `offset`. */
  embed(clip: Clip | null): void;
  /** Removes every picture, chapter and error. */
  clear(): void;
  chapters(chapters: readonly TimelineChapter[], duration: number): void;
  fail(message: string, diagnostics?: readonly Diagnostic[]): void;
  /** Hides the error. */
  recover(): void;
  build(state: "running" | "failed" | "done"): void;
  /** Shows the active caption text, or hides it (null). */
  caption(text: string | null): void;
}

/** The clip of an `embed` row that the page shows at one animation frame. */
export interface Clip {
  /** The same for each frame of one embed. */
  key: string;
  path: string;
  image?: string;
  kind: "video" | "sound";
  /** The background of the theme, around the clip. */
  background: string;
  /** Seconds from the start of the clip. */
  offset: number;
  /** True while the clock runs: the clip plays. Else it holds the frame at `offset`. */
  playing: boolean;
}

/** The state of the player at one animation frame. */
export interface Moment {
  now: number;
  duration: number;
  /** `starting`: the viewer wants playback, and the chosen video has played no sound yet. */
  playback: "starting" | "playing" | "paused" | "ended";
  /** The active caption text for the current second, or null. */
  caption: string | null;
  /** True while the viewer wants playback, the sound clock runs, and the player waits for the
   * build: the ready part after the position is too short to start (a chapter with no drawing,
   * or a cue with no sound): the state `waiting` of playback.ts. */
  waiting: boolean;
  /** True when the page shows the loading indicator: a wait longer than `DELAY` (playback.ts). */
  loading: boolean;
  /** The index of the chapter at the position: the chapter that loads while `waiting`. */
  chapter: number;
}

/** A drawn chapter that the player holds. */
interface Loaded {
  /** The build's chapter that it plays. */
  source: BuiltChapter;
  frames: number;
  fps: number;
  /** The sound of each cue that is spoken. */
  sounds: (Sound | undefined)[];
}

/** The caption text of chapter-local second `seconds`, or null. */
const captionAt = (chapter: Loaded, seconds: number): string | null => {
  const hit = chapter.source.captions.find((c) => c.start <= seconds && seconds < c.end);
  return hit?.text ?? null;
};

/** The video being watched: its name, the build's timeline and, per drawn chapter (by index), its
 * picture and its sounds. */
interface Video {
  name: string;
  chapters: TimelineChapter[];
  duration: number;
  loaded: (Loaded | undefined)[];
  /** True while the page shows the build's error. */
  failed: boolean;
}

/** One cue sound of the ready part: its samples and sound, and its start and end in video
 * seconds. */
interface Part {
  samples: Float32Array<ArrayBuffer>;
  sound: Sound;
  start: number;
  end: number;
  /** True for the music bed of a chapter. */
  music: boolean;
}

/** A voice that plays or will play: its samples, the audio time of its first sample and of its
 * end. */
interface Scheduled {
  samples: Float32Array<ArrayBuffer>;
  at: number;
  end: number;
  voice: Voice;
}

/** The controls of the player. */
export interface Player {
  /** Starts watching `name`. With `play`, it plays: call it inside the click, which unlocks the
   * sound. Without, it stays paused at 0:00 and shows the first frame when it is built. */
  choose(name: string, play: boolean): void;
  toggle(): void;
  play(): void;
  pause(): void;
  /** Seeks to video second `seconds`; the build makes the cue there next. */
  seek(seconds: number): void;
  /** Seeks to a chapter's start and plays. */
  chapter(start: number): void;
  /** The position now, in video seconds: 0 before a video is chosen. */
  position(): number;
  /** The position now, as a place on the player's timeline: the build uses it as it is. */
  place(): Place;
  /** Starts the sound clock: call it inside a click. A video that plays later, out of a click
   * (a zip that opens), then has its sound. */
  unlock(): void;
  /** Advances to this animation frame: shows its picture; null before a video is chosen. */
  tick(): Moment | null;
}

/** Each cue of the drawn chapters from video second `from` on, with its start and end, in order,
 * up to the first chapter that is not drawn. `sound` is undefined for a cue with no sound. */
function* cuesFrom(
  current: Video,
  from: number,
): Generator<{
  samples: Float32Array<ArrayBuffer> | undefined;
  sound: Sound | undefined;
  start: number;
  end: number;
  music: boolean;
}> {
  for (let index = chapterAt(current.chapters, from); index < current.chapters.length; index++) {
    const loaded = current.loaded[index];
    const start = current.chapters[index]?.start ?? 0;
    if (!loaded) return;
    const { rate, cues } = loaded.source;
    for (const [i, cue] of cues.entries()) {
      const end = start + (cue.at + cue.length) / rate;
      if (end <= from) continue;
      yield {
        samples: cue.samples,
        sound: loaded.sounds[i],
        start: start + cue.at / rate,
        end,
        music: cue.music === true,
      };
    }
  }
}

/** Where the ready part from video second `from` ends: the start of the first cue with no sound
 * that ends after it, or the start of the first chapter with no drawing, or the end of the
 * video. */
function readyEnd(current: Video, from: number): number {
  // The music bed does not hold playback: the video plays while its stems load.
  for (const cue of cuesFrom(current, from)) if (!cue.sound && !cue.music) return cue.start;
  for (let index = chapterAt(current.chapters, from); index < current.chapters.length; index++) {
    if (!current.loaded[index]) return current.chapters[index]?.start ?? 0;
  }
  return current.duration;
}

/** The cue sounds of the ready part from video second `from`, and the music of each chapter that
 * starts in it. The music of a chapter is its last cue and starts at the chapter's start, so a
 * speech cue with no sound does not hold the music of its own chapter. */
function readyParts(current: Video, from: number): Part[] {
  const parts: Part[] = [];
  /** The start of the first speech cue with no sound. */
  let blocked: number | undefined;
  for (const { samples, sound, start, end, music } of cuesFrom(current, from)) {
    if (blocked !== undefined) {
      if (!music) continue;
      if (start >= blocked) break;
    }
    if (samples && sound) parts.push({ samples, sound, start, end, music });
    else if (!music) blocked = start;
  }
  return parts;
}

/** The events that come from a click: each one starts the audio clock when it wants playback. */
const CLICKS: ReadonlySet<Event["type"]> = new Set(["choose", "play", "toggle", "seek", "chapter"]);

export function createPlayer(capabilities: PlayerCapabilities, view: View): Player {
  let video: Video | null = null;
  /** The state of the player: only `dispatch` changes it. */
  let state: State = IDLE;
  let voices: Scheduled[] = [];
  /** The sound of each cue's samples: a cue that did not change keeps its sound. */
  const sounds = new WeakMap<Float32Array<ArrayBuffer>, Sound>();

  const position = (): number => positionOf(state, capabilities.audio.now());

  /** The audio time of video second `seconds` on the clock that runs. */
  const audioAt = (seconds: number): number => (state.kind === "playing" ? state.start + (seconds - state.at) : NaN);

  /** What the events know of the world now. */
  const facts = (current: Video): Facts => {
    const last = current.chapters.length - 1;
    return {
      now: capabilities.audio.now(),
      clock: capabilities.audio.running(),
      chapters: current.chapters,
      duration: current.duration,
      last: last >= 0 && current.loaded[last] !== undefined,
      failed: current.failed,
      // No file holds the first sound yet: #796 loads the stems of the music here.
      assets: true,
      ready: (from) => readyEnd(current, from),
    };
  };

  /** Fades out every voice from audio time `at` in `fade` seconds. */
  const silence = (at = capabilities.audio.now(), fade = FADE): void => {
    for (const { voice } of voices) voice.stop(at, fade);
    voices = [];
  };

  /** True when a scheduled voice that has not ended is not a part of the ready part from the
   * position now, at the same audio time: a new sound, a new time, or no sound. */
  const stale = (current: Video): boolean => {
    const now = capabilities.audio.now();
    const parts = readyParts(current, position());
    return voices.some(
      (voice) =>
        voice.end > now + SAME &&
        !parts.some((part) => part.samples === voice.samples && Math.abs(audioAt(part.start) - voice.at) < SAME),
    );
  };

  /** Schedules each cue sound of the ready part from the position that is not scheduled; each
   * new voice rises in `fade` seconds (music uses `MUSIC_FADE`). */
  const fill = (current: Video, fade = FADE): void => {
    const from = position();
    const now = capabilities.audio.now();
    voices = voices.filter((voice) => voice.end > now);
    for (const part of readyParts(current, from)) {
      const at = audioAt(part.start);
      if (voices.some((voice) => voice.samples === part.samples && Math.abs(voice.at - at) < SAME)) continue;
      // A cue that started before the position plays from the position.
      const when = Math.max(at, audioAt(from));
      const rise = part.music ? MUSIC_FADE : fade;
      const voice = part.sound.start(when, when - at, rise);
      voices.push({ samples: part.samples, at, end: audioAt(part.end), voice });
    }
  };

  /** Starts the clock when it does not run. Call it inside a click. Each call asks again, also
   * while an earlier start waits: a browser starts the clock only in a click, and keeps a start
   * out of a click pending (a zip that opens after a drop). A failure is not caught: it goes up to
   * the page's error handler. */
  const wake = (): void => {
    if (capabilities.audio.running()) return;
    void capabilities.audio.resume();
  };

  /** Sends `event` to the state, then runs the effects of the change. */
  const dispatch = (current: Video, event: Event): void => {
    const old = state;
    state = next(old, event);
    // The sound follows the state: it stops when playback stops, and it starts again on each new
    // start. The voices of an old start fall while the new ones rise.
    const was = old.kind === "playing" ? old : null;
    const now = state.kind === "playing" ? state : null;
    if (was && !now) {
      // An edit that took the sound at the position: the old voices fall as for a new start.
      if (event.type === "built") silence(capabilities.audio.now() + LEAD, CROSS);
      else silence();
    }
    if (now && (!was || was.run !== now.run)) {
      if (was) silence(now.start, now.fade);
      fill(current, now.fade);
    } else if (now && event.type === "built") {
      // The new sounds of the ready part are scheduled after the voices that play.
      fill(current);
    }
    // The build makes the chapters of the place that the player gave it last.
    if (state.kind !== "idle" && old.kind !== "idle" && state.asked !== old.asked && event.type !== "choose") {
      capabilities.build.seek(current.name, placeAt(current.chapters, state.asked.at));
    }
    // A click that wants playback starts the clock. The browser stopped the clock while playback
    // is wanted: ask it to start again, and schedule when it runs (a return to the tab can
    // continue with no click when the browser allows it).
    if (CLICKS.has(event.type) && wants(state)) wake();
    if (event.type === "clock" && state.kind === "held") void capabilities.audio.resume();
  };

  // The browser can stop the clock while it plays (Safari: tab in the background → interrupted or
  // suspended). A hung out-of-gesture resume is cleared by webaudio's gate, so a later click can
  // unlock.
  capabilities.audio.changed(() => {
    if (video) dispatch(video, { type: "clock", facts: facts(video) });
  });

  /** Sends a click to the state; nothing before a video is chosen. */
  const click = (event: (facts: Facts) => Event): void => {
    if (video) dispatch(video, event(facts(video)));
  };

  /** Shows the frame of video second `now`, or nothing while its chapter is not drawn. */
  const draw = (current: Video, now: number, running: boolean): string | null => {
    const index = chapterAt(current.chapters, now);
    const chapter = current.loaded[index];
    if (!chapter) {
      view.show(null, 0);
      view.embed(null);
      view.caption(null);
      return null;
    }
    const seconds = now - (current.chapters[index]?.start ?? 0);
    const { rate, embeds } = chapter.source;
    const embed = embeds.find((e) => e.at / rate <= seconds && seconds < e.at / rate + e.seconds);
    view.embed(
      embed
        ? {
            key: `${String(index)}:${String(embed.at)}:${embed.path}`,
            path: embed.path,
            ...(embed.image === undefined ? {} : { image: embed.image }),
            kind: embed.kind,
            background: embed.background,
            offset: seconds - embed.at / rate,
            playing: running,
          }
        : null,
    );
    const frame = seconds * chapter.fps;
    view.show(index, Math.min(Math.max(frame, 0), chapter.frames - 1));
    const text = captionAt(chapter, seconds);
    view.caption(text);
    return text;
  };

  /** Takes chapter `index` of the build (undefined: none): a new drawing loads its picture, and
   * each new cue sound its sound. */
  const take = (current: Video, index: number, chapter: BuiltChapter | undefined): void => {
    if (!chapter) {
      if (current.loaded[index]) {
        current.loaded[index] = undefined;
        view.remove(index);
      }
      return;
    }
    const old = current.loaded[index];
    const frames = old?.source.animation === chapter.animation ? old.frames : view.add(index, chapter.animation);
    const cueSounds = chapter.cues.map(({ samples }) => {
      if (!samples) return undefined;
      let sound = sounds.get(samples);
      if (!sound) {
        sound = capabilities.audio.sound(samples, chapter.rate);
        sounds.set(samples, sound);
      }
      return sound;
    });
    current.loaded[index] = { source: chapter, frames, fps: chapter.animation.fr, sounds: cueSounds };
  };

  /** Takes the build's new state: the timeline, the chapters and errors. */
  const update = (current: Video, build: BuildState): void => {
    current.duration = build.duration;
    const timeline = build.timeline;
    if (timeline.length !== current.chapters.length || !timeline.every((c, i) => same(c, current.chapters[i]))) {
      const moved = current.chapters.length > 0 && timeline.some((c, i) => c.start !== current.chapters[i]?.start);
      if (moved) {
        // The position keeps its place in its chapter.
        const index = chapterAt(current.chapters, position());
        const by = (timeline[index]?.start ?? 0) - (current.chapters[index]?.start ?? 0);
        dispatch(current, { type: "shift", by });
      }
      current.chapters = timeline;
      view.chapters(timeline, current.duration);
    }
    const count = Math.max(build.chapters.length, current.loaded.length);
    for (let index = 0; index < count; index++) {
      const chapter = build.chapters[index];
      if (chapter !== current.loaded[index]?.source) take(current, index, chapter);
    }
    if (build.errors.length > 0) {
      const missing = build.errors.find((d) => d.code === NOT_IN_PLAYLIST_CODE);
      view.fail(missing ? "This video is not in the playlist." : "The video could not be built.", build.errors);
    } else if (current.failed) view.recover();
    current.failed = build.errors.length > 0;
    view.build(build.errors.length > 0 ? "failed" : build.building ? "running" : "done");
    dispatch(current, { type: "built", stale: state.kind === "playing" && stale(current), facts: facts(current) });
  };

  return {
    choose: (name, play) => {
      const current: Video = { name, chapters: [], duration: 0, loaded: [], failed: false };
      video = current;
      view.clear();
      dispatch(current, { type: "choose", play, facts: facts(current) });
      view.build("running");
      capabilities.build.watch(name, {
        changed: (build) => {
          if (current === video) update(current, build);
        },
      });
    },
    toggle: () => {
      click((known) => ({ type: "toggle", facts: known }));
    },
    play: () => {
      click((known) => ({ type: "play", facts: known }));
    },
    pause: () => {
      click((known) => ({ type: "pause", facts: known }));
    },
    seek: (to) => {
      click((known) => ({ type: "seek", to, facts: known }));
    },
    chapter: (to) => {
      click((known) => ({ type: "chapter", to, facts: known }));
    },
    position,
    place: () => placeAt(video?.chapters ?? [], position()),
    unlock: wake,
    tick: () => {
      if (!video) return null;
      const current = video;
      dispatch(current, { type: "frame", facts: facts(current) });
      const now = position();
      const show = shown(state, capabilities.audio.now());
      const caption = draw(current, now, show.running);
      return {
        now,
        duration: current.duration,
        playback: show.playback,
        caption,
        waiting: show.waiting,
        loading: show.loading,
        chapter: chapterAt(current.chapters, now),
      };
    },
  };
}
