// The video build of the web app: one object over the repository's projects and the narrator. The
// build keeps one video, the chosen one, and the player watches the state of its build.
//
// The build loads the repository's projects (the project modules of the bundles) one time. A video loads
// its chapters only when it is built. The page lists the videos from the site list, so the build lists
// nothing.
//
// The clock of a cue is its speech: the narrator gives the length and the word times of a sentence
// only when it makes its sound (`speak`), for every voice. So the build makes two things for each
// chapter:
//
// 1. The speech of each sentence. The build keeps its samples and the times of its words.
// 2. The drawing, when every sentence of the chapter has its speech. The engine puts the sentences of
//    each cue together with the pauses of the script (`joinSpeech`). The build makes the narration of the
//    chapter from the clocks (`timeChapter`) and draws the chapter on it. The drawing gives the
//    scene, the warnings, and the timeline of the chapter (`DrawnTimeline`): its length with
//    every wait, the place of each cue sound (its pieces between the waits) and of each clip.
//
// The audio of a chapter is one buffer, mixed by the engine (`chapterMixer` of
// aula-music, the mixer of `aula export` too): the music of the chapter and the speech
// of each spoken cue, which the engine places by the pieces of its cue. After the build draws a
// chapter, it makes its mixer (`scored`): the mixer keeps the music, whose level comes from the
// loudness of each speech. A drawn chapter has the speech of each of its cues, so the export and
// the page give the mixer the same speeches. The first mix resamples the whole chapter at the rate
// of the player, so it goes in steps of `MIX_STEP` seconds, and the worker takes the messages of
// the page between two steps.
//
// A prebuilt voice has no mixer: the sound of each chapter is one file, which the build of the site mixed
// (`aula mix`, ADR 63), and its times give its exact timeline before a file loads. The build of the page draws the chapter on
// the clocks of the times, reads its file (`READS` at the same time, the window first), and changes the sound to the
// rate and the speed of the player (`savedSound` of aula-music): the speech and the music together. It never
// reads a sentence or a stem.
//
// The mix is at the player's speed (#1151): at speed `k` the engine stretches it to `1 / k` of its
// length with the same pitch, so the player plays it `k` times faster on its clock. A change of the
// speed drops the sound of each chapter, and the build mixes them again at the new speed in steps,
// the window first: the same path as a first mix, with the chapter's mixer.
//
// A project with music needs the stems of its bed. The build loads them when it loads the
// project, before the first play: the state says how many are loaded (`stems`) until all are, and
// the player waits for them (it shows "Loading music…" with that count). The chapters have no audio before. The
// music is one download at the start of each video: all its stems, and no other rule (ADR 06).
//
// The state of the loop is one value (`Build.loop`), and `next` of build-loop.ts is the only
// function that changes it: each seek, new setting, halt, and the end of each load, step and speech is an
// event. The loop runs while the build is building (`loading`, `working`, `settling`), and starts
// when the state comes into one of them. A seek while the loop waits for its speeches gives it new
// steps (#805).
//
// The build makes the video on demand (#1033), in a window of seconds after the position (the
// place of the last seek or second of play, `place`):
//
// - The window: the chapter at the position, the next chapter, and each later chapter whose first
//   cue starts before the position plus `KEEP_SECONDS`. A chapter is drawn whole: all its cues are
//   work, also the ones before the position.
// - The order: the cue at the position to the end of its chapter, then the earlier cues of that
//   chapter, then the next chapters of the window.
// - The requests in work (#1172): the fewest that make each chapter of the window that is not
//   ready before the player gets to it (`workersNeeded` of schedule.ts, `Build.limit`), up to the
//   workers of the voice (`VoiceLike.workers`), or up to `READS` files of a prebuilt voice. A chapter is a due: its work is the estimated
//   speech seconds of its sentences with no speech, times the measured seconds of work for one second
//   of speech of the voice; its time left is the time until the player gets to it, at the play
//   speed, less the lead `FILL_SECONDS`. So the chapter at the position, a chapter less than 20 s
//   away, and every chapter while the player does not play (paused, waiting, or not started) get
//   all the workers; a far chapter gets 1; a window that is all ready gets none. The unit is the
//   chapter (#1097): a chapter plays only when it is drawn, and its drawing needs the speech of
//   each of its cues, so it is ready all at once. The build applies the limit, not the pool: no
//   cue waits in its queue, and the pool starts a worker only for a request. The loop looks at the
//   position again before each request, so a seek needs no cancel. A request in work is not
//   stopped, and it keeps its place in the limit.
// - The kept part: from `BEHIND_SECONDS` before the position to `KEEP_SECONDS` after it. Each other
//   chapter loses its drawing and the mixed sounds of its cues. The build keeps the speech of each
//   sentence that it got, for the open video and voice, and the length of the chapter:
//   speech is slow to make and small (#1106). A seek back draws the chapter at once from them, and
//   asks the narrator for nothing.
//
// The build does not measure the chapters outside the window: until it is drawn, a chapter has the length of the
// engine's estimate from the text (`estimateNarration`). With a prebuilt voice, it has the timeline of its file of times
// from the start (`VoiceLike.times`). A drawn chapter keeps
// its timeline, even after its drawing is dropped. The engine makes the video timeline from them
// with `videoTimeline` (the start and the end of each chapter, cue and clip), and the build
// publishes it as `BuildState.video`.
//
// A seek does not wait for a speech in progress that it made useless: the loop goes on at once
// (the drawing of the new chapter runs while the narrator ends that speech), and the build keeps
// the speech when it comes (#764).
//
// The build keeps the speech of each sentence of the chosen video by its name (`speechHash` of the
// engine), and the file of each chapter of a prebuilt voice by its name. The name of a speech has the voice, the language and the text, and nothing that a viewer can set
// (docs/adr/59-speech-is-one-sentence.md). After a new setting of the voice, the pauses or the
// mix, it runs the loop again from the player's position. It draws the chapters of the kept part again, and
// the narrator gets a request only for a sentence with no speech: none after a new pause. A drawing whose
// hash matches the published one is not published again. After a pass, the build drops the names that the
// script no longer has.

import type { Capabilities } from "@beff/diy";
import {
  type Either,
  fault,
  error,
  type Diagnostic,
  type DrawnTimeline,
  estimateNarration,
  type Narration,
  type ScriptCue,
  type Sentence,
  type SentenceSpeech,
  getEngine,
  getEngineMemoized,
  Lazy,
  once,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
  videoMarkdown,
} from "aula-engine";
import type { ChapterTimes, SentenceTimes } from "aula-engine/contract";
import type { ClockCapability } from "aula-engine/capability";
import { catalogVoice, type NarrationLanguage, type ResolvedMusic, type Track } from "@beff/aula";
import {
  chapterMixer,
  loadMusicBed,
  type LoadedBed,
  type MusicMix,
  pickBed,
  savedSound,
  type SoundSteps,
  type StemFile,
  stemSamples,
} from "aula-music";
import { cueSentences, effectiveVoice, type Speech, timeChapter, type VoiceChoice } from "aula-voice";

import { building, errorsOf, type Facts, IDLE, type Loop, type LoopEvent, next } from "./build-loop.ts";

import {
  listedRepository,
  type ModulesCapability,
  type StageCapability,
  type RepositoryCapability,
} from "./built-repository.ts";
import { type Due, workersNeeded } from "./schedule.ts";
import {
  type BuildLike,
  type BuildState,
  type BuildWatcher,
  type BuiltChapter,
  type Place,
  type PlayedVideo,
  type PlayerTheme,
  type Tuning,
  type VoiceCapability,
} from "./video-types.ts";
import { type LocalVideo, paragraphsOf, playerTheme } from "./loaded-repository.ts";

/** The build error when the chosen name is not in the list (a rename,
 * a removal, or an empty list). The player shows it and keeps the app running. */
export const NOT_LISTED_CODE = "not-listed";

/** The message of {@link NOT_LISTED_CODE}. */
const notListedMessage = (name: string): string => `This video is not in the list (${name}).`;

/** The listed videos of a repository. */
export interface ListedRepository {
  /** The ids of the listed videos, in order. */
  ids: readonly string[];
  /** The listed video `id` with its chapters loaded (`loadProject`), one time for each id (a keyed
   * lazy, ADR 17); null when the list does not have it. */
  project(id: string): Promise<Either<Diagnostic[], LocalVideo>> | null | undefined;
}

/** The repository's projects, loaded from the files now on each call; a Left has the diagnostics of
 * the repository's code. */
export type LoadProjects = () => Promise<ListedRepository>;

export type BuildCapabilities = Capabilities<
  AssetsCapability | RunStorageCapability | ClockCapability | VoiceCapability
>;

/** The samples of the stems `files` of a music bed: a Left is why a file is not there (for
 * example an HTTP status), which the build shows as an error. `loaded` gets the count of the files
 * that are loaded, after each one. */
export type LoadStems = (
  files: readonly StemFile[],
  loaded: (done: number) => void,
) => Promise<Either<string, Int16Array[]>>;

/** A cue of the script, as the build makes it. */
interface Said {
  /** Its sentences, each with the name of its speech. */
  sentences: { name: string; sentence: Sentence }[];
  /** The seconds between two of its sentences. */
  pause: number;
}

/** The most files of a prebuilt voice that the build reads at the same time: the title card is short, so the
 * chapter after it comes with it. */
const READS = 2;
/** The lead of the build: a chapter is due this many seconds before the player gets to it. It holds
 * what the estimate of the work does not count: the drawing and the mix of the chapter, a long cue
 * in work, the start of a worker. */
const FILL_SECONDS = 20;
/** The build makes the video to this many seconds after the position, and then it stops. */
export const KEEP_SECONDS = 180;
/** The build keeps the drawings and the speech of the chapters to this many seconds before the
 * position: a short seek back plays at once. */
const BEHIND_SECONDS = 30;

/** A chapter as the window of the build sees it, in seconds of the video: its start, its end and
 * the start and the end of each cue. A chapter that is not drawn has the places of the estimate
 * (`estimateNarration`), from its start. */
export interface WindowSpan {
  start: number;
  end: number;
  cues: { start: number; end: number }[];
}

/** The chapters of the window at `at` (in chapter `chapter`), in order: that chapter, the next
 * chapter, and each later chapter whose first cue starts before `at` plus `KEEP_SECONDS`. */
export function windowChapters(spans: readonly WindowSpan[], chapter: number, at: number): number[] {
  const chapters: number[] = [];
  for (let index = Math.max(0, chapter); index < spans.length; index++) {
    const span = spans[index];
    if (!span) break;
    const first = span.cues[0]?.start ?? span.start;
    if (index > chapter + 1 && first >= at + KEEP_SECONDS) break;
    chapters.push(index);
  }
  return chapters;
}

/** A 64-bit hash over `parts`, mixing each part's length at its boundary so a large scene is
 * fingerprinted without copying or retaining it in `Drawing.made`. */
function hashParts(parts: readonly (string | Uint8Array)[]): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (const part of parts) {
    for (let i = 0; i < part.length; i++) {
      const ch = typeof part === "string" ? part.charCodeAt(i) : (part[i] ?? 0);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ part.length ^ 0x9e3779b9, 2654435761);
    h2 = Math.imul(h2 ^ part.length ^ 0x85ebca6b, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

/** One drawing of a chapter. */
interface Drawing {
  /** Hash of what it was made from: its speech, the timeline, the scene, the background
   * and the music. */
  made: string;
  /** What its audio is made from: its speech, the timeline but its picture frames, the
   * music and its place in the video. A new drawing with the same audio (a new picture alone)
   * keeps the mixer and the audio. */
  heard: string;
  chapter: BuiltChapter;
  /** Makes the mixer of the chapter at the rate `rate`, in the engine: from its speech and the music, or from the file of
   * a prebuilt voice. Null while the stems of the music or the file load. */
  mix: (rate: number) => SoundSteps | null | undefined;
  /** The mixer of the chapter: none before its first mix, and none when it is stale. */
  mixer?: SoundSteps | undefined | null;
  /** True for a drawing of a voice that no longer speaks the video (`hold`). */
  stale: boolean;
}

/** The next thing that the loop makes. */
type Step =
  | ({ kind: "speak" } & Said["sentences"][number])
  | { kind: "read"; name: string; seconds: number }
  | { kind: "draw"; chapter: number };

/** The seconds of the audio of a chapter that the build resamples before it waits (`Build.scored`):
 * about 10 ms of work in a browser, so a message of the page (a click on another video) does not
 * wait for a whole chapter. A mix that only adds (at the rate of the narration) does not wait. */
const MIX_STEP = 4;

/** The music bed of a build: the project has no music, its stems are still loading, or the
 * bed is loaded. (One absent value cannot say all three: no music mixes at once, a loading
 * bed waits, and the state shows the stems only while they load.) */
/** The key of the bed of `seed` in `track`: a build keeps one bed, and loads another for another key. */
const bedKey = (track: Track, seed: string): string => JSON.stringify([track, seed]);

type BedState = { _tag: "none" } | { _tag: "loading" } | { _tag: "ready"; bed: LoadedBed };

/** True when `a` and `b` are the same music bed state (the same loaded bed, when ready). */
function sameBed(a: BedState, b: BedState): boolean {
  return a._tag === b._tag && (a._tag !== "ready" || b._tag !== "ready" || a.bed === b.bed);
}

/** The build of the chosen video. */
class Build {
  readonly name: string;
  /** The rate of the player's sound: each chapter is mixed at it. Null until the player gives it
   * (its first play): until then the chapters have no sound. */
  soundRate: number | null | undefined;
  /** The speed of the player: each chapter is mixed at it, and the time left to a chapter is
   * divided by it. */
  speed: number;
  /** True while the player plays: the build has in work only the requests that the deadlines need
   * (`limit`). */
  playing = false;
  /** The requests of the voice that ended: the seconds from each request to its speech, and the
   * seconds of speech that they gave. `spent / spoken` is the work for one second of speech. They
   * start again at a change of the voice. */
  totals = { spent: 0, spoken: 0 };
  constructor(name: string, soundRate: number | null | undefined, speed: number) {
    this.name = name;
    this.soundRate = soundRate;
    this.speed = speed;
  }
  /** The state of the loop: `send` changes it. */
  loop: Loop = IDLE;
  /** The loaded project of this build: null before the first load. */
  project: LocalVideo | null | undefined = null;
  /** The voice that speaks the video (`VoiceLike.effective`), set at each load. */
  voice: string = "";
  /** The times of each chapter by a prebuilt voice, set at each load. Null: the voice speaks in the browser. */
  times: readonly ChapterTimes[] | null | undefined = null;
  /** The samples a second of the voices, set at each load. */
  speechRate = 1;
  /** The language of the loaded video (#1429): the repository's `aula.json` language. */
  language(): NarrationLanguage {
    if (this.project == null) return fault("the language of a video that has not loaded", "report it");
    return this.project.language;
  }
  /** The workers of the voice (`VoiceLike.workers`), or `READS` for a prebuilt voice, set at each load. */
  workers = 1;
  /** The fields of the project's theme for the player's settings, set at each load: null before
   * the first load. */
  theme: PlayerTheme | null | undefined = null;
  /** The player's pauses and mix of the last load (`localVideos(...).tune`, #1115), as JSON: null
   * before the first load. */
  tuned: string | null | undefined = null;
  /** The mix of the music of the last load. */
  mix: MusicMix | null | undefined = null;
  titles: string[] = [];
  script: ScriptCue[][] = [];
  /** The cues of the script with the names of their speech by the voice, set at each load. */
  said: Said[][] = [];
  /** The engine's estimate of each chapter, from its text. */
  estimates: Narration[] = [];
  /** The text of each paragraph of each chapter, by index, the title card first with none
   * (`BuildState.paragraphs`, #1283). */
  paragraphs: string[][] = [];
  /** The text of the video as Markdown (`BuildState.markdown`): empty before its first load. */
  markdown = "";
  /** The timeline of each chapter that was drawn, kept across drawing drops: the video timeline
   * reads it in place of the estimate. */
  timelines: (DrawnTimeline | undefined | null)[] = [];
  /** The video timeline of `timelines` and `estimates` (`played`): null after a change of them. */
  timed: PlayedVideo | null | undefined = null;
  /** Timing warnings recorded per chapter in the latest project load. */
  warnings: Diagnostic[][] = [];
  /** The published drawing of each chapter (only the chapters of the kept part have one). */
  drawings: (Drawing | undefined | null)[] = [];
  /** The chapters that this pass drew (cleared when a chapter is dropped outside the window). */
  drawn: boolean[] = [];
  /** The speech of each sentence, by its name. The build keeps it also outside the kept part. */
  kept = new Map<string, SentenceSpeech>();
  /** The file of the sound of each chapter of a prebuilt voice, by its name. The build keeps it also outside the kept
   * part. */
  sounds = new Map<string, Uint8Array>();
  /** The position: the place of the last seek, or of the player at the last new setting. */
  place: Place = { chapter: 0, seconds: 0 };
  /** The speeches and the reads in progress, by their name. */
  speaking = new Map<string, Promise<void>>();
  /** Resolves at the next seek: the loop stops its wait for a speech in progress. */
  seeked = Promise.withResolvers<void>();
  /** The player that watches this build, if any. */
  watcher: BuildWatcher | null | undefined = null;
  /** The last loop: it rejects with an error that stopped it. */
  done: Promise<void> = Promise.resolve();
  /** The music bed of the project's track and seed (`key`, `bedKey`), once its stems are loaded:
   * its stems, and the mix that
   * made it. */
  bed: { key: string; stems: readonly Int16Array[]; mix: MusicMix; bed: LoadedBed } | null | undefined = null;
  /** True while `scored` mixes the chapters: the build works (`BuildState.building`), as the
   * sound of a drawn chapter comes after its mix. */
  mixing = false;
  /** True when the page left this build (another video, or a halt): its mixes stop. */
  left = false;
  /** The mixes in progress (`scored`): resolved when none runs. */
  scoring: Promise<void> = Promise.resolve();
  /** The bed (`bedKey`) whose stems are loading. */
  loading: string | null | undefined = null;
  /** How many stems of the bed are loaded, while they load. */
  stems = { done: 0, total: 0 };
  /** The stems did not load: an error that each pass keeps. */
  musicError: Diagnostic | null | undefined = null;

  /** The music of the loaded project: false before it loads. */
  music(): ResolvedMusic {
    return this.project?.music ?? false;
  }

  /** The bed of the project's music: none with no music or with a prebuilt voice, whose files have it, and loading while
   * its stems load. */
  musicBed(): BedState {
    const music = this.music();
    if (music === false || this.times != null) return { _tag: "none" };
    const bed = this.bed;
    const key = bedKey(music.track, music.seed);
    return bed?.key === key ? { _tag: "ready", bed: bed.bed } : { _tag: "loading" };
  }

  /** Drops the drawing of chapter `index`, and frees its mixer. */
  drop(index: number): void {
    this.drawings[index]?.mixer?.[Symbol.dispose]();
    this.drawings[index] = undefined;
  }

  /** Frees the mixers of every drawing: the build is dropped. */
  free(): void {
    this.drawings.forEach((_, index) => {
      this.drop(index);
    });
  }

  /** Keeps the drawing of each chapter of `chapters` (all by default) for its picture only
   * (`BuiltChapter.stale`): its mixer goes, and it has no sound and no spoken cue. The next drawing
   * of the chapter takes its place. */
  hold(chapters: readonly number[]): void {
    this.drawings.forEach((drawing, index) => {
      if (!drawing || drawing.stale || !chapters.includes(index)) return;
      drawing.mixer?.[Symbol.dispose]();
      const cues = drawing.chapter.cues.map((cue) => ({ ...cue, spoken: false }));
      this.drawings[index] = {
        ...drawing,
        mixer: undefined,
        stale: true,
        chapter: { ...drawing.chapter, cues, sound: undefined, stale: true },
      };
    });
  }

  /** The player plays at `speed` now: the sound of each chapter goes, and `scored` mixes it again at
   * that speed. The mix starts before the new state, so the state says that the build works: a
   * state with no sound and no work would say that the build stopped (#1219). */
  respeed(capabilities: Capabilities<RunStorageCapability>, speed: number): void {
    if (speed === this.speed) return;
    this.speed = speed;
    this.drawings.forEach((drawing, index) => {
      if (!drawing?.chapter.sound) return;
      this.drawings[index] = { ...drawing, chapter: { ...drawing.chapter, sound: undefined } };
    });
    if (this.musicBed()._tag !== "loading" && this.soundRate != null) void this.scored(capabilities);
    this.changed(capabilities);
  }

  /** Gives the new state to the watcher. */
  changed(capabilities: Capabilities<RunStorageCapability>): void {
    this.watcher?.changed(this.state(capabilities));
  }

  /** The video timeline (`videoTimeline` of the engine) of the drawn chapters and of the estimates
   * of the others, with no frames of the scenes: the build and the player read no frame. Before
   * the script loads it has no chapters, and the engine may not be loaded yet. */
  played(capabilities: Capabilities<RunStorageCapability>): PlayedVideo {
    if (this.estimates.length === 0)
      return { sampleRate: 1, end: { sample: 0, seconds: 0 }, chapters: [], outlines: new Int32Array() };
    if (this.timed == null) {
      const engine = getEngine(capabilities);
      const { sampleRate, end, chapters, outlines } = engine.engine.videoTimeline(
        this.estimates.map((estimate, index) => {
          const timeline = this.timelines[index];
          return timeline ? { tag: "drawn", val: timeline } : { tag: "estimate", val: estimate };
        }),
        engine.catalog.fps,
        this.language(),
      );
      this.timed = {
        sampleRate,
        end,
        outlines,
        chapters: chapters.map(({ frames: _frames, ...chapter }) => chapter),
      };
    }
    return this.timed;
  }

  /** The chapter of the position, and the position in seconds of the build's timeline. */
  position(capabilities: Capabilities<RunStorageCapability>): { chapter: number; at: number } {
    const chapter = Math.min(Math.max(this.place.chapter, 0), Math.max(0, this.script.length - 1));
    const span = this.played(capabilities).chapters[chapter];
    if (!span) return { chapter, at: 0 };
    const at = span.start.seconds + Math.max(this.place.seconds, 0);
    return { chapter, at: Math.min(at, span.end.seconds) };
  }

  /** Each chapter as the window sees it (`WindowSpan`), from the video timeline. */
  spans(capabilities: Capabilities<RunStorageCapability>): WindowSpan[] {
    return this.played(capabilities).chapters.map(({ start, end, cues }) => ({
      start: start.seconds,
      end: end.seconds,
      cues: cues.map((cue) => ({ start: cue.start.seconds, end: cue.end.seconds })),
    }));
  }

  /** The chapters of the window (`windowChapters`). */
  window(capabilities: Capabilities<RunStorageCapability>): number[] {
    const { chapter, at } = this.position(capabilities);
    return this.script.length === 0 ? [] : windowChapters(this.spans(capabilities), chapter, at);
  }

  /** The chapters of the kept part: the window, and each chapter with a part from `BEHIND_SECONDS`
   * before the position to `KEEP_SECONDS` after it. */
  keptPart(capabilities: Capabilities<RunStorageCapability>): Set<number> {
    const { chapter, at } = this.position(capabilities);
    const spans = this.spans(capabilities);
    const kept = new Set(this.script.length === 0 ? [] : windowChapters(spans, chapter, at));
    spans.forEach((span, index) => {
      if (span.end > at - BEHIND_SECONDS && span.start < at + KEEP_SECONDS) kept.add(index);
    });
    return kept;
  }

  /** Drops the drawing of each chapter outside the kept part: the speeches and the clocks stay.
   * Returns true when a drawing was dropped. */
  prune(capabilities: Capabilities<RunStorageCapability>): boolean {
    const keep = this.keptPart(capabilities);
    let dropped = false;
    this.script.forEach((_, index) => {
      if (keep.has(index)) return;
      if (this.drawings[index] != null) {
        this.drop(index);
        dropped = true;
      }
      this.drawn[index] = false;
    });
    return dropped;
  }

  /** True when each sentence of `cue` has its speech. */
  whole(cue: Said): boolean {
    return cue.sentences.every(({ name }) => this.kept.has(name));
  }

  /** True when each cue of chapter `chapter` has its clock: its speech, or the times of a prebuilt voice. */
  clocked(chapter: number): boolean {
    if (this.times != null) return true;
    return (this.said[chapter] ?? []).every((cue) => this.whole(cue));
  }

  /** The cues that the window needs, nearest to the position first: the cue at the position to the
   * end of its chapter, then the earlier cues of that chapter, then each cue of the next chapters
   * of the window, in order. */
  work(capabilities: Capabilities<RunStorageCapability>): [number, number][] {
    const { chapter, at } = this.position(capabilities);
    const spans = this.spans(capabilities);
    const cues: [number, number][] = [];
    for (const index of this.script.length === 0 ? [] : windowChapters(spans, chapter, at)) {
      const all = (this.script[index] ?? []).map((_, cue): [number, number] => [index, cue]);
      let first = 0;
      if (index === chapter) {
        const found = spans[index]?.cues.findIndex((cue) => cue.end > at) ?? -1;
        first = found === -1 ? all.length : found;
      }
      cues.push(...all.slice(first), ...all.slice(0, first));
    }
    return cues;
  }

  /** A due (schedule.ts) for each chapter of the window that is not ready, in order. Its work is
   * the estimated speech seconds of its sentences with no speech, times the work for one second of
   * speech of the voice (`totals`). Its time left is the time until the player gets to its start,
   * at the speed, less the lead `FILL_SECONDS`. Each due is needed now while the player does not
   * play, and before the first speech of the voice (no measure). */
  dues(capabilities: Capabilities<RunStorageCapability>): Due[] {
    const { chapter, at } = this.position(capabilities);
    const spans = this.spans(capabilities);
    const { spent, spoken } = this.totals;
    const measured = this.playing && spoken > 0;
    const rate = measured ? spent / spoken : 0;
    return windowChapters(spans, chapter, at).flatMap((index) => {
      const span = spans[index];
      if (!span || this.playable(index)) return [];
      let unmade = 0;
      if (this.unread(index) != null) unmade = span.end - span.start;
      (this.said[index] ?? []).forEach(({ sentences }, i) => {
        const place = span.cues[i];
        const missing = sentences.filter(({ name }) => !this.kept.has(name)).length;
        if (place && missing > 0) unmade += ((place.end - place.start) * missing) / sentences.length;
      });
      const left = measured ? (span.start - at) / this.speed - FILL_SECONDS : 0;
      return [{ work: unmade * rate, left }];
    });
  }

  /** The most requests to the narrator that the build has in work now: the fewest workers that
   * make each due in time (`workersNeeded`), up to the workers of the voice. */
  limit(capabilities: Capabilities<RunStorageCapability>): number {
    return workersNeeded(this.dues(capabilities), this.workers);
  }

  /** The name of the file of the sound of chapter `index` of a prebuilt voice, when the build does not have it, else
   * null. */
  unread(index: number): string | null | undefined {
    const name = this.times?.[index]?.sound;
    return name == null || this.sounds.has(name) ? null : name;
  }

  /** True when chapter `index` plays: it is drawn with the voice of the build, and each of its
   * cues has its speech, or it has its file. True when the video has no chapter `index`. */
  playable(index: number): boolean {
    if (index >= this.script.length) return true;
    const drawing = this.drawings[index];
    return (
      drawing != null && !drawing.stale && drawing.chapter.cues.every((cue) => cue.spoken) && this.unread(index) == null
    );
  }

  /** The next thing to make. With a prebuilt voice, first the read of the nearest file of the window, under the limit: the
   * drawing of a chapter does not wait for its file, and the file comes while the chapter is drawn. Then the drawing of a chapter of the kept part whose cues all have their
   * speech, then, under the limit of the phase (`limit`), the speech of the nearest sentence with none;
   * null when no step can start now. */
  next(capabilities: Capabilities<RunStorageCapability>): Step | null | undefined {
    const window = this.window(capabilities);
    const kept = this.keptPart(capabilities);
    const free = this.speaking.size < this.limit(capabilities);
    if (free && this.times != null) {
      const { chapters } = this.played(capabilities);
      for (const chapter of window) {
        const name = this.unread(chapter);
        const span = chapters[chapter];
        if (name != null && span != null && !this.speaking.has(name))
          return { kind: "read", name, seconds: span.end.seconds - span.start.seconds };
      }
    }
    // A chapter of the window, or a chapter of the kept part that has a drawing from an earlier
    // pass (a new setting draws it again).
    const drawable = [...window, ...[...kept].filter((index) => !window.includes(index) && this.drawings[index])];
    for (const chapter of drawable) {
      if (!this.drawn[chapter] && this.clocked(chapter)) return { kind: "draw", chapter };
    }
    if (!free || this.times != null) return null;
    for (const [chapter, index] of this.work(capabilities)) {
      const one = this.said[chapter]?.[index]?.sentences.find(
        ({ name }) => !this.kept.has(name) && !this.speaking.has(name),
      );
      if (one) return { kind: "speak", ...one };
    }
    return null;
  }

  /** What the events of the loop know of this build. */
  facts(capabilities: Capabilities<RunStorageCapability>): Facts {
    return { step: this.next(capabilities) != null, speaking: this.speaking.size > 0 };
  }

  /** The speech of each cue of chapter `index`, from the kept speech of its sentences. */
  speeches(capabilities: Capabilities<RunStorageCapability>, index: number): Speech[] {
    const { tts } = getEngine(capabilities);
    return (this.said[index] ?? []).map(({ sentences, pause }) =>
      tts.joinSpeech(
        sentences.map(({ name }) => this.kept.get(name) ?? fault(`no speech ${name}`, "report it")),
        pause,
      ),
    );
  }

  /** The narration of chapter `index` for its drawing, and what makes its mixer: from the speech of its cues, or, with a
   * prebuilt voice, from the times and the file of the chapter. */
  heard(
    capabilities: Capabilities<RunStorageCapability>,
    index: number,
  ): { narration: Narration; mix: (timeline: DrawnTimeline) => Drawing["mix"] } {
    const cues = this.script[index] ?? [];
    const times = this.times?.[index];
    if (times != null) {
      const mix = (rate: number): SoundSteps | null | undefined => {
        const file = this.sounds.get(times.sound);
        return file == null ? null : savedSound(capabilities, file, rate);
      };
      return { narration: this.estimates[index] ?? fault("no clocks of the chapter", "report it"), mix: () => mix };
    }
    const speeches = this.speeches(capabilities, index);
    const clocks = speeches.map(({ samples, ...clock }) => ({ ...clock, samples: samples.length }));
    const samples = speeches.map((speech) => speech.samples);
    const count = this.script.length;
    return {
      narration: timeChapter(capabilities, cues, clocks),
      mix: (timeline) => (rate) => {
        const state = this.musicBed();
        if (state._tag === "loading") return null;
        const bed = state._tag === "ready" ? state.bed : null;
        const mixer = chapterMixer(capabilities, bed, timeline, samples, index, count, rate);
        return {
          start: (speed) => {
            mixer.start(samples, speed);
          },
          step: (seconds) => mixer.step(seconds),
          finish: () => mixer.finish(),
          [Symbol.dispose]: () => {
            mixer[Symbol.dispose]();
          },
        };
      },
    };
  }

  /** Draws chapter `index` of `project` on its narration (`heard`), and publishes the drawing when
   * it differs from the published one. A Left has the diagnostics of the drawing. */
  draw(
    capabilities: Capabilities<RunStorageCapability>,
    project: LocalVideo,
    index: number,
  ): Either<Diagnostic[], void> {
    const names = (this.said[index] ?? []).map(({ sentences }) => sentences.map(({ name }) => name));
    const { narration, mix } = this.heard(capabilities, index);
    const drawn = project.render(index, narration, this.voice);
    if (drawn._tag === "Left") return drawn;
    const { scene, timeline, background, warnings } = drawn.right;
    this.drawn[index] = true;
    this.warnings[index] = warnings;
    // The picture frames and the moves change the picture alone, not the audio.
    const { frames: _frames, moves: _moves, ...audible } = timeline;
    const heardOf = JSON.stringify(audible);
    // A prebuilt voice has the timeline of its file.
    if (this.times == null && JSON.stringify(this.timelines[index]) !== JSON.stringify(timeline)) {
      this.timelines[index] = timeline;
      this.timed = null;
    }
    const made = hashParts([JSON.stringify([names, timeline, background, this.music()]), scene.bytes]);
    const published = this.drawings[index];
    if (published?.made === made && !published.stale) return { _tag: "Right", right: undefined };
    const chapter: BuiltChapter = {
      scene,
      width: timeline.width,
      height: timeline.height,
      soundRate: this.soundRate ?? 0,
      cues: names.map((cue) => ({ spoken: true, sentences: cue.length })),
      sound: undefined,
      background,
      stale: false,
    };
    const count = this.script.length;
    const heard = JSON.stringify([names, heardOf, this.music(), index, count]);
    const old = this.drawings[index];
    const drawing: Drawing = {
      made,
      heard,
      chapter,
      mix: mix(timeline),
      stale: false,
    };
    if (old?.heard === heard && old.mixer) {
      drawing.mixer = old.mixer;
      drawing.chapter = { ...chapter, sound: old.chapter.sound };
    } else {
      this.drop(index);
    }
    this.drawings[index] = drawing;
    this.changed(capabilities);
    // A new drawing gets its mixer and its first mix in steps (`scored`), and a drawing that kept a
    // mixer with no sound (a change of the speed) its mix at the speed.
    if (this.unmixed(capabilities) != null && this.musicBed()._tag !== "loading" && this.soundRate != null)
      void this.scored(capabilities);
    return { _tag: "Right", right: undefined };
  }

  /** Gives each drawing with no sound its audio at the speed: a new drawing gets its mixer, with
   * the music of the loaded bed, and a drawing after a change of the speed keeps its mixer (the
   * mixer keeps its last resample, so it only stretches the chapter again). The chapter at the
   * position is first, then the other chapters of the window, then the rest; the watcher gets each
   * new audio at once. A first mix resamples and stretches the whole chapter, so it goes in steps.
   * After each `MIX_STEP` seconds of the audio of a chapter, but not after its last step, the
   * worker waits for a timer and takes its messages: a click on another video stops this build
   * there (`left`). One call mixes at a time; it mixes the drawings that come while it runs. */
  scored(capabilities: Capabilities<RunStorageCapability>): Promise<void> {
    if (!this.mixing) this.scoring = this.mixes(capabilities);
    return this.scoring;
  }

  /** The mixes of `scored`. */
  async mixes(capabilities: Capabilities<RunStorageCapability>): Promise<void> {
    const bed = this.musicBed();
    if (bed._tag === "loading") return;
    const rate = this.soundRate;
    // No sound before the player gives its rate: the state says that the stems are loaded.
    if (rate == null) {
      this.changed(capabilities);
      return;
    }
    this.mixing = true;
    try {
      chapters: for (
        let index = this.unmixed(capabilities);
        index != null && !this.left;
        index = this.unmixed(capabilities)
      ) {
        const drawing = this.drawings[index];
        if (!drawing) break;
        // The mixer of the drawing (after a change of the speed) is the drawing's: a drop or a hold of
        // the drawing frees it.
        const kept = drawing.mixer;
        const mixer = kept ?? drawing.mix(rate);
        if (mixer == null) break;
        const speed = this.speed;
        mixer.start(speed);
        while (!mixer.step(MIX_STEP)) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (this.left) {
            if (!kept) mixer[Symbol.dispose]();
            return;
          }
          // The drawing went (a drop, a hold) and freed its mixer: the next one mixes.
          if (kept && this.drawings[index]?.mixer !== kept) continue chapters;
        }
        const sound = mixer.finish();
        const now = this.drawings[index];
        // A new drawing of the chapter, or a new speed, while it mixed: it mixes that one.
        if (
          !now ||
          now.heard !== drawing.heard ||
          now.mixer !== kept ||
          now.chapter.sound ||
          now.stale ||
          !sameBed(this.musicBed(), bed) ||
          this.speed !== speed
        ) {
          if (!kept) mixer[Symbol.dispose]();
          continue;
        }
        this.drawings[index] = { ...now, mixer, chapter: { ...now.chapter, sound, soundRate: rate } };
        this.changed(capabilities);
      }
    } finally {
      this.mixing = false;
    }
    // Also with no drawing: the state says that the stems are loaded, and the mixes are done.
    this.changed(capabilities);
  }

  /** The first drawing with no sound to mix (no mixer, or a mixer with no sound after a change of
   * the speed) whose file is there with a prebuilt voice: the window first, then the rest. */
  unmixed(capabilities: Capabilities<RunStorageCapability>): number | undefined | null {
    const window = this.window(capabilities);
    const rest = [...this.drawings.keys()].filter((index) => !window.includes(index));
    return [...window, ...rest].find((index) => {
      const drawing = this.drawings[index];
      return (
        drawing != null && (!drawing.mixer || !drawing.chapter.sound) && !drawing.stale && this.unread(index) == null
      );
    });
  }

  /** Drops the speech and the files that the script and the voice no longer have. */
  forget(): void {
    const live = new Set(this.said.flat().flatMap(({ sentences }) => sentences.map(({ name }) => name)));
    for (const name of this.kept.keys()) if (!live.has(name)) this.kept.delete(name);
    const files = new Set(this.times?.map(({ sound }) => sound));
    for (const name of this.sounds.keys()) if (!files.has(name)) this.sounds.delete(name);
  }

  state(capabilities: Capabilities<RunStorageCapability>): BuildState {
    const video = this.played(capabilities);
    const { soundRate, speed } = this;
    return {
      building: building(this.loop) || this.mixing,
      place: { ...this.place },
      video,
      timeline: video.chapters.map(({ start }, i) => ({ title: this.titles[i] ?? "", start: start.seconds })),
      duration: video.end.seconds,
      soundStarts: video.chapters.map(({ start }) =>
        soundRate == null
          ? 0
          : getEngine(capabilities).engine.soundStart(start.sample, video.sampleRate, soundRate, speed),
      ),
      errors: this.musicError ? [...errorsOf(this.loop), this.musicError] : errorsOf(this.loop),
      stems: this.musicBed()._tag === "loading" ? { ...this.stems } : null,
      voice: this.voice,
      speed: this.speed,
      theme: this.theme,
      warnings: this.warnings.flat(),
      paragraphs: this.paragraphs,
      markdown: this.markdown,
      chapters: this.drawings.map((drawing) => drawing?.chapter),
      speeches: this.said.map((cues, index) => {
        const drawing = this.drawings[index];
        if ((drawing && !drawing.stale) || this.times != null) return null;
        const sentences = cues.flatMap((cue) => cue.sentences);
        return { done: sentences.filter(({ name }) => this.kept.has(name)).length, total: sentences.length };
      }),
    };
  }
}

/** The stems of a bed from aula's hosted files (`assets.hosted`), each read and checked one time
 * for the run, all at the same time: the wait is the slowest stem. A stem that fails is kept too:
 * there is no retry. */
async function hostedStems(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  files: readonly StemFile[],
  loaded: (done: number) => void,
): Promise<Either<string, Int16Array[]>> {
  let done = 0;
  const got = await Promise.all(
    files.map(async (file) => {
      const one = await once(capabilities, `music-stem:${file.sha256}/${file.name}`, async () => {
        const read = await capabilities.assets.hosted(file);
        if (read._tag === "Left") return { _tag: "Left" as const, left: read.left };
        return {
          _tag: "Right" as const,
          right: stemSamples(capabilities, read.right, file.name),
        };
      });
      if (one._tag === "Right") loaded(++done);
      return one;
    }),
  );
  const stems: Int16Array[] = [];
  for (const one of got) {
    if (one._tag === "Left") return one;
    stems.push(one.right);
  }
  return { _tag: "Right", right: stems };
}

/** The build over the listed projects of the page's files (`listedRepository`), with the player's
 * setting of the voice `voices` at the start, and the stems of the music from aula's hosted
 * files. A new load makes new lazies, then closes the ones of the load before (ADR 17). */
export function localVideos(
  capabilities: Capabilities<
    | AssetsCapability
    | ClockCapability
    | ModulesCapability
    | RunStorageCapability
    | StageCapability
    | TexCapability
    | VoiceCapability
    | RepositoryCapability
  >,
  voices: VoiceChoice,
): ReturnType<typeof videoBuild> {
  let scope: ReturnType<typeof Lazy.scope> | null | undefined = null;
  return videoBuild(
    capabilities,
    voices,
    async () => {
      const lazies = Lazy.scope();
      const before = scope;
      scope = lazies;
      await before?.[Symbol.asyncDispose]();
      return listedRepository(capabilities, lazies);
    },
    (files, loaded) => hostedStems(capabilities, files, loaded),
  );
}

/** The narration of the chapter `cues` on the clocks of its speech by a prebuilt voice (`times`), for its drawing. */
function prebuiltNarration(
  capabilities: Capabilities<RunStorageCapability>,
  cues: readonly ScriptCue[],
  times: readonly SentenceTimes[],
): Narration {
  const { tts } = getEngine(capabilities);
  const sentences = times.values();
  const clocks = cues.map((cue) =>
    tts.joinClocks(
      [...cue.sentences].map(() => {
        const { samples, words } = sentences.next().value ?? fault(TIMES_OF_ANOTHER, "build the site again");
        return { samples, words: new Uint32Array(words) };
      }),
      cue.sentencePause,
    ),
  );
  if (sentences.next().done === false) fault(TIMES_OF_ANOTHER, "build the site again");
  return timeChapter(capabilities, cues, clocks);
}

/** The timeline of a chapter by a prebuilt voice (`times`), as the video timeline takes it. It has nothing of the
 * picture, and no pieces of the speech. */
const savedTimeline = ({ timeline }: ChapterTimes, sampleRate: number): DrawnTimeline => ({
  sampleRate,
  samples: timeline.samples,
  frames: timeline.frames,
  width: 0,
  height: 0,
  narration: {
    sampleRate,
    endFrame: timeline.narration.endFrame,
    cues: timeline.narration.cues.map((cue) => ({
      ...cue,
      words: [...cue.words],
      sentences: [...cue.sentences],
    })),
  },
  cues: timeline.cues.map((cue) => ({ ...cue, pieces: [] })),
  clips: [...timeline.clips],
  moves: new Uint32Array(),
  cardFrame: 0,
  stills: [],
  paragraphs: [],
});

/** The error of the times of a prebuilt voice that do not have the sentences of the script. */
const TIMES_OF_ANOTHER = "the times of the voice are not those of the script of the video";

/** The build over the projects that `loadProjects` loads, with the player's setting of the voice
 * `voices` at the start, and the stems of the music that `loadStems` loads. It mixes the sound of
 * each chapter at the rate of the player's sound (`rate`): the chapters have no sound before it. */
export function videoBuild(
  capabilities: BuildCapabilities,
  voices: VoiceChoice,
  loadProjects: LoadProjects,
  loadStems: LoadStems,
): {
  build: BuildLike;
  /** The projects: the stills and the slides read them. */
  projects(): Promise<ListedRepository>;
  /** The player's setting of the voice is now `value`, with the player at `place` of its
   * timeline: the build speaks and draws the chapters with the voice that it chooses for the
   * project, without resolving the entry again. */
  voices(value: VoiceChoice, place: Place): void;
  /** The rate of the player's sound, in samples per second: the player gives it at its first play,
   * when it makes its audio context. A page makes no audio context before a click: the build
   * mixes no sound before. Another rate after it is an error. */
  rate(value: number): void;
  /** The speed of the player (#1151), 1 at the start: the build mixes the sound of each chapter
   * at it (`BuildState.speed`). A new speed mixes each kept chapter again. */
  speed(value: number): void;
  /** The player's pauses and mix (#1115), with the player at `place` of its timeline: aula's mix
   * and the pauses of the video at the start. A new tuning makes the video again from that place,
   * as a new voice does: the sound stops at once, the script gets the new pauses, and the music the
   * new mix. */
  tune(value: Tuning, place: Place): void;
  /** Stops the build after its request in progress, for good: an error stopped the app. */
  stop(): void;
  /** The loop in progress, then the mixes of its drawings (resolved when none runs). It rejects
   * with an error that stopped the loop: the app's listener gets that error as a rejection that no
   * code handles. */
  idle(): Promise<void>;
} {
  /** The build of the chosen video. */
  let current: Build | null | undefined = null;
  /** The rate of the player's sound: null until the player gives it. */
  let soundRate: number | null | undefined = null;
  /** The speed of the player. */
  let speed = 1;
  /** The player's pauses and mix: null before the player gives them, then the catalog's mix. */
  let tuning: { pauses: Tuning["pauses"]; mix: MusicMix | null | undefined } = { pauses: null, mix: null };
  /** True while the player plays. */
  let playing = false;
  /** True after `stop`: no build runs again. */
  let stopped = false;
  /** The player's setting of the voice now. */
  let choice = voices;
  /** The projects, loaded one time. */
  let loaded: Promise<ListedRepository> | null | undefined = null;
  const getProjects = (): Promise<ListedRepository> => (loaded ??= loadProjects());

  /** Gives `event` to the loop of `build`, and runs the effects of the change: the loop starts
   * when the build starts building, the build drops the speech that the script no longer has at the
   * end of a pass, and the watcher gets the new state. */
  const send = (build: Build, event: LoopEvent): void => {
    const before = build.loop;
    const after = next(before, event);
    build.loop = after;
    if (after.kind === "idle" && before.kind !== "idle") build.forget();
    if (building(before) !== building(after) || errorsOf(before) !== errorsOf(after)) build.changed(capabilities);
    if (building(after) && !building(before)) build.done = drive(build);
  };

  /** The loop of `build`: it runs the effect of each state while the build is building, and sends
   * its end. Only this loop leaves these states for `idle` or `failed`, so one loop runs at most.
   * An error that stops it goes up: the app's listener gets it as a rejection that no code
   * handles. */
  const drive = async (build: Build): Promise<void> => {
    try {
      for (let loop = build.loop; building(loop); loop = build.loop) {
        if (loop.kind === "loading") await load(build);
        else if (loop.kind === "working") await step(build);
        else await wait(build);
      }
    } finally {
      // The loop stopped while the build was building: an error stopped it.
      if (building(build.loop)) send(build, { type: "crashed" });
    }
  };

  /** The effect of `settling`: waits for a speech, or a seek. */
  const wait = async (build: Build): Promise<void> => {
    // The speeches may have ended since the event that started the wait.
    if (build.speaking.size > 0) await Promise.race([...build.speaking.values(), build.seeked.promise]);
    send(build, { type: "spoken", facts: build.facts(capabilities) });
  };

  /** The project and the script of `build`. A Left has the diagnostics of the repository's code: the
   * player shows them. Null when a new setting or a halt came during the load. */
  const read = async (build: Build): Promise<Either<Diagnostic[], [LocalVideo, ScriptCue[][]]> | null | undefined> => {
    const fresh = (): boolean => build.loop.kind === "loading" && !build.loop.stale;
    const projects = await getProjects();
    if (!fresh()) return null;
    const loading = projects.project(build.name);
    // A bad route alone must not crash the app: a rename, a removal, or an
    // empty list. The player shows the diagnostic and keeps running.
    if (loading == null) {
      return {
        _tag: "Left",
        left: [
          error(notListedMessage(build.name), {
            code: NOT_LISTED_CODE,
            hint: projects.ids.length === 0 ? "The list has no video." : "Choose a video in the list.",
          }),
        ],
      };
    }
    const loadedProject = await loading;
    if (!fresh()) return null;
    if (loadedProject._tag === "Left") return loadedProject;
    const project = loadedProject.right;
    const pauses = tuning.pauses;
    const script = project.script(pauses);
    if (script._tag === "Left") return script;
    return { _tag: "Right", right: [project, script.right.script] };
  };

  /** The effect of `loading`: loads the project and the script, and keeps them. */
  const load = async (build: Build): Promise<void> => {
    const result = await read(build);
    if (result == null) {
      // The load is dropped: the loop loads again after a new setting, and stops after a halt.
      send(build, { type: "loaded" });
      return;
    }
    if (result._tag === "Left") {
      send(build, { type: "failed", errors: result.left });
      return;
    }
    const [project, script] = result.right;
    build.project = project;
    const voice = effectiveVoice(project.narrator, choice);
    const engine = await getEngineMemoized(capabilities);
    build.theme = {
      ...playerTheme(project),
      notice: engine.site.runNotice(voice, project.notice),
    };
    const catalog = engine.catalog;
    const mix = tuning.mix ?? catalog.mix;
    const tuned = JSON.stringify({ pauses: tuning.pauses, mix });
    // Another voice, or other pauses or another mix: the old sound stops at once, and the player
    // waits for the new one. The old drawings keep their picture until the chapters are drawn
    // again.
    if (voice !== build.voice || tuned !== build.tuned) build.hold(build.drawings.map((_, index) => index));
    if (voice !== build.voice) build.totals = { spent: 0, spoken: 0 };
    build.voice = voice;
    // The page choice names the prebuilt voices.
    const prebuilt = choice.prebuiltVoices?.includes(voice) === true;
    if (!prebuilt && voices.liveVoices != null && !voices.liveVoices.includes(voice)) {
      send(build, {
        type: "failed",
        errors: [error(`This player does not offer ${voice}. Choose another narrator.`, { code: "voice-unavailable" })],
      });
      return;
    }
    const times = prebuilt ? await capabilities.voice.times(build.name, voice) : null;
    // A new setting or a halt during the read: the load is dropped.
    if (build.loop.kind !== "loading" || build.loop.stale || (prebuilt && times == null)) {
      send(build, { type: "loaded" });
      return;
    }
    build.times = times?.chapters;
    build.speechRate = catalog.sampleRate;
    build.tuned = tuned;
    build.mix = mix;
    build.workers = prebuilt ? READS : Math.max(1, capabilities.voice.workers(catalogVoice(catalog, voice).family));
    build.titles = project.titles;
    build.script = script;
    build.said = script.map((cues) =>
      cues.map((cue) => ({
        sentences: cueSentences(capabilities, cue).map((sentence) => ({
          name: engine.tts.speechHash(voice, project.language, sentence),
          sentence,
        })),
        pause: cue.sentencePause,
      })),
    );
    // The clocks of a prebuilt voice, or the estimate from the text for a voice that speaks in the browser.
    if (times != null && times.chapters.length !== script.length) fault(TIMES_OF_ANOTHER, "build the site again");
    build.estimates = script.map((cues, index) => {
      const chapter = times?.chapters[index];
      return chapter == null
        ? estimateNarration(capabilities, cues, project.language)
        : prebuiltNarration(capabilities, cues, chapter.sentences);
    });
    build.timed = null;
    // The paragraphs of the article (#1283) and its Markdown, from the script.
    build.paragraphs = paragraphsOf(script);
    build.markdown = videoMarkdown(
      capabilities,
      project.title,
      project.titles.map((title, index): [string, string[]] => [title, build.paragraphs[index] ?? []]).slice(1),
      project.notice,
    );
    if (build.drawings.length !== script.length) {
      build.free();
      build.drawings = Array.from({ length: script.length }, () => undefined);
      build.timelines = Array.from({ length: script.length }, () => undefined);
    }
    // A kept timeline whose chapter has other cues now: the chapter has its estimate until it is
    // drawn again.
    build.timelines = build.timelines.map((timeline, index) =>
      timeline?.cues.length === script[index]?.length ? timeline : undefined,
    );
    if (times != null) build.timelines = times.chapters.map((chapter) => savedTimeline(chapter, catalog.sampleRate));
    build.warnings = Array.from({ length: script.length }, () => []);
    build.drawn = Array.from({ length: script.length }, () => false);
    build.prune(capabilities);
    // A drawing whose sentences changed: it plays its old speech, so it is not ready. In the window, it
    // keeps its picture until the chapter is drawn again; outside, it goes, and the chapter is made
    // again when the window gets to it.
    const window = build.window(capabilities);
    const changed = build.script
      .map((_, index) => index)
      .filter((index) => build.drawings[index] && !build.clocked(index));
    build.hold(changed.filter((index) => window.includes(index)));
    for (const chapter of changed.filter((index) => !window.includes(index))) build.drop(chapter);
    // The stems of the music load with the project, in the effect of `loading`, and the loop goes
    // on while they load: the drawings and the speeches do not need them. Until they are loaded,
    // the state says how many are (`stems`), and the player holds playback in its own `loading`
    // state.
    if (project.music !== false && times == null) score(build, project.music.track, project.music.seed);
    send(build, { type: "loaded" });
    build.changed(capabilities);
  };

  /** The effect of `working`: makes the next step of the loop (the drawing of a chapter, or the
   * start of a speech), or tells the loop that no step can start now. */
  const step = async (build: Build): Promise<void> => {
    const project = build.project;
    const made = build.next(capabilities);
    if (!project || !made) {
      send(build, { type: "stepped", facts: build.facts(capabilities) });
      return;
    }
    if (made.kind === "draw") {
      await project.readChapter?.(made.chapter);
      // A new setting or a halt during the read: the drawing is not made.
      if (build.loop.kind === "working") {
        const drawn = build.draw(capabilities, project, made.chapter);
        if (drawn._tag === "Left") {
          send(build, { type: "failed", errors: drawn.left });
          return;
        }
      }
      send(build, { type: "stepped", facts: build.facts(capabilities) });
      return;
    }
    const { voice } = build;
    const { name } = made;
    /** Keeps the speech of the voice, or the file of the host, and gives its seconds. Null when the viewer chose another
     * voice. */
    const get = async (): Promise<number | null | undefined> => {
      if (made.kind === "read") {
        const bytes = await capabilities.voice.read(name, voice);
        if (bytes == null) return null;
        build.sounds.set(name, bytes);
        return made.seconds;
      }
      const said = await capabilities.voice.speak(made.sentence, build.language(), voice);
      if (said == null) return null;
      build.kept.set(name, said);
      return said.samples.length / build.speechRate;
    };
    // The build keeps the speech until the video or the voice changes, also when the sentence is no
    // longer in the kept part: a seek back needs it (#1106).
    const asked = capabilities.clock.now();
    const speaking = get()
      .then((seconds) => {
        if (seconds == null) return;
        // The work for one second of speech of this voice (`Build.dues`).
        if (voice === build.voice) {
          build.totals.spent += (capabilities.clock.now() - asked) / 1000;
          build.totals.spoken += seconds;
        }
        // The drawing of the file is there already, or it comes: each one mixes when it has both.
        if (made.kind === "read") void build.scored(capabilities);
        // The player counts the sentences of the chapter that have their speech (`speeches`).
        if (current === build) build.changed(capabilities);
      })
      .finally(() => {
        build.speaking.delete(name);
      });
    // The loop goes on at once: it starts the next request while the limit allows it, and else it
    // waits for a speech or a seek. A seek does not stop a speech: it is kept when it comes.
    build.speaking.set(name, speaking);
    send(build, { type: "stepped", facts: build.facts(capabilities) });
  };

  /** Loads all the stems of the bed of `seed` in `track` for `build`, one time, while the narration runs:
   * the music is one download at the start. The player does not start before they are loaded
   * (`stems`). When they are loaded, each drawing gets its mixer with the music. */
  const score = (build: Build, track: Track, seed: string): void => {
    const { bed } = build;
    const key = bedKey(track, seed);
    const mix = build.mix ?? getEngine(capabilities).catalog.mix;
    if (bed?.key === key) {
      // Another mix: the same stems make the bed again.
      if (JSON.stringify(bed.mix) !== JSON.stringify(mix)) {
        build.bed = {
          key,
          stems: bed.stems,
          mix,
          bed: loadMusicBed(capabilities, track, bed.stems, mix),
        };
        void build.scored(capabilities);
      }
      return;
    }
    if (build.loading === key || build.musicError) return;
    build.loading = key;
    const files = pickBed(capabilities, track, seed).files;
    build.stems = { done: 0, total: files.length };
    void loadStems(files, (done) => {
      build.stems = { done, total: files.length };
      if (build.loading === key) build.changed(capabilities);
    }).then(async (stems) => {
      if (build.loading !== key) return;
      build.loading = null;
      if (stems._tag === "Left") {
        build.musicError = error(`The music could not load: ${stems.left}`, { code: "music-load" });
        build.changed(capabilities);
        return;
      }
      build.bed = {
        key,
        stems: stems.right,
        mix,
        bed: loadMusicBed(capabilities, track, stems.right, mix),
      };
      // The build of a video that the page left (a click on another video) mixes nothing more:
      // its drawings go, and its mixes would delay the build of the new video.
      await build.scored(capabilities);
    });
  };

  return {
    projects: getProjects,
    voices: (value, place) => {
      choice = value;
      const build = current;
      if (stopped || !build) return;
      build.place = place;
      // The same loaded project and script: only the voice and the notice change.
      send(build, { type: "refresh" });
    },
    stop: () => {
      stopped = true;
      if (!current) return;
      current.watcher = null;
      current.left = true;
      send(current, { type: "halt" });
    },
    idle: async () => {
      const build = current;
      if (!build) return;
      await build.done;
      await build.scoring;
    },
    rate: (value) => {
      if (soundRate != null) {
        if (soundRate !== value) {
          throw new Error(
            `The sound of the player went from ${String(soundRate)} to ${String(value)} samples a second.`,
          );
        }
        return;
      }
      soundRate = value;
      const build = current;
      if (!build) return;
      build.soundRate = value;
      void build.scored(capabilities);
    },
    speed: (value) => {
      speed = value;
      current?.respeed(capabilities, value);
    },
    tune: (value, place) => {
      tuning = { pauses: value.pauses, mix: value.mix };
      const build = current;
      if (stopped || !build) return;
      build.place = place;
      send(build, { type: "refresh" });
    },
    build: {
      watch: (name, watcher) => {
        if (stopped) return;
        if (current?.name !== name) {
          // Another video: the build of the old one stops after its request in progress, and its
          // drawings and sounds go.
          if (current) {
            current.watcher = null;
            current.left = true;
            send(current, { type: "halt" });
          }
          current = new Build(name, soundRate, speed);
          current.playing = playing;
          send(current, { type: "refresh" });
        }
        current.watcher = watcher;
        current.changed(capabilities);
      },
      seek: (name, place) => {
        if (current?.name !== name) return;
        current.place = place;
        current.seeked.resolve();
        current.seeked = Promise.withResolvers();
        const pruned = current.prune(capabilities);
        // The loop starts first: a state with the new place says that the build works on it. A
        // stopped state at a place that is not ready is an error of the player (#1091).
        send(current, { type: "seek", facts: current.facts(capabilities) });
        if (pruned) current.changed(capabilities);
      },
      playing: (value) => {
        playing = value;
        if (!current || current.playing === value) return;
        current.playing = value;
        // A new limit: the loop stops its wait for a speech, and starts the requests that it allows.
        current.seeked.resolve();
        current.seeked = Promise.withResolvers();
        send(current, { type: "seek", facts: current.facts(capabilities) });
      },
    },
  };
}
