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
// time. The player holds, for each drawn chapter, its picture and its audio.
//
// The audio of a chapter is one buffer that the engine mixed (the speech of the spoken cues and
// the music, with every fade and duck: crates/aula-engine/src/mix.rs, the mixer of `aula export`
// too). The player does no mixing: it plays the audio of each chapter at the chapter's start. The
// audio of a chapter that is not the last is 1 second longer than the chapter (the crossfade of
// the music into the next chapter): it plays on under the start of the next chapter.
//
// A clip of an `embed` row plays over the picture of its chapter, while the position is in the
// clip's time (the silence of the cue sound, where the wait of the narration is). The player
// gives the page the clip and its offset on each animation frame, and the page plays the clip
// to that offset.
//
// The picture of a drawn chapter shows at once, also when it is paused or when no sound is ready.
// On every animation frame the view shows the frame of the scene of the chapter at the clock's time.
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
// A video with music does not play before the stems of its music are loaded: the build says it
// (`assets`), and the state is `loading` until then. The page then says "Loading music…".
//
// The sound is the clock of the video (#838). While it plays, the player schedules the audio of
// each chapter of the ready part at the audio time of the chapter's start, on one audio clock. A
// chapter plays as a chain of blocks: the first block plays from the position (a seek or a start
// plays at once with the audio that is ready), and each later block starts at the sample where the
// block before it stops, so the chain is one timeline of the chapter's samples, with no cross-fade.
// When a cue is spoken, the build gives a new audio of its chapter: the same samples up to the new
// speech (the mix is the same function of the same sounds). The block that plays stops at the first
// new sample, and a block of the new audio starts there. Nothing that plays changes, and the clock
// does not move. Only when that sample is less than `LEAD` seconds ahead (the narrator was late)
// the new audio takes the place of the old one with a short cross-fade (`CROSS`). The audio is on
// the audio thread ahead of its time, so a page thread that is busy for seconds does not stop it.
// The picture, the caption and the time read the audio time at the speaker on each animation frame
// (`heard`): a late frame skips to the sound, and the sound never waits for a frame.
//
// When the timeline moves (a chapter before the position is drawn, or an edit), the position keeps
// its place in its chapter. If a scheduled audio is then a new drawing, has a new time or has no
// audio, the player schedules again from the position: the old sound fades out while the new one
// fades in (`CROSS`). A new picture alone never touches the sound. The audio of a chapter before
// the position (its last second, under the next chapter) plays to its end when the build drops
// that chapter.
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
import { FPS } from "@beff/aula-core/run";
import type { Diagnostic } from "@beff/aula-core/text";

import type { BuildCapability, BuildState, BuiltChapter, Place, TimelineChapter } from "@beff/aula-project";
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

/** Two audio times closer than this are the same time. */
const SAME = 1e-6;

/** True when two timeline chapters show the same. */
const same = (a: TimelineChapter, b: TimelineChapter | undefined): boolean =>
  a.title === b?.title && a.start === b.start;

export type PlayerCapabilities = Capabilities<AudioCapability | BuildCapability>;

/** What the player shows: the pictures, the chapters and errors. */
export interface View {
  /** Adds chapter `index`'s scene (the bytes of @beff/aula-core/sampler), hidden; its frame
   * count. */
  add(index: number, scene: Uint8Array): number;
  /** Removes chapter `index`'s scene, if loaded. */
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
  /** True while the wait is for the stems of the music: the indicator says "Loading music…". */
  music: boolean;
  /** The index of the chapter at the position: the chapter that loads while `waiting`. */
  chapter: number;
}

/** A drawn chapter that the player holds. */
interface Loaded {
  /** The build's chapter that it plays. */
  source: BuiltChapter;
  frames: number;
  fps: number;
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
  /** True when the files that the video needs before its first sound are loaded (the build's
   * `assets`: the stems of its music). */
  assets: boolean;
}

/** The audio of one chapter in the ready part: its samples, its start and end in video seconds,
 * and its chapter. */
interface Part {
  samples: Float32Array<ArrayBuffer>;
  start: number;
  end: number;
  chapter: number;
  source: BuiltChapter;
}

/** A voice of the audio of a chapter that starts at audio time `when`. */
interface Block {
  voice: Voice;
  when: number;
}

/** The audio of chapter `chapter` on the audio clock: the audio of `source` (`samples`), with its
 * first sample at audio time `at` and its end at `end`. It plays as blocks, one after the other:
 * each block starts at the sample where the block before it stops, so together they play the
 * samples of the chapter with no cross-fade. A new spoken cue changes only the samples from its
 * place on: the block that plays stops there, and a block of the new audio starts there. */
interface Chain {
  samples: Float32Array<ArrayBuffer>;
  at: number;
  end: number;
  blocks: Block[];
  chapter: number;
  source: BuiltChapter;
}

/** True when the audio of `next` can take the place of the audio of `old` where it plays, with no
 * new start of the clock: the same cues at the same places, and each cue that was spoken still is.
 * A new spoken cue changes only the samples of its place. */
const continues = (old: BuiltChapter, now: BuiltChapter): boolean =>
  old.cues.length === now.cues.length &&
  old.cues.every((cue, i) => {
    const after = now.cues[i];
    return after !== undefined && after.at === cue.at && after.length === cue.length && (!cue.spoken || after.spoken);
  });

/** The first sample where `now` differs from `old`, or null when they are the same samples. The
 * mix of the engine does not change the samples before the first new sound of a chapter, so a new
 * spoken cue changes the samples from its place on. */
const firstChange = (old: Float32Array, now: Float32Array): number | null => {
  const length = Math.min(old.length, now.length);
  for (let i = 0; i < length; i++) if (old[i] !== now[i]) return i;
  return old.length === now.length ? null : length;
};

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

/** Where the ready part from video second `from` ends: the start of the first cue that is not
 * spoken and that ends after it, or the start of the first chapter with no drawing or no audio, or
 * the end of the video. */
function readyEnd(current: Video, from: number): number {
  for (let index = chapterAt(current.chapters, from); index < current.chapters.length; index++) {
    const loaded = current.loaded[index];
    const start = current.chapters[index]?.start ?? 0;
    if (!loaded?.source.sound) return start;
    const { rate, cues } = loaded.source;
    for (const cue of cues) {
      if (start + (cue.at + cue.length) / rate <= from) continue;
      if (!cue.spoken) return start + cue.at / rate;
    }
  }
  return current.duration;
}

/** The audio of each chapter that plays in the ready part from video second `from`: from the
 * chapter before the position (its tail can play under the position) to the end of the ready
 * part. */
function readyParts(current: Video, from: number): Part[] {
  const end = readyEnd(current, from);
  const parts: Part[] = [];
  for (let index = Math.max(0, chapterAt(current.chapters, from) - 1); index < current.chapters.length; index++) {
    const start = current.chapters[index]?.start ?? 0;
    if (start >= end && start > from) break;
    const loaded = current.loaded[index];
    const samples = loaded?.source.sound;
    if (!loaded || !samples) continue;
    const stop = start + samples.length / loaded.source.rate;
    if (stop <= from) continue;
    parts.push({ samples, start, end: stop, chapter: index, source: loaded.source });
  }
  return parts;
}

/** The events that come from a click: each one starts the audio clock when it wants playback. */
const CLICKS: ReadonlySet<Event["type"]> = new Set(["choose", "play", "toggle", "seek", "chapter"]);

export function createPlayer(capabilities: PlayerCapabilities, view: View): Player {
  let video: Video | null = null;
  /** The state of the player: only `dispatch` changes it. */
  let state: State = IDLE;
  let chains: Chain[] = [];

  /** The position now, in video seconds: on the clock of the scheduled sound. */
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
      assets: current.assets,
      ready: (from) => readyEnd(current, from),
    };
  };

  /** Fades out every voice from audio time `at` in `fade` seconds. */
  const silence = (at = capabilities.audio.now(), fade = FADE): void => {
    for (const chain of chains) for (const { voice } of chain.blocks) voice.stop(at, fade);
    chains = [];
  };

  /** The sound of the samples of `part`. */
  const soundOf = (part: Part): Sound => capabilities.audio.sound(part.samples, part.source.rate);

  /** A new chain of `part`, with its first sample at audio time `at`: it plays from audio time
   * `when` (a chapter that started before the position plays from the position), and rises in
   * `fade` seconds. */
  const chainOf = (part: Part, at: number, when: number, fade: number): Chain => {
    const voice = soundOf(part).start(when, when - at, fade);
    return {
      samples: part.samples,
      at,
      end: audioAt(part.end),
      blocks: [{ voice, when }],
      chapter: part.chapter,
      source: part.source,
    };
  };

  /** True when a scheduled voice that has not ended is not a part of the ready part from the
   * position now, at the same audio time: a new drawing, a new time, or no audio. A voice whose
   * chapter has a new audio with more spoken cues is not stale: `fill` changes it. A voice of a
   * chapter before the position that the build dropped plays on to its end. */
  const stale = (current: Video): boolean => {
    const now = capabilities.audio.now();
    const from = position();
    const parts = readyParts(current, from);
    const here = chapterAt(current.chapters, from);
    return chains.some(
      (chain) =>
        chain.end > now + SAME &&
        !parts.some(
          (part) =>
            Math.abs(audioAt(part.start) - chain.at) < SAME &&
            (part.samples === chain.samples ||
              (part.chapter === chain.chapter && continues(chain.source, part.source))),
        ) &&
        !(chain.chapter < here && !current.loaded[chain.chapter]),
    );
  };

  /** Schedules the audio of each chapter of the ready part from the position that is not
   * scheduled; each new chain rises in `fade` seconds. A new audio of a chapter that plays (a cue
   * was spoken) continues its chain: the block that plays stops at the first new sample, and a
   * block of the new audio starts there, sample for sample. The samples before it are the same, so
   * nothing that plays changes. Only when that sample is less than `LEAD` seconds from now (the
   * narrator was late) the new audio takes the place of the old one with a cross-fade (`CROSS`). */
  const fill = (current: Video, fade = FADE): void => {
    const from = position();
    const now = capabilities.audio.now();
    chains = chains.filter((chain) => chain.end > now);
    for (const part of readyParts(current, from)) {
      const at = audioAt(part.start);
      const old = chains.find((chain) => chain.chapter === part.chapter && Math.abs(chain.at - at) < SAME);
      if (old?.samples === part.samples) continue;
      const first = old && continues(old.source, part.source) ? firstChange(old.samples, part.samples) : undefined;
      if (old && first !== undefined) {
        old.samples = part.samples;
        old.source = part.source;
        old.end = audioAt(part.end);
        // The same cues are spoken: the same samples.
        if (first === null) continue;
        const cut = at + first / part.source.rate;
        if (cut >= now + LEAD) {
          // The blocks after the cut have not started: they play nothing.
          for (const block of old.blocks.filter((b) => b.when >= cut - SAME)) block.voice.stop(now, 0);
          old.blocks = old.blocks.filter((b) => b.when < cut - SAME);
          old.blocks.at(-1)?.voice.stop(cut, 0);
          old.blocks.push({ voice: soundOf(part).start(cut, cut - at, 0), when: cut });
          continue;
        }
      }
      if (old) chains = chains.filter((chain) => chain !== old);
      if (old && at < now + LEAD) {
        // The new audio is different at a sample that plays soon: a cross-fade.
        const when = now + LEAD;
        for (const block of old.blocks) block.voice.stop(when, CROSS);
        chains.push(chainOf(part, at, when, CROSS));
        continue;
      }
      // Not started yet: the old chain plays nothing.
      for (const block of old?.blocks ?? []) block.voice.stop(now, FADE);
      chains.push(chainOf(part, at, Math.max(at, audioAt(from)), fade));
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
    const frames = old?.source.scene === chapter.scene ? old.frames : view.add(index, chapter.scene);
    current.loaded[index] = { source: chapter, frames, fps: FPS };
  };

  /** Takes the build's new state: the timeline, the chapters and errors. */
  const update = (current: Video, build: BuildState): void => {
    current.duration = build.duration;
    current.assets = build.assets;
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
      const current: Video = { name, chapters: [], duration: 0, loaded: [], failed: false, assets: true };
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
      // The picture, the caption and the time follow the sound that the viewer hears: the audio
      // time at the speaker. They read it at each frame, so a late frame skips to it.
      const now = positionOf(state, capabilities.audio.heard());
      const show = shown(state, capabilities.audio.now());
      const caption = draw(current, now, show.running);
      return {
        now,
        duration: current.duration,
        playback: show.playback,
        caption,
        waiting: show.waiting,
        loading: show.loading,
        music: show.music,
        chapter: chapterAt(current.chapters, now),
      };
    },
  };
}
