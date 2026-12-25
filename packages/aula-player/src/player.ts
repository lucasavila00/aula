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
// The build computes the timeline (the engine's video timeline: the start and the end of each
// chapter, cue and clip, in samples and in seconds) and the errors, and decides what to make next; the player only plays, and reports
// its place: after each seek, when the position goes into another chapter, and one time for each
// second of play (`FOLLOW` of playback.ts). A paused player sends nothing. It watches the state of the build: the build gives the new state after
// each change. The build draws each chapter on the narrator's clock, then speaks its cues one at a
// time. The player holds, for each drawn chapter, its picture and its audio.
//
// The audio of a chapter is one buffer that the engine mixed (the speech of the spoken cues and
// the music, with every fade and duck: crates/aula-stage/src/mix.rs, the mixer of `aula export`
// too). The player does no mixing: it sends the audio of each chapter to one audio worklet
// (worklet.ts, through feed.ts), which plays it at the chapter's start. The audio of a chapter
// that is not the last is 1 second longer than the chapter (the crossfade of the music into the
// next chapter): the worklet adds it under the start of the next chapter.
// With a prebuilt voice, a chapter has no audio: the build gives pieces of the final sound (`BuildState.pieces`), and
// the worklet gets them in the same way.
//
// A clip of an `embed` item plays over the picture of its chapter, while the position is in the
// clip's time (the silence of the cue sound, where the wait of the narration is). The player
// gives the page the clip and its offset on each animation frame, and the page plays the clip
// to that offset.
//
// The picture of a drawn chapter shows at once, also when it is paused or when no sound is ready.
// On every animation frame the view asks the render worker for the picture of the chapter at the
// clock's time: the worker finds the frame of the scene.
//
// The ready parts of the video (`readyParts` of `aula-video`) are the drawn chapters with audio, less
// the cues with no sound. Silence between cues is ready when its chapter is drawn. The player makes
// the list once for each new state of the build, and every use reads it: the start rule, the hold,
// the wait, the limit of the worklet and the seek bar (#1025). So the bar never shows a part as
// ready where a seek waits. The ready part from a position goes to the end of the ready part that
// has it: the start of the first cue with no sound after the position, or of the first chapter with
// no drawing, or the end of the video.
// Playback starts, and starts again after a seek, when `BUFFER` (2) seconds after the position
// are ready (or the rest of the video, when less is left). The narrator can be slower than
// playback (a Phonon voice on a slow CPU), and a chapter can be late: while it plays, playback
// holds at the position when fewer than `BUFFER` seconds after it are ready (#1022). The hold is
// the state `waiting`, with the loading indicator and its reason, and the sound falls to 0 in a
// few milliseconds before the ready part ends: it never plays up to a gap. It plays again by the
// rule of a start.
//
// A video with music does not play before the stems of its music are loaded: the build says how
// many are loaded (`stems`), and the state is `loading` until then.
//
// The sound is the clock of the video (#838, #851). The worklet plays the samples on the audio
// thread, and the page only sends commands: play from a position, and pause. The worklet has the
// audio of the chapters that the build keeps, so a page thread that is busy for seconds does not
// stop it. It never plays a sample at or after the end of the ready part (the limit that the page
// sends): if a cue is late, its sound falls to 0 exactly there, and it says that it stalled. At
// each change of the transport it sends a segment of its clock: from an audio time, the position
// and whether it moves. The picture, the caption and the time read the position at the audio time
// at the speaker on each animation frame (`heard`): a late frame skips to the sound, and the sound
// never waits for a frame. While a play command is on its way to the worklet, the position is the
// position of the command.
//
// When the timeline moves (a chapter before the position is drawn, or a new setting), the position keeps
// its place in its chapter, and the worklet moves with it. The asked start of the video (`start` of
// `choose`, or `go`) is a paragraph: until the sound plays or the viewer seeks, the position stays at the start
// of that paragraph when the timeline moves, for example from the estimates to the real narration. A new setting that
// changes a sample that the worklet can play makes a new generation of its timeline: it cross-fades
// to it (feed.ts). A new picture alone never touches the sound. The audio of a chapter before the position (its last
// second, under the next chapter) plays to its end when the build drops that chapter.
//
// No sound starts or stops at full level: that is an audible click. The worklet's gain rises from
// 0 at each start and falls to 0 at each stop, a seek and a pause.
//
// While the viewer wants playback and the sound waits for the ready part (a click on a chapter
// that is not built, or a late cue: a hold), the state is `waiting`: after `DELAY`, the page shows a
// loading indicator. The indicator names the first step that blocks the sound (`waitAt`): the build
// of the video (no timeline yet), the load of a voice (the page tells it: `voice`), the stems of
// the music, the drawing of a chapter, or the speech of the cues that the start needs. A build
// that fails shows its error there.
//
// A pick of a voice in the menu is one wait at the position (`expect`): the sound of the old voice
// stops at once, and no chapter is ready until the build's state has the new voice. The indicator
// names the download of the voice and its start (`voice`), then the drawing and the speech. Then
// playback goes on by the rule of every start: when `BUFFER` seconds after the position are ready.
// The build makes the video by the same rule (`readyParts`), so it never stops while the player
// waits. A state of the build that stops with less than `BUFFER` seconds ready after its place is a
// defect: the player throws it, and the page shows the error screen (`stopped`). It never waits
// for a build that does nothing.
//
// The speed (#1151): at speed `k` the video time goes `k` times faster than the real time. The
// build mixes the sound of each chapter at the speed (the engine stretches the speech to `1 / k` of
// its length with the same pitch, crates/aula-stage/src/stretch.rs, and adds music that plays at
// 1×, #1247), and the worklet plays it with a clock that moves `k` video seconds in each second.
// The picture, the caption, the seek bar and the clip read the position on that clock, so they
// follow it. The camera reads the frame divided by `k` (#1247): it keeps its 1× pace in real time.
// The timeline, the narration and the frames do not change. A change of the speed is one wait at the position, as the pick of a voice:
// the sound at the old speed stops at once, and no part is ready until the build's state has the
// new speed (`refresh`). Then playback goes on by the rule of every start.
//
// While the viewer wants playback, the page holds a screen wake lock (wake.ts, #931): the sound
// plays with Web Audio and the picture on a canvas, so the system does not know that a video
// plays, and it can dim or lock the screen.
//
// The browser can stop the audio clock (a page in the background, a call). When the clock stops
// while playback is wanted, the player freezes at the position and asks the browser to start
// again, and it plays when the clock runs (a return to the tab can continue with no click when
// the browser allows it). Each play, and each click on the controls while it plays, also starts
// the clock again. A clock that does not start is an error: it goes up to the page's error
// handler.

import type { Capabilities } from "@beff/diy";

import type { ShownDiagnostic } from "./build/protocol.ts";

import {
  type BuildState,
  type BuiltChapter,
  NOT_LISTED_CODE,
  type Place,
  type PlayedVideo,
  readyEnd,
  readyParts,
  type PlayedCaption,
  type HeardPiece,
  soundParts,
  type Span,
  type TimelineChapter,
} from "aula-project";
import type { UiStrings } from "./ui-catalog/index.ts";
import type { Paragraph } from "aula-engine/contract";
import { captionAt, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";

import type {
  AudioCapability,
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  PageNarratorCapability,
  SettingsCapability,
  ThreadCapability,
} from "./capabilities.ts";
import { getBuildClientMemoized } from "./build/page-build.ts";
import { chapterSounds, feed } from "./feed.ts";
import type { VoiceLoad } from "./narrator/voice-load.ts";
import {
  awake,
  BUFFER,
  type Event,
  type Facts,
  IDLE,
  type Look,
  next,
  position as positionOf,
  type Progress,
  shown,
  type State,
  type WaitReason,
  wants,
} from "./playback.ts";
import type { ShapedCaptions } from "./render/protocol.ts";
import { WATCH, type Watch, slowIn, watch } from "./slow-voice.ts";
import { chapterAt, makingAt, placeAt, paragraphAt, type Start, startSecond } from "./timeline.ts";
import type { FromProcessor } from "./worklet.ts";

/** True when two timeline chapters show the same. */
const same = (a: TimelineChapter, b: TimelineChapter | undefined | null): boolean =>
  a.title === b?.title && a.start === b.start;

/** What the player uses of the page: its sound, the wake lock of `page` (`holdWake`), and the
 * build of the videos (`getBuildClientMemoized`). */
type PlayerCapabilities = Capabilities<
  | AudioCapability
  | ClockCapability
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | PageNarratorCapability
  | RunStorageCapability
  | SettingsCapability
  | ThreadCapability
>;

/** What the player shows: the pictures, the chapters and errors. */
export interface View {
  /** Adds chapter `index`'s scene (the bytes of aula-engine) and its size, hidden, with its captions:
   * the render worker draws them. */
  add(index: number, chapter: Pick<BuiltChapter, "scene" | "width" | "height">, captions: ShapedCaptions): void;
  /** Removes chapter `index`'s scene, if loaded. */
  remove(index: number): void;
  /** Shows chapter `index` at second `seconds` of the chapter with the camera at its second
   * `camera`, or no picture (null). At speed `k` the camera second is `seconds / k` (#1247): the
   * camera keeps its 1× pace. */
  show(index: number | null | undefined, seconds: number, camera: number): void;
  /** Shows the clip of an `embed` item over the picture, or no clip (null). The player calls it at
   * each animation frame: the page follows the clip to `offset`. */
  embed(clip: Clip | null | undefined): void;
  /** Removes every picture, chapter and error. */
  clear(): void;
  chapters(chapters: readonly TimelineChapter[], duration: number): void;
  fail(message: string, diagnostics?: readonly ShownDiagnostic[] | null | undefined): void;
  /** Hides the error. */
  recover(): void;
  build(state: "running" | "failed" | "done"): void;
  /** Shows every chapter, each with its caption blocks, and their times once it is drawn, in
   * order (the transcript). */
  transcript(chapters: readonly Transcribed[]): void;
  /** Shows the text of each paragraph of each chapter, by chapter index (the title card first,
   * with none), and the text of the video as Markdown: the article of the video (#1283). */
  article(paragraphs: readonly string[][], markdown: string): void;
  /** The build of the video `name` is at `state`: the page names its voice in the Info dialog, and
   * shows its theme and its notice. */
  watched(name: string, state: BuildState): void;
  /** The default voice of the catalog, or null before the page reads it and when the video does not
   * offer that voice. */
  defaultVoice?: (() => string | null | undefined) | null | undefined;
}

/** A chapter in the transcript: its title, its start in video seconds, and its caption blocks
 * (`captions` of the video timeline, in video seconds). */
export interface Transcribed {
  title: string;
  start: number;
  blocks: readonly PlayedCaption[];
  /** True when the chapter is drawn: its blocks have the times of its speech. Else they are the
   * engine's estimate, and the transcript shows no time. */
  timed: boolean;
}

/** The caption at the position: block `block` of chapter `chapter` (`captions` of the video
 * timeline), and its word `word` there (-1: none yet). */
export interface CaptionPlace {
  chapter: number;
  block: number;
  word: number;
}

/** The clip of an `embed` item that the page shows at one animation frame. */
export interface Clip {
  /** The same for each frame of one embed. */
  key: string;
  path: string;
  image?: string | null | undefined;
  kind: "video" | "sound";
  /** The background of the theme, around the clip. */
  background: string;
  /** Seconds from the start of the clip. */
  offset: number;
  /** True while the clock runs: the clip plays. Else it holds the frame at `offset`. */
  playing: boolean;
  /** The speed of the clock (#1151): the clip plays this many times faster. */
  speed: number;
}

/** The state of the player at one animation frame. */
export interface Moment {
  now: number;
  duration: number;
  /** `starting`: the viewer wants playback, and the chosen video has played no sound yet. */
  playback: "starting" | "playing" | "paused" | "ended";
  /** The caption block at the position and its word (`captionAt`), in a drawn chapter; else null. */
  caption: CaptionPlace | null | undefined;
  /** True while the viewer wants playback, the sound clock runs, and the player waits for the
   * build: the ready part after the position is too short to start (a chapter with no drawing,
   * or a cue with no sound): the state `waiting` of playback.ts. */
  waiting: boolean;
  /** True when the page shows the loading indicator: a wait longer than `DELAY` (playback.ts). */
  loading: boolean;
  /** What the player waits for while `waiting`, else null: the indicator names it. */
  wait: WaitReason | null | undefined;
  /** The voice that is too slow on this device (slow-voice.ts) while the indicator shows a wait
   * for its speech, else null: the button "Use aula-voice" shows under the indicator. */
  slow: string | null | undefined;
  /** The error of the build while playback waits on it (the state `failed`), else null: the
   * indicator shows it in place of a wait. */
  error: string | null | undefined;
  /** The index of the chapter at the position: the chapter that loads while `waiting`. */
  chapter: number;
  /** The ready parts of the video (`readyParts`): the same list until the build's state changes.
   * The seek bar shows them. */
  ready: readonly Span[];
  /** Where the ready sound from the position ends: `now` when the position is not ready. */
  readyEnd: number;
  /** The part that the build makes now, and what it makes there, while the build runs; else null. */
  making: Making | null | undefined;
}

/** The part that the build makes now (`makingAt` from the position), and the first step that it
 * waits for there: the same words as the loading indicator. */
interface Making extends Span {
  wait: WaitReason;
}

/** A drawn chapter that the player holds. */
interface Loaded {
  /** The build's chapter that it plays. */
  source: BuiltChapter;
}

/** Every chapter of `current`, with its title, its start and its caption blocks: the
 * transcript. The blocks of a chapter that is not drawn have no times to show. */
const transcriptOf = (current: Video): Transcribed[] =>
  current.chapters.map(({ title, start }, index) => ({
    title,
    start,
    blocks: current.video.chapters[index]?.captions ?? [],
    timed: current.loaded[index] != null,
  }));

/** The video being watched: its name, the build's timeline and, per drawn chapter (by index), its
 * picture and its sounds. */
interface Video {
  name: string;
  /** The place that `choose` or `go` asked for, until the sound plays from it or the viewer seeks. Null after
   * that. */
  start?: Start | null | undefined;
  /** The build's video timeline: the times of the chapters, of their cues and of their clips. */
  video: PlayedVideo;
  /** The build's `soundStarts`: the sample of the sound where each chapter starts. */
  soundStarts: number[];
  /** The build's `pieces`: the final sound of a prebuilt voice around the position. */
  pieces: HeardPiece[] | null | undefined;
  chapters: TimelineChapter[];
  duration: number;
  loaded: (Loaded | undefined | null)[];
  /** The build's error while the page shows it, else null. */
  error: string | null | undefined;
  /** The files that the video needs before its first sound and that are not all loaded (the
   * build's `stems`); null when every one is loaded. */
  stems: Progress | null | undefined;
  /** The voice of the build's last state, or null before its first state. */
  voice: string | null | undefined;
  /** The speed of the sound of the build's last state, or null before its first state. */
  speed: number | null | undefined;
  /** The voice that the viewer picked while the build's state has another one (`Player.expect`),
   * else null. Until the build's state has it, no chapter is ready: they have the old voice. */
  expected: string | null | undefined;
  /** The build's `speeches`: for each chapter that is not drawn, the cues that have their speech,
   * for a voice whose clock is its speech. */
  speeches: (Progress | null | undefined)[];
  /** The build's `paragraphs`: the text of each paragraph of each chapter (#1283). */
  paragraphs: string[][];
  /** The build's `markdown`: the text of the video as Markdown. */
  markdown: string;
  /** True while the build runs (the build's `building`). */
  building: boolean;
  /** The ready parts (`readyParts`), from the timeline, the drawn chapters and the pick of a voice.
   * `refresh` makes them again after each change of those. */
  parts: Span[];
}

/** Makes the ready parts of `current` again, after a change of its timeline, its drawn chapters,
 * its pick of a voice or the speed: until the build's state has the picked voice and the speed
 * `speed`, no part is ready. */
const refresh = (current: Video, speed: number): void => {
  const { pieces } = current;
  const parts = readyParts(
    current.video,
    // The sound of a prebuilt voice is not in its chapters.
    current.loaded.map((loaded) => loaded && { ...loaded.source, sound: pieces ?? loaded.source.sound }),
    current.expected != null || current.speed !== speed,
  );
  current.parts = pieces == null ? parts : soundParts(parts, pieces);
};

/** The controls of the player. */
export interface Player {
  /** Starts watching `name` at `start` (null: at 0:00). With `play`, it plays: call it inside the click,
   * which unlocks the sound. Without, it stays paused and shows the frame there when it is built. */
  choose(name: string, play: boolean, start?: Start | null | undefined): void;
  toggle(): void;
  play(): void;
  pause(): void;
  /** Seeks to video second `seconds`; the build makes the cue there next. */
  seek(seconds: number): void;
  /** Seeks to a chapter's start and plays. */
  chapter(start: number): void;
  /** Goes to the start of a paragraph, as `choose` with a start: the position stays at that paragraph when the
   * timeline moves. */
  go(at: Start): void;
  /** The last paragraph that starts at or before the position (`paragraphAt`). */
  paragraph(): Paragraph | null | undefined;
  /** The position now, in video seconds: 0 before a video is chosen. */
  position(): number;
  /** Whether the viewer wants playback now: the video plays, or it plays when it is ready. */
  plays(): boolean;
  /** The position now, as a place on the player's timeline: the build uses it as it is. */
  place(): Place;
  /** Starts the sound clock: call it inside a click. A video that plays later, out of a click,
   * then has its sound. */
  unlock(): void;
  /** The load of a voice that the page does now, or null: a wait names it. */
  voice(load: VoiceLoad | null | undefined): void;
  /** The viewer picked a voice, and the video is spoken with `voice` from now (null: with the
   * voice of the build, after a pick that stopped). Until the build's state has that voice, the
   * player waits at the position: the sound of the old voice stops at once. */
  expect(voice: string | null | undefined): void;
  /** The video plays at `speed` from now (#1151), 1 at the start: the build mixes the sound at it.
   * Until the build's state has that speed, the player waits at the position: the sound at the old
   * speed stops at once. */
  speed(speed: number): void;
  /** Advances to this animation frame: shows its picture; null before a video is chosen. */
  tick(): Moment | null | undefined;
  /** The page is visible or hidden (`visibilitychange`): call it at the start too. A wait for
   * speech in a hidden page does not count for the button of a slow voice (slow-voice.ts). */
  visible(visible: boolean): void;
}

/** Where the ready part from video second `from` ends (`readyEnd` on the ready parts). */
const readyAt = (current: Video, from: number): number => readyEnd(current.parts, from);

/** The sentences of the cues that a start or a hold at video second `from` needs (each cue that
 * ends after it and starts before `BUFFER` seconds after it), and those of them that are spoken. It stops at
 * the first chapter with no drawing. */
function needed(current: Video, from: number): Progress {
  const to = Math.min(from + BUFFER, current.duration);
  const progress = { done: 0, total: 0 };
  for (let index = chapterAt(current.chapters, from); index < current.chapters.length; index++) {
    const loaded = current.loaded[index];
    const chapter = current.video.chapters[index];
    if (!loaded || !chapter || chapter.start.seconds >= to) break;
    for (const [i, cue] of loaded.source.cues.entries()) {
      const place = chapter.cues[i];
      if (!place || place.end.seconds <= from || place.start.seconds >= to) continue;
      progress.total += cue.sentences;
      if (cue.spoken) progress.done += cue.sentences;
    }
  }
  return progress;
}

/** What a wait at video second `from` waits for: the first step that blocks the sound. The build
 * first (no timeline), then the load of the voice (`voice`) and the stems of the music, which the
 * drawings and the sounds need, then the end of the ready part: a chapter with no drawing or no
 * sound, or a cue with no sound. */
function waitAt(current: Video, from: number, voice: VoiceLoad | null | undefined): WaitReason {
  if (current.chapters.length === 0) return { kind: "build" };
  if (voice)
    return voice.step === "start"
      ? { kind: "start", name: voice.name }
      : { kind: "voice", name: voice.name, received: voice.received, total: voice.total };
  if (current.stems) return { kind: "music", ...current.stems };
  // The ready part ends where the first step blocks it: in the chapter there.
  const end = readyAt(current, from);
  // Nothing blocks: the wait is for the end of a wait that the state did not see yet.
  if (end >= current.duration) return { kind: "speech", done: 0, total: 0 };
  const block = { at: end, chapter: chapterAt(current.chapters, end) };
  const loaded = current.loaded[block.chapter];
  // A drawing of the voice before a change shows its picture: the chapter is drawn again.
  if (!loaded || loaded.source.stale || current.expected != null) {
    // The drawing waits for the speech of every cue of the chapter (their clocks) first.
    const speech = current.expected == null ? current.speeches[block.chapter] : null;
    if (speech && speech.done < speech.total) return { kind: "speak", chapter: block.chapter, ...speech };
    return { kind: "draw", chapter: block.chapter };
  }
  if (current.pieces != null || !loaded.source.sound) return { kind: "sound", chapter: block.chapter };
  return { kind: "speech", ...needed(current, from) };
}

/** The events that come from a click: each one starts the audio clock when it wants playback. */
const CLICKS: ReadonlySet<Event["type"]> = new Set(["choose", "play", "toggle", "seek", "chapter"]);

/** A segment of the clock of the sound (worklet.ts): from audio time `time`, the position is `at`
 * (on the page's timeline), and it moves `speed` video seconds in each second, or it stops. */
interface Segment {
  time: number;
  at: number;
  moving: boolean;
  speed: number;
}

export function createPlayer(capabilities: PlayerCapabilities, view: View, strings: UiStrings): Player {
  let video: Video | null | undefined = null;
  /** The state of the player: only `dispatch` changes it. */
  let state: State = IDLE;
  const sound = feed(capabilities.audio);
  /** The last command to the worklet, and the segments of its clock since that command. */
  let command = 0;
  let segments: Segment[] = [];
  /** The load of a voice that the page does now (`voice`). */
  let voiceLoad: VoiceLoad | null | undefined = null;
  /** The speed of the player (`speed`). */
  let speed = 1;
  /** The detector of a slow voice (slow-voice.ts). */
  let watching: Watch = WATCH;

  /** The position of the sound at audio time `time`: from the last segment before it. Before the
   * first segment of the last command (on its way to the worklet), the position of the state. */
  const played = (time: number): number => {
    const at = state.kind === "idle" ? 0 : state.at;
    const segment = segments.findLast((s) => s.time <= time);
    if (!segment) return at;
    return segment.at + (segment.moving ? (time - segment.time) * segment.speed : 0);
  };

  /** The speed of the clock at audio time `time`: of the last segment before it. */
  const pace = (time: number): number => segments.findLast((s) => s.time <= time)?.speed ?? speed;

  /** The position now, in video seconds. */
  const position = (): number => positionOf(state, played(capabilities.audio.now()));

  /** What the events know of the world now. */
  const facts = (current: Video): Facts => {
    const last = current.chapters.length - 1;
    const now = capabilities.audio.now();
    return {
      now,
      played: played(now),
      clock: capabilities.audio.running(),
      chapters: current.chapters,
      duration: current.duration,
      last: last >= 0 && current.loaded[last] != null,
      failed: current.error != null,
      stems: current.stems,
      ready: (from) => readyAt(current, from),
      wait: (at) => waitAt(current, at, voiceLoad),
    };
  };

  /** Sends the audio of the build and the limit (the end of the ready part from the position). */
  const sync = (current: Video): void => {
    const from = position();
    const sounds =
      current.pieces == null
        ? chapterSounds(
            current.soundStarts,
            current.loaded.map((loaded) => loaded?.source),
            capabilities.audio.rate(),
          )
        : new Map(current.pieces.map((piece) => [piece.index, piece]));
    sound.sync(sounds, current.speed ?? speed, from, readyAt(current, from));
  };

  /** Plays the sound from video second `at`. */
  const play = (current: Video, at: number): void => {
    command++;
    segments = [];
    sync(current);
    capabilities.audio.send({ kind: "play", id: command, at, limit: readyAt(current, at) }, []);
  };

  /** Stops the sound: its gain falls, then its position stops. */
  const pause = (): void => {
    command++;
    segments = [];
    capabilities.audio.send({ kind: "pause", id: command }, []);
  };

  /** Starts the clock when it does not run. Call it inside a click. Each call asks again, also
   * while an earlier start waits: a browser starts the clock only in a click, and keeps a start
   * out of a click pending. A failure is not caught: it goes up to
   * the page's error handler. */
  const wake = (): void => {
    if (capabilities.audio.running()) return;
    void capabilities.audio.resume();
  };

  /** The voice of `current` while the indicator `show` waits for its speech and the video waited
   * too long for speech (slow-voice.ts); else null. aula-voice is the voice that the button gives. */
  const slowAt = (current: Video, show: Look): string | null | undefined => {
    const { voice } = current;
    const default_voice = view.defaultVoice?.();
    if (voice == null || default_voice == null || voice === default_voice || voiceLoad != null) return null;
    return show.loading && show.wait?.kind === "speak" && slowIn(watching, current.name) ? voice : null;
  };

  /** Sends `event` to the state, then runs the effects of the change. */
  const dispatch = (current: Video, event: Event): void => {
    const old = state;
    state = next(old, event);
    // The waits for speech of this video count for the button of a slow voice.
    watching = watch(watching, { type: "step", video: current.name, state, now: capabilities.audio.now() });
    // The asked start counts until the sound plays.
    if (state.kind === "playing") current.start = null;
    // The sound follows the state: it stops when playback stops, and it plays from the position of
    // each new start. A stall and a new state of the build do not start it again: the worklet
    // plays on when the ready part grows.
    const was = old.kind === "playing";
    if (state.kind === "playing") {
      const again = event.type === "seek" || event.type === "chapter" || event.type === "choose";
      if (!was || again) play(current, state.at);
    } else if (was) pause();
    // The build makes the video after the place that the player gave it last: a seek, a new
    // chapter, or each second of play.
    if (state.kind !== "idle" && old.kind !== "idle" && state.asked !== old.asked && event.type !== "choose") {
      getBuildClientMemoized(capabilities).build.seek(current.name, placeAt(current.chapters, state.asked.at));
    }
    // While the player plays, the build has in work only the requests that the next chapters need
    // in time; else it uses all its workers (#1172).
    if ((state.kind === "playing") !== was)
      getBuildClientMemoized(capabilities).build.playing(state.kind === "playing");
    // A click that wants playback starts the clock. The browser stopped the clock while playback
    // is wanted: ask it to start again, and play when it runs (a return to the tab can continue
    // with no click when the browser allows it).
    if (CLICKS.has(event.type) && wants(state)) wake();
    if (event.type === "clock" && state.kind === "held") void capabilities.audio.resume();
    // The screen stays on while the viewer wants playback (#931): a pause, the end of the video,
    // another video and an error let it sleep.
    capabilities.page.holdWake(awake(state));
    if (state.kind === "paused" && wants(old)) {
      const at = paragraphAt(current.video.chapters, state.at);
      if (at != null) capabilities.page.card?.paused(at);
    }
  };

  /** Takes a message of the worklet: a segment of its clock, or a stall. A message of an older
   * command is old news. */
  capabilities.audio.listen((message: FromProcessor) => {
    if (message.id !== command) return;
    const at = message.at + sound.offset(message.generation);
    if (message.kind === "segment") {
      segments.push({ time: message.time, at, moving: message.moving, speed: message.speed });
      // The page reads the position at the speaker, a little before now: keep a few segments.
      if (segments.length > 8) segments = segments.slice(-8);
      return;
    }
    if (video && state.kind === "playing") dispatch(video, { type: "stalled", at, facts: facts(video) });
  });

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

  /** Sends a seek of the viewer to the state: the asked start of the video does not count any more. */
  const seek = (type: "seek" | "chapter", to: number): void => {
    if (video) video.start = null;
    click((known) => ({ type, to, facts: known }));
  };

  /** Moves the video to its asked start. Each move of the timeline calls it again. */
  const toStart = (current: Video): void => {
    const to = current.start && startSecond(current.video.chapters, current.start);
    if (to != null && position() !== to) dispatch(current, { type: "seek", to, facts: facts(current) });
  };

  /** Shows the frame of video second `now`, or nothing while its chapter is not drawn. A clip plays
   * at `clipRate`: the speed of the clock. The camera reads the frame divided by that speed (#1247),
   * so it moves at its 1× pace in real time, and the picture is a function of the position and the
   * speed: the same after a seek or a pause. Returns the caption there (`captionAt`). */
  const draw = (current: Video, now: number, running: boolean, clipRate: number): CaptionPlace | null | undefined => {
    const index = chapterAt(current.chapters, now);
    const chapter = current.loaded[index];
    if (!chapter) {
      view.show(null, 0, 0);
      view.embed(null);
      return null;
    }
    const timed = current.video.chapters[index];
    const seconds = Math.max(now - (timed?.start.seconds ?? 0), 0);
    const embed = timed?.clips.find((clip) => clip.start.seconds <= now && now < clip.end.seconds);
    view.embed(
      embed
        ? {
            key: `${String(index)}:${String(embed.start.sample)}:${embed.path}`,
            path: embed.path,
            ...(embed.image == null ? {} : { image: embed.image }),
            kind: embed.kind,
            background: chapter.source.background,
            offset: now - embed.start.seconds,
            playing: running,
            speed: clipRate,
          }
        : null,
    );
    view.show(index, seconds, seconds / clipRate);
    const at = captionAt(timed?.captions ?? [], now);
    return at && { chapter: index, ...at };
  };

  /** Takes chapter `index` of the build (undefined: none): a new drawing loads its picture, and
   * each new cue sound its sound. */
  const take = (current: Video, index: number, chapter: BuiltChapter | undefined | null): void => {
    if (!chapter) {
      if (current.loaded[index]) {
        current.loaded[index] = undefined;
        view.remove(index);
      }
      return;
    }
    if (current.loaded[index]?.source.scene !== chapter.scene) {
      const { outlines, chapters } = current.video;
      const blocks = (chapters[index]?.captions ?? []).map((block) => block.shape);
      view.add(index, chapter, { outlines, blocks });
    }
    current.loaded[index] = { source: chapter };
  };

  /** Throws when the build stopped (no errors, no files that load) with less than `BUFFER` seconds
   * ready after its place, while the player waits: the build would never make the rest, and the
   * player would wait for it with no end. The check is at the place of the build, on the timeline
   * of the same state: a state that left the build before a seek does not count. */
  const stopped = (current: Video, build: BuildState): void => {
    if (state.kind !== "waiting" || build.building || build.errors.length > 0 || build.stems != null) return;
    // The state of the build has the old voice or the old speed: its chapters are not ready yet.
    if (current.expected != null || build.speed !== speed) return;
    const chapter = current.chapters[build.place.chapter];
    if (!chapter) return;
    const end = current.chapters[build.place.chapter + 1]?.start ?? current.duration;
    const at = chapter.start + Math.min(Math.max(build.place.seconds, 0), Math.max(0, end - chapter.start));
    if (at >= current.duration) return;
    const ready = readyAt(current, at);
    if (ready >= Math.min(at + BUFFER, current.duration)) return;
    throw new Error(
      `the build stopped with ${(ready - at).toFixed(2)} s ready after its place (${at.toFixed(2)} s of ${current.duration.toFixed(2)} s), and the player waits for ${String(BUFFER)} s: it would wait with no end`,
    );
  };

  /** Takes the build's new state: the timeline, the chapters and errors. */
  const update = (current: Video, build: BuildState): void => {
    // The ticks of the seek bar are places on it: a new length moves them too.
    const lengthChanged = current.duration !== build.duration;
    current.duration = build.duration;
    current.video = build.video;
    current.soundStarts = build.soundStarts;
    current.pieces = build.pieces;
    current.stems = build.stems;
    current.voice = build.voice;
    current.speed = build.speed;
    current.speeches = build.speeches;
    current.paragraphs = build.paragraphs;
    current.markdown = build.markdown;
    current.building = build.building;
    if (current.expected === build.voice) current.expected = null;
    const timeline = build.timeline;
    if (timeline.length !== current.chapters.length || !timeline.every((c, i) => same(c, current.chapters[i]))) {
      const moved = current.chapters.length > 0 && timeline.some((c, i) => c.start !== current.chapters[i]?.start);
      if (moved) {
        // The position keeps its place in its chapter.
        const index = chapterAt(current.chapters, position());
        const by = (timeline[index]?.start ?? 0) - (current.chapters[index]?.start ?? 0);
        dispatch(current, { type: "shift", by });
        // The sound moves with the position.
        sound.shift(by);
        segments = segments.map((segment) => ({ ...segment, at: segment.at + by }));
      }
      current.chapters = timeline;
      view.chapters(timeline, current.duration);
    } else if (lengthChanged) {
      view.chapters(timeline, current.duration);
    }
    const count = Math.max(build.chapters.length, current.loaded.length);
    for (let index = 0; index < count; index++) {
      const chapter = build.chapters[index];
      if (chapter !== current.loaded[index]?.source) take(current, index, chapter);
    }
    view.transcript(transcriptOf(current));
    view.article(current.paragraphs, current.markdown);
    refresh(current, speed);
    toStart(current);
    if (build.errors.length > 0) {
      const missing = build.errors.find((d) => d.code === NOT_LISTED_CODE);
      current.error = missing ? strings.app.videoNotInList : strings.app.videoCouldNotBeBuilt;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- in the page, `build.errors` are the build worker's `shown` diagnostics (client.ts spreads the state's `errors`, which the worker posts with their texts), read as their type
      view.fail(current.error, build.errors as ShownDiagnostic[]);
    } else if (current.error != null) {
      current.error = null;
      view.recover();
    }
    view.build(build.errors.length > 0 ? "failed" : build.building ? "running" : "done");
    dispatch(current, { type: "built", facts: facts(current) });
    sync(current);
    stopped(current, build);
  };

  return {
    choose: (name, wanted, start) => {
      const pending = video?.expected;
      const current: Video = {
        name,
        start,
        video: { sampleRate: 1, end: { sample: 0, seconds: 0 }, chapters: [], outlines: new Int32Array() },
        soundStarts: [],
        pieces: null,
        chapters: [],
        duration: 0,
        loaded: [],
        error: null,
        stems: null,
        voice: null,
        speed: null,
        // A pick of a voice whose files still load goes on in the next video: its chapters with
        // the voice before the pick are not ready either.
        expected: pending,
        speeches: [],
        paragraphs: [],
        markdown: "",
        building: true,
        parts: [],
      };
      video = current;
      view.clear();
      sound.reset();
      dispatch(current, { type: "choose", play: wanted, facts: facts(current) });
      view.build("running");
      getBuildClientMemoized(capabilities).build.watch(name, {
        changed: (build) => {
          view.watched(name, build);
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
      seek("seek", to);
    },
    chapter: (to) => {
      seek("chapter", to);
    },
    go: (at) => {
      if (!video) return;
      video.start = at;
      toStart(video);
    },
    paragraph: () => paragraphAt(video?.video.chapters ?? [], position()),
    position,
    plays: () => wants(state),
    place: () => placeAt(video?.chapters ?? [], position()),
    unlock: wake,
    voice: (load) => {
      voiceLoad = load;
    },
    expect: (voice) => {
      if (!video) return;
      const current = video;
      current.expected = voice == null || voice === current.voice ? null : voice;
      refresh(current, speed);
      dispatch(current, { type: "voice", facts: facts(current) });
      sync(current);
    },
    speed: (value) => {
      if (value === speed) return;
      speed = value;
      if (!video) return;
      const current = video;
      refresh(current, speed);
      dispatch(current, { type: "speed", facts: facts(current) });
      sync(current);
    },
    tick: () => {
      if (!video) return null;
      const current = video;
      // A change of the clock that the browser did not tell comes now, as a "clock" event.
      capabilities.audio.check();
      dispatch(current, { type: "frame", facts: facts(current) });
      // The picture, the caption and the time follow the sound that the viewer hears: the audio
      // time at the speaker. They read it at each frame, so a late frame skips to it.
      const heard = capabilities.audio.heard();
      const now = positionOf(state, played(heard));
      const show = shown(state, capabilities.audio.now());
      const caption = draw(current, now, show.running, pace(heard));
      const part =
        current.building && current.error == null
          ? makingAt(current.chapters, current.parts, current.duration, now)
          : null;
      return {
        now,
        duration: current.duration,
        playback: show.playback,
        caption,
        waiting: show.waiting,
        // The load of a voice shows also while the player is paused: a pick in the menu pauses
        // the video while the files of its voice download.
        loading: show.loading || voiceLoad != null,
        wait: voiceLoad && !show.loading ? waitAt(current, now, voiceLoad) : show.wait,
        slow: slowAt(current, show),
        error: show.failed ? current.error : null,
        chapter: chapterAt(current.chapters, now),
        ready: current.parts,
        readyEnd: readyAt(current, now),
        making: part ? { ...part, wait: waitAt(current, part.start, voiceLoad) } : null,
      };
    },
    visible: (visible) => {
      watching = watch(watching, { type: "visible", visible, now: capabilities.audio.now() });
    },
  };
}
