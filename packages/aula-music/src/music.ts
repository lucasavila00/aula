// The music bed: one looped take of each instrument of aula's stem library, under the narration.
//
// The engine owns the library and its values. `crates/aula-site/src/stems.rs` pins the files of
// each track and instrument; `crates/aula-stage/src/music.rs` has the loop length of each track,
// the gain and entry of each instrument and the mix of aula; the engine gives the catalog
// (`catalog.tracks` and `catalog.mix`) and picks a bed with a seed (`pick-bed`). The stems are
// WAV files, mono 16-bit at the rate of the narration, and each track has its own key, tempo and
// chord cycle (https://github.com/lucasavila00/aula-ost).
//
// A project turns the bed on with `AulaVideo({ music: { seed } })`, and its theme picks the track
// (`theme.music.track`, which has no default). The seed picks one take of each instrument of
// the track with a fixed hash (`pickBed`, in the engine). The seed has no other meaning.
//
// The instruments follow an arc across the chapters: each one enters at its place of the video
// (the engine's value of the instrument; the pad and the bass play in every chapter, the pulse
// from a quarter of the way through the video, the piano from half way; a video of one chapter
// plays them all). No set gets more gain, so the bed starts quieter and comes up to the level of
// the full bed in the second half of the video. The arc is not a setting.
//
// The engine makes the music of each chapter from the chapter's timeline and its speeches: it
// measures how loud the narration is, so the music is the same distance under each voice, and it
// knows where the narration speaks, so the music is low under the speech and up in the long pauses.
//
// The engine also mixes (crates/aula-stage/src/mix.rs): `chapterMixer` keeps the music of a
// chapter (or silence, with no music), and its `mix` adds the sound of each cue. `joinChapters`
// puts the chapters one after the other, each tail on the next chapter. `aula export` and the web
// app mix with these functions only, so they give the same samples.

import type { Track } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type BedMix,
  type BedPick,
  type DrawnTimeline,
  engineCall,
  getEngine,
  type PinnedFile,
  type RunStorageCapability,
} from "aula-engine";

/** The music bed of the engine. */
type Music = ReturnType<typeof getEngine>["music"];

/** A file of the stem library: its host, its name, its size and its SHA-256. */
export type StemFile = PinnedFile;

/** The name of an instrument of the library. */
export type InstrumentName = keyof BedMix["ducksDb"];

/** The mix of a bed (#1115): the distance of the bed under the voice while the narrator
 * speaks, in LU (`underVoiceLu`), the duck of each instrument under speech and clips (`ducksDb`)
 * and the duck of every stem under a card with no speech near it (`cardDuckDb`), in decibels, and
 * the times of the duck in seconds: the shortest pause between two spans in which the duck ends
 * (`holdSeconds`),
 * the start before the speech (`duckLeadSeconds`), the full duck after it
 * (`releaseDelaySeconds`), and the end (`duckReleaseSeconds`). The engine's default is the mix of
 * the catalog (`catalog.mix`). */
export type MusicMix = BedMix;

/** The bed of the track `track` for `seed`: its name (`major-125: pulse-2 piano-0 …`) and the
 * take of each instrument, in the order of the instruments of the track. The engine picks the
 * takes with its fixed hash. */
export function pickBed(capabilities: Capabilities<RunStorageCapability>, track: Track, seed: string): BedPick {
  return getEngine(capabilities).music.pickBed(track, seed);
}

/** The samples of the stem file named `name`: a mono 16-bit PCM WAV at the library's rate with
 * the loop length of its track, read and checked by the engine. Any other file, and a name that no
 * track of the library has, is an error. */
export function stemSamples(
  capabilities: Capabilities<RunStorageCapability>,
  bytes: Uint8Array,
  name: string,
): Int16Array {
  const read = engineCall(capabilities, () => getEngine(capabilities).music.stemSamples(bytes, name));
  if (read._tag === "Left") throw new Error(read.left.message);
  return read.right;
}

/** The samples of the stem files `files` (`assets.hosted`), checked as stems of the library. */
export async function musicStems(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  files: readonly StemFile[],
): Promise<Int16Array[]> {
  const got = await Promise.all(files.map((file) => capabilities.assets.hosted(file)));
  const bytes: Uint8Array[] = [];
  for (const each of got) {
    if (each._tag === "Left") throw new Error(each.left);
    bytes.push(each.right);
  }
  return bytes.map((each, i) => stemSamples(capabilities, each, files[i]?.name ?? ""));
}

/** A bed, loaded in the engine: the music of each chapter. */
export interface LoadedBed {
  /** The music of chapter `index` of `count` (0 is the title card): the samples of the chapter,
   * and 2 seconds more (the crossfade into the next chapter) when it is not the last. Its level
   * comes from the loudness of the speech of each cue (`speeches`, as in `ChapterMixer.mix`). */
  chapter(timeline: DrawnTimeline, speeches: Speeches, index: number, count: number): Float32Array<ArrayBuffer>;
  /** The mixer of chapter `index` of `count`, with its music under `speeches`, which gives the
   * audio at `rate`
   * samples per second. */
  mixer(timeline: DrawnTimeline, speeches: Speeches, index: number, count: number, rate: number): ChapterMixer;
}

/** A sound of the engine that is made in steps: `start` takes the speed of the player, each `step` makes up to
 * `seconds` seconds more and gives true when the sound is done, and `finish` gives it. A new `start` drops a sound that is
 * not finished. */
export interface SoundSteps extends Disposable {
  start(speed: number): void;
  step(seconds: number): boolean;
  finish(): Float32Array<ArrayBuffer>;
}

/** The final sound of a chapter in the file `bytes` (`aula mix`), at `rate` samples per second. It has no mixer: a speed
 * changes the speech and the music together, with the same pitch. */
export function savedSound(
  capabilities: Capabilities<RunStorageCapability>,
  bytes: Uint8Array,
  rate: number,
): SoundSteps {
  const sound = getEngine(capabilities).music.SavedSound.of(bytes, rate);
  return {
    start: (speed) => {
      sound.start(speed);
    },
    step: (seconds) => sound.step(seconds),
    finish: () => new Float32Array(sound.finish()),
    [Symbol.dispose]: () => {
      sound[Symbol.dispose]();
    },
  };
}

/** The mixer of one chapter, in the engine: it keeps the music of the chapter.
 * `[Symbol.dispose]` frees the music in the engine (`using`): the mixer does not mix after this. */
export interface ChapterMixer extends Disposable {
  /** The audio of the chapter: its music (or silence) with the speech of each spoken cue
   * (`speeches[i]` of cue `i`; null: not spoken) placed by the pieces of its timeline. At another
   * `speed` (the player's speed, #1151; the export is at 1) the sounds are stretched
   * to `1 / speed` of their length with the same pitch, and the music plays at 1× under them: it
   * is the music of the chapter's timeline divided by `speed` (#1247). It has the samples of the
   * chapter (divided by `speed`), and 2 seconds more when its music has a tail. */
  mix(speeches: Speeches, speed: number): Float32Array<ArrayBuffer>;
  /** `mix` in steps: `start` takes the speeches and the speed, each `step` resamples and stretches
   * up to `seconds` seconds of the audio and gives true when the mix is done, and `finish` gives
   * the audio. A new `start` drops a mix that is not finished. */
  start(speeches: Speeches, speed: number): void;
  step(seconds: number): boolean;
  finish(): Float32Array<ArrayBuffer>;
}

/** The speech of each cue of a chapter, for the mixer: null for a cue that is not spoken. */
type Speeches = readonly Parameters<ReturnType<Music["ChapterMix"]["silent"]>["mix"]>[0][number][];

/** The engine's mixer as a `ChapterMixer`. */
function mixerOf(mixer: ReturnType<Music["ChapterMix"]["silent"]>): ChapterMixer {
  return {
    mix: (speeches, speed) => new Float32Array(mixer.mix([...speeches], speed)),
    start: (speeches, speed) => {
      mixer.start([...speeches], speed);
    },
    step: (seconds) => mixer.step(seconds),
    finish: () => new Float32Array(mixer.finish()),
    [Symbol.dispose]: () => {
      mixer[Symbol.dispose]();
    },
  };
}

/** The mixer of chapter `index` of `count` on `timeline`: with the music of `bed` under the
 * speech of each cue (`speeches`), or with no music when `bed` is null. It gives the audio
 * at `rate` samples per second: the export asks for
 * the rate of the narration, and the web app for the rate of its audio context (#1110). The
 * sounds that it mixes are at the rate of the narration. */
export function chapterMixer(
  capabilities: Capabilities<RunStorageCapability>,
  bed: LoadedBed | null | undefined,
  timeline: DrawnTimeline,
  speeches: Speeches,
  index: number,
  count: number,
  rate: number,
): ChapterMixer {
  const { music } = getEngine(capabilities);
  return bed ? bed.mixer(timeline, speeches, index, count, rate) : mixerOf(music.ChapterMix.silent(timeline, rate));
}

/** The audio of a video: the audio of each chapter (`mix` of its mixer) after the one before it,
 * at the sum of the lengths before it (`length`: the samples of the chapter without its tail).
 * The tail of a chapter adds to the start of the next. The engine joins them. */
export function joinChapters(
  capabilities: Capabilities<RunStorageCapability>,
  parts: readonly { samples: Float32Array; length: number }[],
): Float32Array<ArrayBuffer> {
  return new Float32Array(
    getEngine(capabilities).music.join(parts.map(({ samples, length }) => ({ samples, length }))),
  );
}

/** The bed of the stems `stems` of the track `track` (one take of each instrument, in the order
 * of the track), in the engine, with the levels of the track and the mix `mix`. The engine
 * measures the loudness of the bed. */
export function loadMusicBed(
  capabilities: Capabilities<RunStorageCapability>,
  track: Track,
  stems: readonly Int16Array[],
  mix: MusicMix,
): LoadedBed {
  const bed = getEngine(capabilities).music.MusicBed.load(track, [...stems], mix);
  return {
    chapter: (timeline, speeches, index, count) => new Float32Array(bed.chapter(timeline, [...speeches], index, count)),
    mixer: (timeline, speeches, index, count, rate) => mixerOf(bed.mixer(timeline, [...speeches], index, count, rate)),
  };
}
