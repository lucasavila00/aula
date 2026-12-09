// The video build of the web app: one object over the workspace's projects and the narrator. The
// build keeps one video, the chosen one, and the player watches the state of its build.
//
// The build loads the workspace's projects (the project modules, bundled from the files) one time
// for each change of the files, and keeps them: `list` loads them, and an edit (`refresh`) drops
// them. A pass uses the kept projects, and loads them only when there are none. So the page lists
// the videos each time the set of files changes, and a click builds with no new load.
//
// The clock of a cue is the clock of its speech: for the same words, the narrator's
// `time` and `speak` give the same number of samples and the same start for each word
// (packages/dev-scripts/clock-is-speech.test.ts). So the build makes two things for each chapter:
//
// 1. The drawing. It gets the clock of each cue of the chapter (`time`), makes the narration of
//    the chapter from the clocks (`timeChapter`), and draws the chapter on it. The drawing gives
//    the scene, the waits (a move that is longer than its `say`) and the warnings, and the place
//    of each cue sound in the chapter (`placeCues`). No audio is necessary.
// 2. The sound of each cue. It speaks one cue (`speak`), compares the speech with the clock of the
//    cue, and keeps its samples with the waits inside it (`cueSamples`). A speech that is not on
//    its clock is an error that stops the app.
//
// The audio of a chapter is one buffer, mixed by the engine (`chapterMixer` of
// @beff/aula-narration, the mixer of `aula export` too): the music of the chapter and the sound
// of each spoken cue at its place. The build makes the mixer of a chapter when it draws it: the
// mixer keeps the music, which needs only the timeline. Each time a cue of the chapter is spoken,
// the build mixes the chapter again and publishes the new audio. The samples before the new cue
// are the same bits, so the player changes the old audio for the new one with a short
// cross-fade at the position and no click. A cue that is not spoken yet is silence in the audio,
// and the player does not play past its start.
//
// A project with music needs the stems of its bed. The build loads them when it loads the
// project, before the first play: the state says how many are loaded (`stems`) until all are, and
// the player waits for them (it shows "Loading music…" with that count). The chapters have no audio before. The bed
// of the last seed stays loaded, so the next video with the same seed does not load it again.
//
// The build keeps only the current chapter and the next chapter drawn (`[c, c + 1]`). When the
// player moves to another chapter or seeks, drawings outside that window are dropped so the page
// does not hold every chapter's scene in memory; seeking back to a dropped chapter draws it again
// on its kept narration clocks and sounds.
//
// The state of the loop is one value (`Build.loop`), and `next` of build-loop.ts is the only
// function that changes it: each seek, edit, halt, and the end of each load, step and speech is an
// event. The loop runs while the build is building (`loading`, `working`, `settling`), and starts
// when the state comes into one of them. A seek while the loop waits for its speeches gives it new
// steps (#805).
//
// The build has one loop over the active window `[c, c + 1]`: from the cue at the position to the
// end of `c`, then all cues of `c + 1`, then the earlier cues of `c`. For each cue, it draws its
// chapter if this pass did not draw it, then speaks the cue if it has no sound. The loop looks at
// the position again before each request to the narrator, so a seek updates the position and drops
// chapters outside the new window: the request in progress ends, its result is kept, and the loop
// continues in the new window (or starts again when idle).
//
// The timeline has the real length of every chapter, not only of the window. After the cue at the
// position, the loop measures each chapter outside the window that this pass did not measure: it
// gets the clock of each of its cues (`time`: the duration predictor alone, no audio) and runs
// the engine's pass with no frames (`measure`, the pass of `aula check`) for the waits of its moves.
// It keeps only the length of the chapter (`lengths`) and the clocks of its cues (`kept`, which its
// drawing uses later). It draws no picture and makes no audio for it. A drawn chapter keeps its
// exact length too, even after its drawing is dropped outside the active window. The build adds
// the lengths of the chapters as whole samples, and divides by the rate one time for each start.
//
// The engine's estimate from the text (`estimateNarration`) is the length of a chapter only until
// it is measured or drawn: before the narrator loads, the page has no clock. A chapter whose
// measure fails keeps the estimate; its drawing shows the error.
//
// A seek does not wait for a speech in progress that it made useless: the loop goes on at once
// (the drawing of the new chapter runs while the narrator ends that speech), and the build keeps
// the speech when it comes (#764).
//
// The build keeps the clock and the speech of each cue of the chosen video by the key of the cue:
// the key of the voice that speaks the video (`VoiceLike.effective`) and its words (with the
// readings of `pronounce` and of the lexicons). After an edit
// (`refresh`), it loads the workspace again and runs the loop again from the player's position.
// It draws the active chapters again, and the narrator gets a request only for a cue with a new
// key. A drawing whose hash matches the published one is not published again. After a pass, the
// build drops the keys that the script no longer has.

import type { Capabilities, Capability } from "@beff/diy";
import type { Either } from "@beff/aula-core/errors";
import { FPS } from "@beff/aula-core/run";
import { DEFAULT_VOICE, type Music, type Voice } from "@beff/aula-core";
import { type Diagnostic, estimateNarration, type Narration, type ScriptCue } from "@beff/aula-core/text";
import {
  type ChapterTimeline,
  type CuePlace,
  type ChapterMixer,
  chapterMixer,
  chapterTimeline,
  cueSamples,
  delayNarration,
  loadMusicBed,
  type LoadedBed,
  pickBed,
  placeCues,
  type Speech,
  subtitlesOf,
  timeChapter,
  type Timing,
  voiceKey,
  VOICES,
} from "@beff/aula-narration";

import { building, errorsOf, type Facts, IDLE, type Loop, type LoopEvent, next } from "./build-loop.ts";
import { error } from "./diagnostics.ts";
import { attempt } from "./pool.ts";
import type {
  BuildLike,
  BuildState,
  BuildWatcher,
  BuiltChapter,
  MusicCapability,
  Place,
  VoiceCapability,
} from "./video-types.ts";
import type { LocalProject } from "./workspace.ts";

/** The build error when the chosen name is not in the list (a draft that was skipped, a
 * rename, a removal, or an empty list). The player shows it and keeps the app running. */
export const NOT_LISTED_CODE = "not-listed";

/** The message of {@link NOT_LISTED_CODE}. */
export const notListedMessage = (name: string): string => `This video is not in the list (${name}).`;

/** The workspace's projects, loaded from the files now on each call; a Left has the diagnostics of
 * the workspace's code. */
interface WorkspaceLike {
  projects(): Promise<Either<Diagnostic[], LocalProject[]>>;
}
export type WorkspaceCapability = Capability<"workspace", WorkspaceLike>;

export type BuildCapabilities = Capabilities<MusicCapability | VoiceCapability | WorkspaceCapability>;

/** The answer of the narrator to a request that the build no longer needs: the voice of the
 * request is not the voice of the build now (the viewer chose another voice). The build drops it. */
export class DroppedCue extends Error {
  constructor(voice: Voice) {
    super(`the cue of the voice ${voice} was dropped`);
    this.name = "DroppedCue";
  }
}

/** `request`, with a dropped cue (`DroppedCue`) as undefined: the build no longer needs it. */
async function unlessDropped<T>(request: Promise<T>): Promise<T | undefined> {
  const result = await attempt(request);
  if (result._tag === "Right") return result.right;
  if (result.left instanceof DroppedCue) return undefined;
  throw result.left;
}

/** True when the clock of a cue of `voice` costs its speech: Phonon gives the length of a sound
 * only when it makes it (ADR 03). The build then keeps the speech of each clock, asks the clocks
 * of a chapter all at once, and measures the other chapters only after the window is spoken. */
const clockIsSpeech = (voice: Voice): boolean => VOICES[voice].family !== "aula-voice";

/** The key of a cue with the voice `voice`: the voice key (its id and its pins, `voiceKey`), the
 * words and the pause between sentences. A change of the voice makes each cue again, and a new pin
 * never uses an old sound. */
const keyOf = (cue: ScriptCue, voice: Voice): string => JSON.stringify([voiceKey(voice), cue.words, cue.sentencePause]);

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

/** What the build keeps of one cue, by its key. */
interface Kept {
  timing: Timing;
  /** Its speech, once it is spoken. */
  speech?: Speech;
  /** Its sound at each place where it was published, by the waits inside it (as JSON): so a new
   * drawing with the same place gives the same samples. */
  sounds: Map<string, Float32Array<ArrayBuffer>>;
}

/** One drawing of a chapter. */
interface Drawing {
  /** Hash of what it was made from: the keys of its cues, the narration, the scene, the waits,
   * the embeds, the background and the music. */
  made: string;
  /** What its audio is made from: the keys of its cues, the narration, the waits, the clips, the
   * music and its place in the video. A new drawing with the same audio (a new picture alone)
   * keeps the mixer and the audio. */
  heard: string;
  chapter: BuiltChapter;
  keys: string[];
  /** The sentences of each cue (at least 1). */
  sentences: number[];
  places: CuePlace[];
  /** What the music of the chapter is made from. */
  timeline: ChapterTimeline;
  /** The mixer of the chapter, in the engine: none while the stems of the music load, and none
   * when it is stale. */
  mixer?: ChapterMixer | undefined;
  /** True for a drawing of a voice that no longer speaks the video (`hold`). */
  stale: boolean;
}

/** The next thing that the loop makes. */
type Step =
  | { kind: "time"; cue: ScriptCue; chapter: number }
  | { kind: "draw"; chapter: number }
  | { kind: "measure"; chapter: number }
  | { kind: "speak"; cue: ScriptCue };

/** Throws when `speech` is not on the clock `timing` of `cue`: another number of samples, or
 * another start of a word. */
function onClock(cue: ScriptCue, speech: Speech, timing: Timing): void {
  const fail = (detail: string): never => {
    throw new Error(`the speech of ${JSON.stringify(cue.text)} is not on its clock: ${detail}`);
  };
  if (speech.sampleRate !== timing.sampleRate || speech.samples.length !== timing.samples) {
    fail(`${String(speech.samples.length)} samples, and the clock has ${String(timing.samples)}`);
  }
  const words = timing.words ?? [];
  if (speech.words.length !== words.length) {
    fail(`${String(speech.words.length)} words, and the clock has ${String(words.length)}`);
  }
  speech.words.forEach((word, i) => {
    const start = words[i]?.start;
    if (word.start !== start)
      fail(`word ${String(i + 1)} starts at ${String(word.start)} s, and at ${String(start)} s on the clock`);
  });
}

/** The build of the chosen video. */
class Build {
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  /** The state of the loop: `send` changes it. */
  loop: Loop = IDLE;
  /** The loaded project of this build: null before the first load. */
  project: LocalProject | null = null;
  /** The voice that speaks the video (`VoiceLike.effective`), set at each load. */
  voice: Voice = DEFAULT_VOICE;
  /** The project's `recommendedNarrator`, set at each load: null before the first load. */
  recommended: Voice | null = null;
  titles: string[] = [];
  script: ScriptCue[][] = [];
  /** The engine's estimate of each chapter, from its text. */
  estimates: Narration[] = [];
  /** Known sample rate and chapter lengths (in samples) kept across drawing drops. */
  knownRate: number | undefined = undefined;
  lengths: (number | undefined)[] = [];
  /** Timing warnings recorded per chapter in the latest project load. */
  warnings: Diagnostic[][] = [];
  /** The published drawing of each chapter (only chapters in the active window are kept). */
  drawings: (Drawing | undefined)[] = [];
  /** The chapters that this pass drew (cleared when a chapter is dropped outside the window). */
  drawn: boolean[] = [];
  /** The chapters that this pass measured or drew: their length is on the narrator's clock. */
  measured: boolean[] = [];
  kept = new Map<string, Kept>();
  /** The position: the place of the last seek, or of the player at the last edit. */
  place: Place = { chapter: 0, seconds: 0 };
  /** The speeches in progress, by the key of their cue. */
  speaking = new Map<string, Promise<void>>();
  /** Resolves at the next seek: the loop stops its wait for a speech in progress. */
  seeked = Promise.withResolvers<void>();
  /** The player that watches this build, if any. */
  watcher: BuildWatcher | null = null;
  /** The last loop: it rejects with an error that stopped it. */
  done: Promise<void> = Promise.resolve();
  /** The music bed of the project's seed, once its stems are loaded. */
  bed: { seed: string; bed: LoadedBed } | null = null;
  /** The seed whose stems are loading. */
  loading: string | null = null;
  /** How many stems of the bed are loaded, while they load. */
  stems = { done: 0, total: 0 };
  /** The stems did not load: an error that each pass keeps, until an edit loads them again. */
  musicError: Diagnostic | null = null;

  /** The music of the loaded project: false before it loads. */
  music(): Music {
    return this.project?.music ?? false;
  }

  /** The bed of the project's music: null with no music; undefined while its stems load. */
  musicBed(): LoadedBed | null | undefined {
    const music = this.music();
    if (music === false) return null;
    const bed = this.bed;
    return bed?.seed === music.seed ? bed.bed : undefined;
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

  /** Keeps each drawing for its picture only (`BuiltChapter.stale`): its mixer goes, and it has no
   * sound and no spoken cue. The next drawing of the chapter takes its place. */
  hold(): void {
    this.drawings.forEach((drawing, index) => {
      if (!drawing) return;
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

  /** Gives the new state to the watcher. */
  changed(): void {
    this.watcher?.changed(this.state());
  }

  /** The active chapter window: the current chapter and, when present, the next chapter. */
  window(): number[] {
    if (this.script.length === 0) return [];
    const current = Math.min(Math.max(this.place.chapter, 0), this.script.length - 1);
    return current + 1 < this.script.length ? [current, current + 1] : [current];
  }

  /** Drops any drawing outside the active window; returns true when at least one drawing was
   * dropped. */
  prune(): boolean {
    const keep = this.window();
    let dropped = false;
    for (let i = 0; i < this.drawings.length; i++) {
      if (keep.includes(i)) continue;
      if (this.drawings[i] !== undefined) {
        this.drop(i);
        dropped = true;
      }
      this.drawn[i] = false;
    }
    return dropped;
  }

  /** The rate of the timeline: the rate of the drawings, or of the estimate before the first
   * drawing. */
  rate(): number {
    return (
      this.knownRate ?? this.drawings.find((d) => d !== undefined)?.chapter.rate ?? this.estimates[0]?.sampleRate ?? 1
    );
  }

  /** The start of each chapter and the end of the video, in samples at `rate`. */
  samples(rate: number): number[] {
    const ends = [0];
    this.script.forEach((_, i) => {
      const drawing = this.drawings[i];
      const known = drawing?.chapter.length ?? this.lengths[i];
      const estimate = this.estimates[i];
      const length =
        known !== undefined ? known : estimate ? Math.round((estimate.endFrame * rate) / estimate.sampleRate) : 0;
      ends.push((ends[i] ?? 0) + length);
    });
    return ends;
  }

  /** The start of each chapter and the end of the video, in seconds. */
  seconds(): number[] {
    const rate = this.rate();
    return this.samples(rate).map((sample) => sample / rate);
  }

  /** The cues in the order of the loop over the active window `[c, c + 1]`: from the cue at the
   * position to the end of `c`, then all cues of `c + 1`, then the earlier cues of `c`. */
  order(): [number, number][] {
    const chapters = this.window();
    const chapter = chapters[0];
    if (chapter === undefined) return [];
    const cues = this.script[chapter] ?? [];
    const drawing = this.drawn[chapter] ? this.drawings[chapter] : undefined;
    // In a chapter that this pass drew, the first cue that ends after the position; else the
    // chapter's first cue, after its drawing.
    let first = 0;
    if (drawing) {
      const sample = this.place.seconds * drawing.chapter.rate;
      const found = drawing.places.findIndex((place) => place.at + place.length > sample);
      first = found === -1 ? drawing.places.length : found;
    }
    const current = cues.map((_, index): [number, number] => [chapter, index]);
    const nextChapter = chapters[1];
    const after =
      nextChapter === undefined
        ? []
        : (this.script[nextChapter] ?? []).map((_, index): [number, number] => [nextChapter, index]);
    return [...current.slice(first), ...after, ...current.slice(0, first)];
  }

  /** True when cue `cue` has a speech, or one in progress. */
  said(cue: ScriptCue): boolean {
    const key = keyOf(cue, this.voice);
    return this.kept.get(key)?.speech !== undefined || this.speaking.has(key);
  }

  /** The clock of the first cue of chapter `chapter` that has none, or undefined. */
  untimed(chapter: number): Step | undefined {
    const missing = (this.script[chapter] ?? []).find((cue) => !this.kept.has(keyOf(cue, this.voice)));
    return missing ? { kind: "time", cue: missing, chapter } : undefined;
  }

  /** The next step of the measure of the chapters outside the window: a clock, or the measure of
   * a chapter whose cues all have their clocks; null when each one is measured. */
  measuring(): Step | null {
    const window = this.window();
    for (const chapter of this.script.keys()) {
      if (window.includes(chapter) || this.measured[chapter]) continue;
      return this.untimed(chapter) ?? { kind: "measure", chapter };
    }
    return null;
  }

  /** The cues of chapter `chapter` with no clock and no speech in progress, from the cue at the
   * position (by the estimate of the chapter) to the end, then the earlier ones. */
  unclocked(chapter: number): ScriptCue[] {
    const cues = this.script[chapter] ?? [];
    const estimate = this.estimates[chapter];
    let first = 0;
    if (chapter === this.place.chapter && estimate) {
      const sample = this.place.seconds * estimate.sampleRate;
      first = Math.max(
        0,
        estimate.cues.findIndex((cue) => cue.endFrame > sample),
      );
    }
    return [...cues.slice(first), ...cues.slice(0, first)].filter((cue) => {
      const key = keyOf(cue, this.voice);
      return !this.kept.has(key) && !this.speaking.has(key);
    });
  }

  /** The next thing to make, in the order of the loop, with the measure of the other chapters
   * after the cue at the position (for a voice whose clock costs its speech, after the window);
   * null when the pass is done. */
  next(): Step | null {
    for (const [n, [chapter, index]] of this.order().entries()) {
      if (n === 1 && !clockIsSpeech(this.voice)) {
        const measure = this.measuring();
        if (measure) return measure;
      }
      const cues = this.script[chapter] ?? [];
      if (!this.drawn[chapter]) return this.untimed(chapter) ?? { kind: "draw", chapter };
      const cue = cues[index];
      if (cue && !this.said(cue)) return { kind: "speak", cue };
    }
    return this.measuring();
  }

  /** What the events of the loop know of this build. */
  facts(): Facts {
    return { step: this.next() !== null, speaking: this.speaking.size > 0 };
  }

  /** The sound of the cue `key` at `place`, or undefined when it is not spoken. */
  sound(key: string, place: CuePlace): Float32Array<ArrayBuffer> | undefined {
    const kept = this.kept.get(key);
    if (!kept?.speech) return undefined;
    const waits = JSON.stringify(place.waits);
    let samples = kept.sounds.get(waits);
    if (!samples) {
      samples = cueSamples(kept.speech, place);
      kept.sounds.set(waits, samples);
    }
    return samples;
  }

  /** The narration of chapter `index` on the kept clocks of its cues. */
  narration(index: number): Narration {
    const cues = this.script[index] ?? [];
    const timings = cues.map((cue) => {
      const kept = this.kept.get(keyOf(cue, this.voice));
      if (!kept) throw new Error(`no clock of the cue ${keyOf(cue, this.voice)}`);
      return kept.timing;
    });
    return timeChapter(cues, timings);
  }

  /** Measures chapter `index` of `project` on the clocks of its cues, with no drawing and no
   * audio: it keeps only its length. A chapter whose measure fails keeps its estimate. */
  measure(project: LocalProject, index: number): void {
    const narration = this.narration(index);
    const waits = project.measure(index, narration);
    this.measured[index] = true;
    if (waits._tag === "Left") return;
    this.knownRate = narration.sampleRate;
    // Same delay rule as `draw`.
    this.lengths[index] = delayNarration(narration, waits.right).endFrame;
    this.changed();
  }

  /** Draws chapter `index` of `project` on the clocks of its cues, and publishes the drawing when
   * it differs from the published one. A Left has the diagnostics of the drawing. */
  draw(project: LocalProject, index: number): Either<Diagnostic[], void> {
    const keys = (this.script[index] ?? []).map((cue) => keyOf(cue, this.voice));
    const narration = this.narration(index);
    const drawn = project.render(index, narration);
    if (drawn._tag === "Left") return drawn;
    const { scene, waits, embeds, background, warnings } = drawn.right;
    this.drawn[index] = true;
    this.measured[index] = true;
    // Same delay rule as the engine's `Chapter::narration()` / export's `Drawn.narration`.
    const delayed = delayNarration(narration, waits);
    const length = delayed.endFrame;
    this.knownRate = narration.sampleRate;
    this.lengths[index] = length;
    this.warnings[index] = warnings;
    const made = hashParts([JSON.stringify([keys, narration, waits, embeds, background, this.music()]), scene]);
    const published = this.drawings[index];
    if (published?.made === made && !published.stale) return { _tag: "Right", right: undefined };
    const places = placeCues(narration, waits);
    const timeline = chapterTimeline(narration, waits, embeds);
    const chapter: BuiltChapter = {
      scene,
      rate: narration.sampleRate,
      length,
      cues: [],
      sound: undefined,
      embeds: embeds.map(({ path, image, kind, start, frames }) => ({
        // The paths are from the root of the workspace already (`resolveAsset`).
        path,
        ...(image === undefined ? {} : { image }),
        kind,
        background,
        at: start,
        seconds: frames / FPS,
      })),
      captions: subtitlesOf(delayed),
      stale: false,
    };
    const count = this.script.length;
    const heard = JSON.stringify([keys, narration, waits, timeline.clips, this.music(), index, count]);
    const old = this.drawings[index];
    const sentences = (this.script[index] ?? []).map((cue) => Math.max(1, cue.sentences.length));
    const drawing: Drawing = { made, heard, chapter, keys, sentences, places, timeline, stale: false };
    if (old?.heard === heard && old.mixer) {
      drawing.mixer = old.mixer;
      drawing.chapter = { ...chapter, cues: old.chapter.cues, sound: old.chapter.sound };
    } else {
      this.drop(index);
      const bed = this.musicBed();
      if (bed !== undefined) drawing.mixer = chapterMixer(bed, timeline, index, count);
    }
    this.drawings[index] = this.mixed(drawing);
    this.changed();
    return { _tag: "Right", right: undefined };
  }

  /** `drawing` with its cues and its audio now: the mix of the sound of each spoken cue, when it
   * has a mixer. The same cues spoken: the same audio. */
  mixed(drawing: Drawing): Drawing {
    const sounds = drawing.places.map((place, i) => ({
      at: place.at,
      samples: this.sound(drawing.keys[i] ?? "", place),
    }));
    const cues = drawing.places.map((place, i) => ({
      at: place.at,
      length: place.length,
      spoken: sounds[i]?.samples !== undefined,
      sentences: drawing.sentences[i] ?? 1,
    }));
    const old = drawing.chapter;
    if (old.sound && old.cues.length === cues.length && old.cues.every((cue, i) => cue.spoken === cues[i]?.spoken))
      return drawing;
    const spoken = sounds.flatMap(({ at, samples }) => (samples ? [{ at, samples }] : []));
    const sound = drawing.mixer?.mix(spoken);
    return { ...drawing, chapter: { ...drawing.chapter, cues, sound } };
  }

  /** Gives each drawing its mixer, with the music of the loaded bed, and its audio. */
  scored(): void {
    const bed = this.musicBed();
    if (bed === undefined) return;
    this.drawings.forEach((drawing, index) => {
      if (!drawing || drawing.mixer || drawing.stale) return;
      drawing.mixer = chapterMixer(bed, drawing.timeline, index, this.script.length);
      this.drawings[index] = this.mixed(drawing);
    });
    // Also with no drawing: the state says that the stems are loaded.
    this.changed();
  }

  /** Mixes again each drawing that has the cue `key`, with its new sound. */
  spoken(key: string): void {
    let updated = false;
    this.drawings.forEach((drawing, index) => {
      if (!drawing?.keys.includes(key) || drawing.stale) return;
      this.drawings[index] = this.mixed(drawing);
      updated = true;
    });
    if (updated) this.changed();
  }

  /** Drops the cues that the script no longer has. */
  forget(): void {
    const live = new Set(this.script.flat().map((cue) => keyOf(cue, this.voice)));
    for (const key of this.kept.keys()) if (!live.has(key)) this.kept.delete(key);
  }

  state(): BuildState {
    const starts = this.seconds();
    const duration = starts.pop() ?? 0;
    return {
      building: building(this.loop),
      timeline: this.script.map((_, i) => ({ title: this.titles[i] ?? "", start: starts[i] ?? 0 })),
      duration,
      errors: this.musicError ? [...errorsOf(this.loop), this.musicError] : errorsOf(this.loop),
      stems: this.musicBed() === undefined ? { ...this.stems } : null,
      voice: this.voice,
      recommended: this.recommended,
      warnings: this.warnings.flat(),
      chapters: this.drawings.map((drawing) => drawing?.chapter),
      speeches: this.script.map((cues, index) => {
        const drawing = this.drawings[index];
        if (!clockIsSpeech(this.voice) || (drawing && !drawing.stale)) return null;
        const done = cues.filter((cue) => this.kept.get(keyOf(cue, this.voice))?.speech !== undefined).length;
        return { done, total: cues.length };
      }),
    };
  }
}

/** The build over the projects of `capabilities.workspace`. */
export function localVideos(capabilities: BuildCapabilities): {
  build: BuildLike;
  /** Files changed, with the player at `place` of its timeline: the kept projects are dropped, and
   * the build loads them again and runs its loop again from that place. */
  refresh(place: Place): void;
  /** Stops the build after its request in progress, and drops it: the viewer chose a video that
   * the files do not have yet. */
  halt(): void;
  /** Stops the build after its request in progress, for good: an error stopped the app. */
  stop(): void;
  /** The loop in progress (resolved when none runs). It rejects with an error that stopped it:
   * the app's listener gets that error as a rejection that no code handles. */
  idle(): Promise<void>;
} {
  /** The build of the chosen video. */
  let current: Build | null = null;
  /** True after `stop`: no build runs again. */
  let stopped = false;
  /** The projects of the last load: `list` loads them again, `refresh` drops them. */
  let loaded: Promise<Either<Diagnostic[], LocalProject[]>> | null = null;
  const loadProjects = (): Promise<Either<Diagnostic[], LocalProject[]>> => {
    loaded = capabilities.workspace.projects();
    return loaded;
  };

  /** Gives `event` to the loop of `build`, and runs the effects of the change: the loop starts
   * when the build starts building, the build drops the cues that the script no longer has at the
   * end of a pass, and the watcher gets the new state. */
  const send = (build: Build, event: LoopEvent): void => {
    const before = build.loop;
    const after = next(before, event);
    build.loop = after;
    if (after.kind === "idle" && before.kind !== "idle") build.forget();
    if (building(before) !== building(after) || errorsOf(before) !== errorsOf(after)) build.changed();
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
    await Promise.race([...build.speaking.values(), build.seeked.promise]);
    send(build, { type: "spoken", facts: build.facts() });
  };

  /** The project and the script of `build`, from the files now. A Left has the diagnostics of the
   * workspace's code: the player shows them until an edit. Null when an edit or a halt came during
   * the load. */
  const read = async (build: Build): Promise<Either<Diagnostic[], [LocalProject, ScriptCue[][]]> | null> => {
    const fresh = (): boolean => build.loop.kind === "loading" && !build.loop.stale;
    const projects = await (loaded ?? loadProjects());
    if (!fresh()) return null;
    if (projects._tag === "Left") return projects;
    const project = projects.right.find((p) => p.id === build.name);
    // A bad route alone must not crash the app: a draft that the list skipped, a rename, a
    // removal, or an empty list. The player shows the diagnostic and keeps running.
    if (!project) {
      return {
        _tag: "Left",
        left: [
          error(notListedMessage(build.name), {
            code: NOT_LISTED_CODE,
            hint:
              projects.right.length === 0
                ? "The list has no video. Pass --include-drafts when every project is a draft."
                : "Choose a video in the list, or pass --include-drafts when the video is a draft.",
          }),
        ],
      };
    }
    const script = await (project.readScript?.() ?? project.script());
    if (!fresh()) return null;
    if (script._tag === "Left") return script;
    return { _tag: "Right", right: [project, script.right.script] };
  };

  /** The effect of `loading`: loads the project and the script, and keeps them. */
  const load = async (build: Build): Promise<void> => {
    const result = await read(build);
    if (result === null) {
      // The load is dropped: the loop loads again after an edit, and stops after a halt.
      send(build, { type: "loaded" });
      return;
    }
    if (result._tag === "Left") {
      send(build, { type: "failed", errors: result.left });
      return;
    }
    const [project, script] = result.right;
    build.project = project;
    build.recommended = project.recommendedNarrator;
    const voice = capabilities.voice.effective(project.recommendedNarrator);
    // Another voice: the sound of the old voice stops at once, and the player waits for the new
    // voice. The drawings of the old voice keep their picture until the chapters are drawn again.
    if (voice !== build.voice) build.hold();
    build.voice = voice;
    build.titles = project.titles;
    build.script = script;
    build.estimates = script.map((cues) => estimateNarration(cues));
    if (build.drawings.length !== script.length) {
      build.free();
      build.drawings = Array.from({ length: script.length }, () => undefined);
      build.lengths = Array.from({ length: script.length }, () => undefined);
    }
    build.warnings = Array.from({ length: script.length }, () => []);
    build.drawn = Array.from({ length: script.length }, () => false);
    build.measured = Array.from({ length: script.length }, () => false);
    build.prune();
    // The stems of the music load with the project, in the effect of `loading`, and the loop goes
    // on while they load: the drawings and the speeches do not need them. Until they are loaded,
    // the state says how many are (`stems`), and the player holds playback in its own `loading`
    // state.
    if (project.music !== false) score(build, project.music.seed);
    send(build, { type: "loaded" });
    build.changed();
  };

  /** The effect of `working`: makes the next step of the loop (a clock, a drawing, or the start of
   * a speech), or tells the loop that no step is left. */
  const step = async (build: Build): Promise<void> => {
    const project = build.project;
    const made = build.next();
    if (!project || !made) {
      send(build, { type: "stepped", facts: build.facts() });
      return;
    }
    if (made.kind === "measure") {
      await project.readChapter?.(made.chapter);
      // An edit or a halt during the read: the chapter is not measured.
      if (build.loop.kind === "working") build.measure(project, made.chapter);
      send(build, { type: "stepped", facts: build.facts() });
      return;
    }
    if (made.kind === "draw") {
      await project.readChapter?.(made.chapter);
      // An edit or a halt during the read: the drawing is not made.
      if (build.loop.kind === "working") {
        const drawn = build.draw(project, made.chapter);
        if (drawn._tag === "Left") {
          send(build, { type: "failed", errors: drawn.left });
          return;
        }
      }
      send(build, { type: "stepped", facts: build.facts() });
      return;
    }
    const { cue } = made;
    const { voice } = build;
    const key = keyOf(cue, voice);
    if (made.kind === "time" && clockIsSpeech(voice)) {
      // The clock of each cue of the chapter is its speech: the build asks for them all at once,
      // from the cue at the position, and keeps each speech with its clock. The narrator makes
      // them in parallel, so the drawing waits for about one cue, not for the whole chapter.
      for (const each of build.unclocked(made.chapter)) {
        const eachKey = keyOf(each, voice);
        const speaking = unlessDropped(
          capabilities.voice.speak(each, voice).then((speech) => {
            build.kept.set(eachKey, {
              timing: { samples: speech.samples.length, sampleRate: speech.sampleRate, words: speech.words },
              sounds: new Map(),
              speech,
            });
            // The player counts the cues of the chapter that have their speech (`speeches`).
            if (current === build) build.changed();
          }),
        ).finally(() => {
          build.speaking.delete(eachKey);
        });
        build.speaking.set(eachKey, speaking);
      }
      const chapter = (build.script[made.chapter] ?? []).flatMap((each) => {
        const found = build.speaking.get(keyOf(each, voice));
        return found ? [found] : [];
      });
      await Promise.race([Promise.all(chapter), build.seeked.promise]);
      send(build, { type: "stepped", facts: build.facts() });
      return;
    }
    if (made.kind === "time") {
      const timing = await unlessDropped(capabilities.voice.time(cue, voice));
      if (timing !== undefined) build.kept.set(key, { timing, sounds: new Map() });
      send(build, { type: "stepped", facts: build.facts() });
      return;
    }
    const speaking = unlessDropped(
      capabilities.voice.speak(cue, voice).then((speech) => {
        const kept = build.kept.get(key);
        if (!kept) throw new Error(`no clock of the cue ${key}`);
        onClock(cue, speech, kept.timing);
        kept.speech = speech;
        build.spoken(key);
      }),
    ).finally(() => {
      build.speaking.delete(key);
    });
    build.speaking.set(key, speaking);
    // A seek during the speech: the loop goes on at once, and the speech is kept when it comes.
    await Promise.race([speaking, build.seeked.promise]);
    send(build, { type: "stepped", facts: build.facts() });
  };

  /** The bed of the last seed, loaded or loading: the next video with the same seed does not
   * load its stems again. */
  let beds: {
    seed: string;
    bed: Promise<Either<string, LoadedBed>>;
    progress: { done: number; total: number };
  } | null = null;

  /** Loads the stems of the bed of `seed` for `build`, once, while the narration runs. The player
   * does not start before they are loaded (`stems`). When they are loaded, each drawing gets its
   * mixer with the music. */
  const score = (build: Build, seed: string): void => {
    if (build.bed?.seed === seed || build.loading === seed || build.musicError) return;
    build.loading = seed;
    if (beds?.seed !== seed) {
      const files = pickBed(seed);
      const progress = { done: 0, total: files.length };
      const stems = capabilities.music.stems(files, (done) => {
        progress.done = done;
        if (current?.loading === seed) current.changed();
      });
      beds = {
        seed,
        bed: stems.then((result) =>
          result._tag === "Left" ? result : { _tag: "Right", right: loadMusicBed(result.right) },
        ),
        progress,
      };
    }
    const loading = beds;
    build.stems = loading.progress;
    void loading.bed.then((bed) => {
      // Stems that did not load: the next try loads them again.
      if (bed._tag === "Left" && beds === loading) beds = null;
      if (build.loading !== seed) return;
      build.loading = null;
      if (bed._tag === "Left") {
        build.musicError = error(`The music could not load: ${bed.left}`, { code: "music-load" });
        build.changed();
        return;
      }
      build.bed = { seed, bed: bed.right };
      build.scored();
    });
  };

  return {
    refresh: (place) => {
      loaded = null;
      const build = current;
      if (stopped || !build) return;
      build.place = place;
      // An edit tries the stems again.
      build.musicError = null;
      send(build, { type: "refresh" });
    },
    halt: () => {
      loaded = null;
      if (!current) return;
      current.watcher = null;
      send(current, { type: "halt" });
      current = null;
    },
    stop: () => {
      stopped = true;
      if (!current) return;
      current.watcher = null;
      send(current, { type: "halt" });
    },
    idle: () => current?.done ?? Promise.resolve(),
    build: {
      list: async () => {
        const projects = await loadProjects();
        if (projects._tag === "Left") return projects;
        return {
          _tag: "Right",
          right: projects.right.map(({ id, title, sections }) => ({ id, title, sections: [...sections] })),
        };
      },
      watch: (name, watcher) => {
        if (stopped) return;
        if (current?.name !== name) {
          // Another video: the build of the old one stops after its request in progress, and its
          // drawings and sounds go.
          if (current) {
            current.watcher = null;
            send(current, { type: "halt" });
          }
          current = new Build(name);
          send(current, { type: "refresh" });
        }
        current.watcher = watcher;
        current.changed();
      },
      seek: (name, place) => {
        if (current?.name !== name) return;
        current.place = place;
        current.seeked.resolve();
        current.seeked = Promise.withResolvers();
        const pruned = current.prune();
        if (pruned) current.changed();
        send(current, { type: "seek", facts: current.facts() });
      },
    },
  };
}
