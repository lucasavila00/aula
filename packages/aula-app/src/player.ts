// The player: one video, played while it is built.
//
// A video is chosen to play (a click) or paused at 0:00 (the first video when the page opens: the
// build runs, and the page shows its first frame). The choice acts at once: the sound of the video
// before it stops, and the stage and the chapters are empty until the build gives chapters. Until
// the first sound of the chosen video, a wanted playback is `starting`; it is `playing` from the
// first sound on. A wait after a seek or a late narration has no state of its own.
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
// that is not built, or a late cue), the moment says that the player waits (`waiting`): the page
// shows a loading indicator.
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
import { chapterAt, placeAt } from "./timeline.ts";

/** Seconds between scheduling and the first sample, so no cue starts late: the audio thread
 * takes the new sources before their time, also when the page's thread is a little late. */
const LEAD = 0.1;
/** Seconds of the rise of a voice at its start and of its fall at its stop: no click. */
const FADE = 0.01;
/** Seconds of the rise of a music bed voice: from silence to its level (FADE_IN of the engine). */
const MUSIC_FADE = 1;
/** Seconds of the cross-fade when an edit replaces or moves a sound that plays. */
const CROSS = 0.05;
/** Playback starts, or starts again after a seek, when this many seconds are ready after the
 * position. */
const BUFFER = 1;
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
   * or a cue with no sound). The page shows that it loads (loading.ts). */
  waiting: boolean;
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
  /** The chapter last reported to the build: changing chapter moves its `[c, c + 1]` window. */
  chapter: number;
  /** True while the page shows the build's error. */
  failed: boolean;
  /** True after the player scheduled the first sound of this video. */
  sounded: boolean;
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

export function createPlayer(capabilities: PlayerCapabilities, view: View): Player {
  let video: Video | null = null;
  /** The clock: video second `anchor` at audio time `anchorAt` while `running`. */
  let anchor = 0;
  let anchorAt = 0;
  let running = false;
  /** True while the viewer wants playback (it may wait for the start buffer). */
  let playing = false;
  let ended = false;
  let voices: Scheduled[] = [];
  /** The sound of each cue's samples: a cue that did not change keeps its sound. */
  const sounds = new WeakMap<Float32Array<ArrayBuffer>, Sound>();

  const position = (): number => (running ? anchor + Math.max(0, capabilities.audio.now() - anchorAt) : anchor);

  /** The audio time of video second `seconds` on the clock that runs. */
  const audioAt = (seconds: number): number => anchorAt + (seconds - anchor);

  /** Fades out every voice from audio time `at` in `fade` seconds. */
  const silence = (at = capabilities.audio.now(), fade = FADE): void => {
    for (const { voice } of voices) voice.stop(at, fade);
    voices = [];
    running = false;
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

  /** Plays from `anchor`. From a stop, it starts only when `BUFFER` seconds after it are ready,
   * or the rest of the video. The voices that play fade out while the new ones fade in, in `fade`
   * seconds. */
  const schedule = (fade = FADE): void => {
    const resumed = running;
    const at = capabilities.audio.now() + LEAD;
    silence(at, fade);
    if (!video || !capabilities.audio.running() || !playing) return;
    const current = video;
    const end = readyEnd(current, anchor);
    if (anchor >= end) return;
    if (!resumed && end < Math.min(anchor + BUFFER, current.duration)) return;
    anchorAt = at;
    running = true;
    current.sounded = true;
    fill(current, fade);
  };

  /** Starts the clock when it does not run. Call it inside a click. Each call asks again, also
   * while an earlier start waits: a browser starts the clock only in a click, and keeps a start
   * out of a click pending (a zip that opens after a drop). A failure is not caught: it goes up to
   * the page's error handler. */
  const wake = (): void => {
    if (capabilities.audio.running()) return;
    void capabilities.audio.resume();
  };
  // The browser can stop the clock while it plays (Safari: tab in the background → interrupted or
  // suspended). Freeze at the position, ask the browser to start again, and schedule when it runs.
  // A hung out-of-gesture resume is cleared by webaudio's gate, so a later click can unlock.
  capabilities.audio.changed(() => {
    if (!playing) return;
    if (!capabilities.audio.running()) {
      if (running) {
        anchor = position();
        silence();
      }
      void capabilities.audio.resume();
      return;
    }
    if (!running) schedule();
  });

  const play = (): void => {
    if (!video) return;
    wake();
    // It plays already: the clock starts, and the sound scheduled on it plays.
    if (playing) return;
    if (ended) {
      anchor = 0;
      const place = placeAt(video.chapters, 0);
      video.chapter = place.chapter;
      capabilities.build.seek(video.name, place);
    }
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
    const place = placeAt(current.chapters, anchor);
    current.chapter = place.chapter;
    capabilities.build.seek(current.name, place);
    if (playing) wake();
    // A seek starts again: it waits for the buffer after the new position.
    silence();
    schedule();
  };

  /** Reports a chapter transition during playback so the build moves its active chapter window. */
  const follow = (current: Video, now: number): void => {
    if (current.chapters.length === 0) return;
    const at = chapterAt(current.chapters, now);
    if (at === current.chapter) return;
    current.chapter = at;
    capabilities.build.seek(current.name, placeAt(current.chapters, now));
  };

  /** Shows the frame of video second `now`, or nothing while its chapter is not drawn. */
  const draw = (current: Video, now: number): string | null => {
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

  /** Takes the build's new timeline: the position keeps its place in its chapter. */
  const retime = (current: Video, chapters: TimelineChapter[]): void => {
    const now = position();
    const index = chapterAt(current.chapters, now);
    const offset = now - (current.chapters[index]?.start ?? 0);
    anchor += (chapters[index]?.start ?? 0) + offset - now;
    current.chapters = chapters;
  };

  /** Takes the build's new state: the timeline, the chapters and errors. */
  const update = (current: Video, state: BuildState): void => {
    current.duration = state.duration;
    const timeline = state.timeline;
    if (timeline.length !== current.chapters.length || !timeline.every((c, i) => same(c, current.chapters[i]))) {
      const moved = current.chapters.length > 0 && timeline.some((c, i) => c.start !== current.chapters[i]?.start);
      if (moved) retime(current, timeline);
      else current.chapters = timeline;
      view.chapters(timeline, current.duration);
    }
    const count = Math.max(state.chapters.length, current.loaded.length);
    for (let index = 0; index < count; index++) {
      const chapter = state.chapters[index];
      if (chapter !== current.loaded[index]?.source) take(current, index, chapter);
    }
    if (running) {
      // A scheduled sound that changed plays again from the position, with a cross-fade. Else
      // the new sounds of the ready part are scheduled after the voices that play.
      if (stale(current)) {
        anchor = position();
        schedule(CROSS);
      } else fill(current);
    }
    if (playing && !running) schedule();
    if (state.errors.length > 0) {
      const missing = state.errors.find((d) => d.code === NOT_IN_PLAYLIST_CODE);
      view.fail(missing ? "This video is not in the playlist." : "The video could not be built.", state.errors);
    } else if (current.failed) view.recover();
    current.failed = state.errors.length > 0;
    view.build(state.errors.length > 0 ? "failed" : state.building ? "running" : "done");
  };

  return {
    choose: (name, start) => {
      if (start) wake();
      silence();
      view.clear();
      anchor = 0;
      ended = false;
      playing = start;
      const current: Video = {
        name,
        chapters: [],
        duration: 0,
        loaded: [],
        chapter: 0,
        failed: false,
        sounded: false,
      };
      video = current;
      view.build("running");
      capabilities.build.watch(name, {
        changed: (state) => {
          if (current === video) update(current, state);
        },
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
    position,
    place: () => placeAt(video?.chapters ?? [], position()),
    unlock: wake,
    chapter: (start) => {
      seek(start);
      if (!playing) play();
    },
    tick: () => {
      if (!video) return null;
      const current = video;
      let now = position();
      // A late cue: the clock stops at the end of the ready part, and the picture holds. Earlier
      // chapters may already have been dropped from the active window, so check from the current
      // chapter's start at earliest.
      if (running) {
        const from = Math.max(anchor, current.chapters[current.chapter]?.start ?? 0);
        const end = readyEnd(current, from);
        if (now >= end) {
          anchor = end;
          silence();
          now = anchor;
        }
      }
      // After a stop at the end of the ready part (or after the clock stopped), start again when
      // more of the ready part is there, same as a build update.
      if (playing && !running) schedule();
      const last = current.chapters.length - 1;
      if (playing && !running && last >= 0 && current.loaded[last] && anchor >= current.duration) {
        playing = false;
        ended = true;
      }
      follow(current, now);
      const caption = draw(current, now);
      return {
        now,
        duration: current.duration,
        playback: ended ? "ended" : playing ? (current.sounded ? "playing" : "starting") : "paused",
        caption,
        waiting: playing && !running && !current.failed && capabilities.audio.running(),
        chapter: chapterAt(current.chapters, now),
      };
    },
  };
}
