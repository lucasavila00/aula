// The player: one video, played while its files load and its sound is made.
//
// The state of the player (paused, waiting, playing, ...) is in playback.ts: one state, and one
// pure function `next` that changes it. Each event (a click, a new state of the video, a change
// of the audio clock, the place of the sound) goes through `dispatch`, which calls `next` and then
// runs the effects of the change: it plays or stops the sound, tells the paint worker where the
// position is, and starts the audio clock. The page shows only what the state gives (`shown`).
//
// The sound moves the player: while it plays, the output tells its place about four times a second, also in a hidden tab.
// Each time, the player asks for more sound, holds when it is late, and ends at the end of the video (the event "moved"). An
// animation frame (`tick`) reads the position and draws. It decides nothing, because a hidden tab has no animation frames.
//
// A video is chosen to play (a click) or paused at 0:00 (the first video when the page opens: its files
// load, and the page shows its thumbnail). The thumbnail is a scene of one frame: the paint worker paints it on the
// canvas of the stage, as a chapter, at the size of the stage. The choice acts at once: the sound of the video
// before it stops, and the stage and the chapters are empty until the times of the new video come. Until
// the first sound of the chosen video, a wanted playback is `starting`; it is `playing` from the
// first sound on.
//
// The timeline (the start and the end of each chapter, cue and clip) comes with the times that the build saved, and no
// time changes after that. The paint worker (src/saved/host.ts) loads the files and makes the sound around the position. The
// player only plays, and reports its place: after each seek, when the position goes into another chapter, and one time for
// each second of play (`FOLLOW` of playback.ts). A paused player sends nothing. It gets the new state of the video after
// each change.
//
// The sound comes in pieces (`VideoState.pieces`), with the music and at the speed of the player: the player does no mixing.
// It sends them to the sound output (@beff/aula-voice, through feed.ts).
//
// A clip of an `embed` item plays in place of the world of its chapter, below screen space, while the position is in the
// clip's time (the silence of the cue sound, where the wait of the narration is). The player
// gives the page the clip and its offset on each animation frame, and the page plays the clip
// to that offset. The page gets the clips of a chapter with its scene, so it downloads them before they show. The
// player does not wait for a clip.
//
// The picture of a loaded chapter shows at once, also when it is paused or when no sound is ready.
// On every animation frame the view asks the paint worker for the picture of the chapter at the
// clock's time: there is no nearest frame.
//
// The ready parts of the video (`readyParts` of ready.ts) have a prepared scene and their sound. A scene is prepared when it is
// loaded and the paint worker has the bitmaps of its pictures. The player makes
// the list once for each new state of the video, and every use reads it: the start rule, the hold,
// the wait, the limit of the sound and the seek bar (#1025). So the bar never shows a part as
// ready where a seek waits.
// Playback starts, and starts again after a seek, when `BUFFER` (2) seconds of sound after the position
// are ready (or the rest of the video, when less is left). The voice can be slower than
// playback (on a slow CPU), and a file can be late: while it plays, playback
// holds at the position when fewer than `BUFFER` seconds of sound after it are ready (#1022). The hold is
// the state `waiting`, with the loading indicator and its reason, and the sound stops
// before the ready part ends. It plays again by the
// rule of a start.
//
// The sound is the clock of the video (#838, #851). The browser plays the samples that its audio
// element has, and the page only sends commands: play from a position, and pause. So a page thread that is busy for seconds
// does not stop it. The element gets no piece after the end of the ready part (the limit that the page
// sends): if the sound is late, it stops there, and the output says that it stalled. At
// each change of the transport it sends a segment of its clock: from an audio time, the position
// and whether it moves. The picture, the caption and the time read the position at the audio time
// at the speaker when the picture is on the screen (`heard`, and `ahead` of `tick`), on each
// animation frame: a late frame skips to the sound, and the sound never waits for a frame. While a play
// command waits for its sound, the position is the position of the command.
//
// The asked start of the video (`start` of `choose`, or `go`) is a paragraph: the position goes to it when the timeline
// comes. When another voice moves the timeline, the position keeps its place in its chapter, and the sound moves with it
// (feed.ts).
//
// While the viewer wants playback and the sound waits for the ready part, the state is `waiting`: after `DELAY`, the page
// shows a loading indicator, which names the first step that blocks the sound (`waitAt`).
//
// A pick of another voice in the menu is one wait at the position (`expect`): the sound of the old voice
// stops at once, and no chapter is ready until the state of the video has the new voice. Then
// playback goes on by the rule of every start.
// The paint worker loads by the same rule, so it never stops while the player
// waits. A state with no work and with less than `BUFFER` seconds ready after its place is a
// defect: the player throws it, and the page shows the error screen (`stopped`). It never waits
// for a worker that does nothing.
//
// The speed (#1151): at speed `k` the video time goes `k` times faster than the real time. The
// paint worker makes the sound at the speed (crates/aula-sound/src/stretch.rs: the voice keeps its pitch; the music plays at
// 1×, #1247), and the output plays it with a clock that moves `k` video seconds in each second.
// The picture, the caption, the seek bar and the clip read the position on that clock, so they
// follow it. The ambient motion reads the time divided by `k` (#1247): it keeps its 1× pace in real time.
// A change of the speed is one wait at the position, as the pick of a voice:
// the sound at the old speed stops at once, and no part is ready until the state of the video has the
// new speed (`refresh`).
//
// While the viewer wants playback, the page holds a screen wake lock (wake.ts, #931): the sound
// plays its sound with an audio element and the picture on a canvas, so the system does not know that a video
// plays, and it can dim or lock the screen.
//
// The browser starts the sound only in a click. Until then the player is `held`, and each play and each click on the controls
// asks the browser again. When the browser or the system stops the sound (a media key, a call), the player pauses, as after a
// click on pause. A sound that does not start is an error: it goes up to the page's error handler.

import type { Capabilities } from "@beff/diy";

import { placeOfSound } from "@beff/aula-voice/prepared";
import type { Paragraph } from "aula-contract";
import { type Behind, type CaptionBlock, captionAt } from "aula-engine";
import { clockOf } from "aula-ui/clock";
import { durationText } from "aula-ui/numbers";

import type { AudioCapability } from "./capabilities.ts";
import { feed } from "./feed.ts";
import {
  BUFFER,
  type Event,
  type Facts,
  IDLE,
  type Look,
  next,
  positionOf,
  shown,
  showsThumbnail,
  type State,
  type WaitReason,
  wants,
} from "./playback.ts";
import { readyEnd, readyParts, type Span } from "./ready.ts";
import { type ShapedCaptions, THUMBNAIL } from "./render/protocol.ts";
import { getVideosMemoized, type VideosIo } from "./saved/page-videos.ts";
import {
  hasPicture,
  type HeardPiece,
  type LoadedChapter,
  type Place,
  type PlayedClip,
  type PlayedVideo,
  type TimelineChapter,
  type VideoState,
} from "./saved/state.ts";
import { chapterAt, makingAt, placeAt, paragraphAt, startSecond } from "./timeline.ts";

/** True when two timeline chapters show the same. */
const same = (a: TimelineChapter, b: TimelineChapter | undefined | null): boolean =>
  a.title === b?.title && a.start === b.start;

/** What the player uses of the page: its sound, the wake lock of `page` (`holdWake`), and the videos
 * (`getVideosMemoized`). */
type PlayerCapabilities = Capabilities<AudioCapability | VideosIo>;

/** What the player shows: the pictures and the chapters. */
export interface View {
  /** Adds chapter `index`, hidden, in place of the one that is there: its scene (its number) and its size, with its captions, which the
   * paint worker draws, and the clips of its `embed` items, which the browser loads now. */
  add(
    index: number,
    chapter: Pick<LoadedChapter, "scene" | "width" | "height" | "background">,
    captions: ShapedCaptions,
    clips: readonly PlayedClip[],
  ): void;
  /** Calls `listener` with the number of each scene of `add` when it is prepared: the paint worker has the bitmaps of its
   * pictures. */
  onPrepared(listener: (scene: number) => void): void;
  /** Adds the scene of the thumbnail (its number), hidden: `show` shows it as the chapter `THUMBNAIL`. */
  thumbnail(scene: number): void;
  /** Removes chapter `index`'s scene and its clips, if loaded. */
  remove(index: number): void;
  /** Shows chapter `index` at second `seconds` of the chapter with the ambient motion at its second
   * `ambientSeconds`, or no picture (null). At speed `k` the ambient motion second is `seconds / k` (#1247): the
   * ambient motion keeps its 1× pace. With `behind` "clip" the picture is only screen space, over the clip of `embed`. */
  show(index: number | null | undefined, seconds: number, ambientSeconds: number, behind: Behind): void;
  /** Shows a clip of `add` below the picture, or no clip (null). The player calls it at
   * each animation frame: the page follows the clip to `offset`. */
  embed(clip: Clip | null | undefined): void;
  /** Removes every picture, chapter and error. */
  clear(): void;
  chapters(chapters: readonly TimelineChapter[], duration: number): void;
  /** The files of the video load or its sound is made (`true`), or nothing is in work. */
  working(working: boolean): void;
  /** Shows every chapter, each with its caption blocks, in order (the transcript). */
  transcript(chapters: readonly Transcribed[]): void;
  /** Shows the text of each paragraph of each chapter, by chapter index (the intro first,
   * with none), and the text of the video as Markdown: the article of the video (#1283). */
  article(paragraphs: readonly string[][], markdown: string): void;
  /** The video `name` is at `state`: the page names its voice in the Info dialog, and
   * shows its theme and its notice. */
  watched(name: string, state: VideoState): void;
  /** Playback came to the end of the video (`true`), or it left the end. The view gets it with no animation frame: a hidden
   * tab has none. */
  ended(ended: boolean): void;
}

/** A chapter in the transcript: its title, its start in video seconds, and its caption blocks
 * (`captions` of the video timeline, in video seconds). */
export interface Transcribed {
  title: string;
  start: number;
  blocks: readonly CaptionBlock[];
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
  /** Its chapter, and its place in the clips of the chapter. */
  chapter: number;
  place: number;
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
  /** What the video does, and what is in the middle of the picture (`Look` of playback.ts). */
  playback: Look["playback"];
  center: Look["center"];
  /** The caption block at the position and its word (`captionAt`), in a loaded chapter; else null. */
  caption: CaptionPlace | null | undefined;
  /** True while the viewer wants playback, the sound clock runs, and the ready part after the position is too short to
   * start: the state `waiting` of playback.ts. */
  waiting: boolean;
  /** True when the page shows the loading indicator: a wait longer than `DELAY` (playback.ts). */
  loading: boolean;
  /** What the player waits for while `waiting`, else null: the indicator names it. */
  wait: WaitReason | null | undefined;
  /** The index of the chapter at the position: the chapter that loads while `waiting`. */
  chapter: number;
  /** The ready parts of the video (`readyParts`): the same list until the state of the video changes.
   * The seek bar shows them. */
  ready: readonly Span[];
  /** Where the ready sound from the position ends: `now` when the position is not ready. */
  readyEnd: number;
  /** The part that loads now, and what loads there, while the paint worker works; else null. */
  making: Making | null | undefined;
}

/** The part that loads now (`makingAt` from the position), and the first step that it
 * waits for there: the same words as the loading indicator. */
interface Making extends Span {
  wait: WaitReason;
}

/** Every chapter of `current`, with its title, its start and its caption blocks: the transcript. */
const transcriptOf = (current: Video): Transcribed[] =>
  current.chapters.map(({ title, start }, index) => ({
    title,
    start,
    blocks: current.video.chapters[index]?.captions ?? [],
  }));

/** The video being watched: its name, its timeline, its loaded chapters and its sound. */
interface Video {
  name: string;
  /** The place that `choose` or `go` asked for, until the sound plays from it or the viewer seeks. Null after
   * that. */
  start?: Paragraph | null | undefined;
  /** The times of the chapters, of their cues and of their clips. */
  video: PlayedVideo;
  /** The sound around the position. */
  pieces: HeardPiece[];
  chapters: TimelineChapter[];
  duration: number;
  /** Each chapter whose scene is loaded, by index. */
  loaded: (LoadedChapter | undefined | null)[];
  /** The scene of its thumbnail that the view has. */
  thumbnail: number | null | undefined;
  /** The voice of the last state, or null before the first state. */
  voice: string | null | undefined;
  /** The speed of the sound of the last state, or null before the first state. */
  speed: number | null | undefined;
  /** The voice that the viewer picked while the last state has another one (`Player.expect`),
   * else null. Until a state has it, no chapter is ready: they have the old voice. */
  expected: string | null | undefined;
  /** The paint worker loads files or makes sound (`VideoState.working`). */
  working: boolean;
  /** The ready parts (`readyParts`). `refresh` makes them again after each change of what they come from. */
  parts: Span[];
}

/** The parts of `current` whose sound is made and whose scene is loaded, for each loaded chapter that `counts`. A scene of
 * the old voice shows, and it is not ready. */
const partsOf = (current: Video, counts: (chapter: LoadedChapter) => boolean): Span[] => {
  const loaded = current.loaded.map((chapter) =>
    chapter == null || chapter.stale || !counts(chapter) ? null : chapter,
  );
  return readyParts(current.video.chapters, loaded, current.pieces);
};

/** The controls of the player. */
export interface Player {
  /** Starts watching `name` at `start` (null: at 0:00). With `play`, it plays: call it inside the click,
   * which unlocks the sound. Without, it stays paused and shows the frame there when its scene is loaded. */
  choose(name: string, play: boolean, start?: Paragraph | null | undefined): void;
  toggle(): void;
  play(): void;
  pause(): void;
  /** Seeks to video second `seconds`; the paint worker loads the files there next. */
  seek(seconds: number): void;
  /** Seeks to a chapter's start and plays. */
  chapter(start: number): void;
  /** Goes to the start of a paragraph, as `choose` with a start: the position stays at that paragraph when the
   * timeline moves. */
  go(at: Paragraph): void;
  /** The last paragraph that starts at or before the position (`paragraphAt`). */
  paragraph(): Paragraph | null | undefined;
  /** The position now, in video seconds: 0 before a video is chosen. */
  position(): number;
  /** Whether the viewer wants playback now: the video plays, or it plays when it is ready. */
  plays(): boolean;
  /** The position now, as a place on the player's timeline: the paint worker uses it as it is. */
  place(): Place;
  /** Starts the sound clock: call it inside a click. A video that plays later, out of a click,
   * then has its sound. */
  unlock(): void;
  /** The viewer picked a voice, and the video plays `voice` from now. Until the state of the video has that
   * voice, the player waits at the position: the sound of the old voice stops at once. */
  expect(voice: string): void;
  /** The video plays at `speed` from now (#1151), 1 at the start.
   * Until the state of the video has that speed, the player waits at the position: the sound at the old
   * speed stops at once. */
  speed(speed: number): void;
  /** Draws this animation frame: shows its picture; null before a video is chosen. It does not change the state. The picture
   * is on the screen `ahead` seconds after the animation frame of time `time` (milliseconds). */
  tick(time: number, ahead: number): Moment | null | undefined;
}

/** Where the ready part from video second `from` ends (`readyEnd` on the ready parts). */
const readyAt = (current: Video, from: number): number => readyEnd(current.parts, from);

/** The seconds of a piece of the sound at speed 1 (crates/aula-sampler/src/saved.rs). */
const PIECE = 0.24;

/** What a wait at video second `from` waits for: the first step that blocks the sound, in the chapter of the first missing
 * sound. A piece of the sound can go over the start of a chapter: it waits for the first sentence of that chapter, not
 * for the silence before it. */
function waitAt(current: Video, from: number, prepared: ReadonlySet<number>): WaitReason {
  if (current.chapters.length === 0) return { kind: "video" };
  const chapter = chapterAt(current.chapters, readyAt(current, from) + PIECE * (current.speed ?? 1));
  const loaded = current.loaded[chapter];
  // A scene of the voice before a change shows, and the scene of the new voice loads.
  const picture = loaded == null || loaded.stale || !prepared.has(loaded.scene) || current.expected != null;
  return { kind: picture ? "picture" : "sound", chapter };
}

/** The events that come from a click: each one starts the audio clock when it wants playback. */
const CLICKS: ReadonlySet<Event["type"]> = new Set(["choose", "play", "toggle", "seek", "chapter"]);

/** A segment of the clock of the sound output, in video seconds: from audio time `time`, the position is `at`
 * (on the page's timeline), and it moves `speed` video seconds in each second, or it stops. */
interface Segment {
  time: number;
  at: number;
  moving: boolean;
  speed: number;
}

export function createPlayer(capabilities: PlayerCapabilities, view: View): Player {
  let video: Video | null | undefined = null;
  /** The state of the player: only `dispatch` changes it. */
  let state: State = IDLE;
  const sound = feed(capabilities.audio);
  /** The last command to the output, and the segments of its clock since that command. */
  let command = 0;
  let segments: Segment[] = [];
  /** The speed of the player (`speed`). */
  let speed = 1;
  /** The numbers of the prepared scenes. */
  const prepared = new Set<number>();

  /** Makes the ready parts of `current` again, after a change of its timeline, its chapters, its sound, its pick of a voice
   * or the speed: until the state has the picked voice and the speed of the player, no part is ready. */
  const refresh = (current: Video): void => {
    const waits = current.expected != null || current.speed !== speed;
    current.parts = waits ? [] : partsOf(current, (chapter) => prepared.has(chapter.scene));
  };

  /** The position of the sound at audio time `time`: from the last segment before it. Before the
   * first segment of the last command (it waits for its sound), the position of the state. */
  const played = (time: number): number => {
    const at = state.kind === "idle" ? 0 : state.at;
    const segment = segments.findLast((s) => s.time <= time);
    if (!segment) return at;
    return placeOfSound(segment, time, segment.speed);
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
      speed,
      last: last >= 0 && current.loaded[last] != null,
      ready: (from) => readyAt(current, from),
      wait: (at) => waitAt(current, at, prepared),
    };
  };

  /** Sends the sound and the limit (the end of the ready part from the position). */
  const sync = (current: Video): void => {
    const from = position();
    sound.sync(
      new Map(current.pieces.map((piece) => [piece.index, piece])),
      current.speed ?? speed,
      from,
      readyAt(current, from),
      readyAt(current, from) >= current.duration,
    );
  };

  /** Plays the sound from video second `at`. */
  const play = (current: Video, at: number): void => {
    command++;
    segments = [];
    sync(current);
    sound.play({ id: command, at });
  };

  /** Stops the sound: its gain falls, then its position stops. */
  const pause = (): void => {
    command++;
    segments = [];
    capabilities.audio.send({ kind: "pause", id: command });
  };

  /** Starts the clock when it does not run. Call it inside a click. Each call asks again, also
   * while an earlier start waits: a browser starts the clock only in a click, and keeps a start
   * out of a click pending. */
  const wake = (): void => {
    if (capabilities.audio.running()) return;
    capabilities.audio.resume();
  };

  /** Sends `event` to the state, then runs the effects of the change. */
  const dispatch = (current: Video, event: Event): void => {
    const old = state;
    state = next(old, event);
    // The asked start counts until the sound plays.
    if (state.kind === "playing") current.start = null;
    // The sound follows the state: it stops when playback stops, and it plays from the position of
    // each new start. A stall and a new state of the video do not start it again: the output
    // plays on when the ready part grows.
    const was = old.kind === "playing";
    if (state.kind === "playing") {
      const again = event.type === "seek" || event.type === "chapter" || event.type === "choose";
      if (!was || again) play(current, state.at);
    } else if (was) pause();
    // The paint worker loads after the place that the player gave it last: a seek, a new
    // chapter, or each second of play.
    if (state.kind !== "idle" && old.kind !== "idle" && state.asked !== old.asked && event.type !== "choose") {
      getVideosMemoized(capabilities).seek(current.name, placeAt(current.chapters, state.asked.at));
    }
    // A click that wants playback starts the clock.
    if (CLICKS.has(event.type) && wants(state)) wake();
    // The screen stays on while the viewer wants playback (#931): a pause, the end of the video,
    // and another video let it sleep.
    capabilities.page.holdWake(wants(state));
    const ended = state.kind === "ended";
    if (ended !== (old.kind === "ended")) view.ended(ended);
    if (state.kind === "paused" && wants(old)) {
      const at = paragraphAt(current.video.chapters, state.at);
      if (at != null) capabilities.page.card?.paused(at);
    }
  };

  /** Takes a message of the output: a segment of its clock, or a stall. A message of an older
   * command is old news. */
  capabilities.audio.listen((message) => {
    if (message.id !== command) return;
    // A media key, a call, or headphones that a person took off: the same as a click on pause.
    if (message.kind === "stopped") {
      click((known) => ({ type: "pause", facts: known }));
      return;
    }
    if (message.kind === "asked") {
      click((known) => ({ type: "play", facts: known }));
      return;
    }
    if (message.kind === "moved") {
      if (video) dispatch(video, { type: "moved", facts: facts(video) });
      return;
    }
    const heard = sound.heard(message);
    if (message.kind === "segment") {
      segments.push({ time: message.time, at: heard.at, moving: message.moving, speed: heard.speed });
      // The page reads the position at the speaker, a little before now: keep a few segments.
      if (segments.length > 8) segments = segments.slice(-8);
      return;
    }
    if (video && state.kind === "playing") dispatch(video, { type: "stalled", at: heard.at, facts: facts(video) });
  });

  // The browser lets the page play: after the first click.
  capabilities.audio.changed(() => {
    if (video) dispatch(video, { type: "clock", facts: facts(video) });
  });

  view.onPrepared((scene) => {
    prepared.add(scene);
    if (video == null) return;
    refresh(video);
    dispatch(video, { type: "changed", facts: facts(video) });
    sync(video);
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

  /** Moves the video to its asked start, with an event of the kind `type`. Each move of the timeline calls it again. */
  const toStart = (current: Video, type: "seek" | "start"): void => {
    const to = current.start && startSecond(current.video.chapters, current.start);
    if (to != null && position() !== to) dispatch(current, { type, to, facts: facts(current) });
  };

  /** Shows the picture of video second `now`, or nothing while its scene is not loaded. Before the first sound, it shows
   * the thumbnail (`showsThumbnail`). A clip plays
   * at `clipRate`: the speed of the clock. The ambient motion reads the time divided by that speed (#1247),
   * so it moves at its 1× pace in real time, and the picture is a function of the position and the
   * speed: the same after a seek or a pause. Returns the caption there (`captionAt`). */
  const draw = (current: Video, now: number, running: boolean, clipRate: number): CaptionPlace | null | undefined => {
    if (showsThumbnail(state)) {
      view.show(THUMBNAIL, 0, 0, "world");
      view.embed(null);
      return null;
    }
    const index = chapterAt(current.chapters, now);
    const chapter = current.loaded[index];
    if (!chapter) {
      view.show(null, 0, 0, "world");
      view.embed(null);
      return null;
    }
    const timed = current.video.chapters[index];
    const seconds = Math.max(now - (timed?.start.seconds ?? 0), 0);
    const place = timed?.clips.findIndex((clip) => clip.start.seconds <= now && now < clip.end.seconds) ?? -1;
    const embed = timed?.clips[place];
    view.embed(
      embed
        ? {
            chapter: index,
            place,
            offset: now - embed.start.seconds,
            playing: running,
            speed: clipRate,
          }
        : null,
    );
    view.show(index, seconds, seconds / clipRate, embed != null && hasPicture(embed) ? "clip" : "world");
    const at = captionAt(timed?.captions ?? [], now);
    return at && { chapter: index, ...at };
  };

  /** Takes chapter `index` (undefined: it is not loaded any more). */
  const take = (current: Video, index: number, chapter: LoadedChapter | undefined | null): void => {
    if (!chapter) {
      if (current.loaded[index]) {
        current.loaded[index] = undefined;
        view.remove(index);
      }
      return;
    }
    if (current.loaded[index]?.scene !== chapter.scene) {
      const { outlines, chapters } = current.video;
      const blocks = (chapters[index]?.captions ?? []).map((block) => block.shape);
      // The outlines are of the whole video, and the message of a chapter moves its buffers to the paint worker: each
      // chapter gets a copy.
      view.add(index, chapter, { outlines: outlines.slice(), blocks }, chapters[index]?.clips ?? []);
    }
    current.loaded[index] = chapter;
  };

  /** Throws when nothing is in work, and less than `BUFFER` seconds are
   * ready after the place that the paint worker has, while the player waits: the rest would never come, and the
   * player would wait for it with no end. The check is at the place of the state, on the timeline
   * of the same state: a state that left the worker before a seek does not count. */
  const stopped = (current: Video, from: VideoState): void => {
    if (state.kind !== "waiting" || from.working) return;
    // The state has the old voice or the old speed: its chapters are not ready yet.
    if (current.expected != null || from.speed !== speed) return;
    const chapter = current.chapters[from.place.chapter];
    if (!chapter) return;
    const end = current.chapters[from.place.chapter + 1]?.start ?? current.duration;
    const at = chapter.start + Math.min(Math.max(from.place.seconds, 0), Math.max(0, end - chapter.start));
    if (at >= current.duration) return;
    // The bitmaps of a loaded chapter can still be in work: they are not the work of the state.
    const ready = readyEnd(
      partsOf(current, () => true),
      at,
    );
    if (ready >= Math.min(at + BUFFER * speed, current.duration)) return;
    const length = (seconds: number): string => durationText(seconds * 1000, { language: "en" });
    throw new Error(
      `the paint worker stopped with ${length(ready - at)} ready after its place (${clockOf(at)} of ${clockOf(current.duration)}), and the player waits for ${length(BUFFER * speed)}: it would wait with no end`,
    );
  };

  /** Takes the new state of the video. */
  const update = (current: Video, now: VideoState): void => {
    // The ticks of the seek bar are places on it: a new length moves them too.
    const lengthChanged = current.duration !== now.duration;
    current.duration = now.duration;
    current.video = now.video;
    current.pieces = now.pieces;
    current.voice = now.voice;
    current.speed = now.speed;
    current.working = now.working;
    if (current.expected === now.voice) current.expected = null;
    const { timeline } = now;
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
    const count = Math.max(now.chapters.length, current.loaded.length);
    for (let index = 0; index < count; index++) {
      const chapter = now.chapters[index];
      if (chapter !== current.loaded[index]) take(current, index, chapter);
    }
    if (now.thumbnail != null && now.thumbnail !== current.thumbnail) view.thumbnail(now.thumbnail);
    current.thumbnail = now.thumbnail;
    view.transcript(transcriptOf(current));
    view.article(now.paragraphs, now.markdown);
    refresh(current);
    toStart(current, "start");
    view.working(now.working);
    dispatch(current, { type: "changed", facts: facts(current) });
    sync(current);
    stopped(current, now);
  };

  return {
    choose: (name, wanted, start) => {
      const current: Video = {
        name,
        start,
        video: { sampleRate: 1, end: { sample: 0, seconds: 0 }, chapters: [], outlines: new Int32Array() },
        pieces: [],
        chapters: [],
        duration: 0,
        loaded: [],
        thumbnail: null,
        voice: null,
        speed: null,
        expected: null,
        working: true,
        parts: [],
      };
      video = current;
      view.clear();
      sound.reset();
      dispatch(current, { type: "choose", play: wanted, facts: facts(current) });
      view.working(true);
      getVideosMemoized(capabilities).watch(name, (now) => {
        view.watched(name, now);
        if (current === video) update(current, now);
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
      toStart(video, "seek");
    },
    paragraph: () => paragraphAt(video?.video.chapters ?? [], position()),
    position,
    plays: () => wants(state),
    place: () => placeAt(video?.chapters ?? [], position()),
    unlock: wake,
    expect: (voice) => {
      if (!video) return;
      const current = video;
      current.expected = voice === current.voice ? null : voice;
      refresh(current);
      dispatch(current, { type: "voice", facts: facts(current) });
      sync(current);
    },
    speed: (value) => {
      if (value === speed) return;
      speed = value;
      if (!video) return;
      const current = video;
      refresh(current);
      dispatch(current, { type: "speed", facts: facts(current) });
      sync(current);
    },
    tick: (time, ahead) => {
      if (!video) return null;
      const current = video;
      // The picture needs the place of the sound more exactly than the sound tells it.
      capabilities.audio.check();
      // The picture, the caption and the time follow the sound that the viewer hears when they are
      // on the screen: the audio time at the speaker then. They read it at each frame, so a late
      // frame skips to it. The sound stops at the end of the video, and so does the picture.
      const heard = capabilities.audio.heard(time) + ahead;
      const now = Math.min(positionOf(state, played(heard)), current.duration);
      const show = shown(state, capabilities.audio.now());
      const caption = draw(current, now, show.running, pace(heard));
      const part = current.working ? makingAt(current.chapters, current.parts, current.duration, now) : null;
      return {
        now,
        duration: current.duration,
        playback: show.playback,
        center: show.center,
        caption,
        waiting: show.waiting,
        loading: show.loading,
        wait: show.wait,
        chapter: chapterAt(current.chapters, now),
        ready: current.parts,
        readyEnd: readyAt(current, now),
        making: part ? { ...part, wait: waitAt(current, part.start, prepared) } : null,
      };
    },
  };
}
