// The music bed: one looped take of each instrument of aula's stem library, under the narration.
//
// The stems are a release of aula-ost (https://github.com/lucasavila00/aula-ost): WAV files, mono
// 16-bit at the rate of the narration, all in one key, tempo and chord cycle, with loops of one
// length. aula pins each file by name, size and SHA-256 (`MUSIC_LIBRARY`), and loads it from the
// host of the stems (`MUSIC_HOST`, #956). To change the library, change this one object, and add
// the new stems to the host's list (aula-ost's `stems/files.json`).
//
// A project turns the bed on with `AulaVideo({ music: { seed } })`. The seed picks one take of
// each instrument with a fixed hash (`pickBed`, in the engine). The seed has no other meaning.
//
// The instruments follow an arc across the chapters: each one enters at its place of the video
// (`enterAt` of `MUSIC_LIBRARY`: the pad and the bass play in every chapter, the pulse from a
// quarter of the way through the video, the piano from half way; a video of one chapter plays
// them all). No set gets more gain, so the bed starts quieter and comes up to the level of the
// full bed in the second half of the video. The arc is not a setting.
//
// The engine makes the music of each chapter from the chapter's timeline: it knows where the
// narration speaks, so the music is low under the speech and up in the long pauses.
//
// The engine also mixes (crates/aula-engine/src/mix.rs): `chapterMixer` keeps the music of a
// chapter (or silence, with no music), and its `mix` adds the sound of each cue. `joinChapters`
// puts the chapters one after the other, each tail on the next chapter. `aula export` and the web
// app mix with these functions only, so they give the same samples.

import { FPS, type MixSound, music, type MusicChapter } from "@beff/aula-core/run";
import type { Narration, NarrationWait } from "@beff/aula-core/text";

import type { AssetFile } from "./assets.ts";
import { placeCues } from "./script.ts";

/** A file of the stem library: its name in the release, its size and its SHA-256. */
export type StemFile = AssetFile;

/** The name of an instrument of the library. */
export type InstrumentName = "pulse" | "piano" | "pad" | "bass";

/** One instrument of the library: its takes, its level in decibels (`gainDb`) and the place of
 * the arc of the chapters where it enters (`enterAt`: the position of the video, from 0 to 1,
 * from which it plays; 0 plays in every chapter). These are aula's values, not the values of the
 * release's manifest. Its duck is in the mix (`MusicMix`). */
export interface Instrument {
  name: InstrumentName;
  gainDb: number;
  enterAt: number;
  takes: readonly StemFile[];
}

/** The mix of a bed (#1115): the level of every stem, added to the gain of its instrument
 * (`levelDb`), the duck of each instrument under speech and clips (`ducksDb`), the duck of every
 * stem under a card with no speech near it (`cardDuckDb`), all in decibels, and the times of the
 * duck in seconds: the shortest pause between two spans in which the duck ends (`holdSeconds`),
 * the start before the speech (`duckLeadSeconds`), the full duck after it
 * (`releaseDelaySeconds`), and the end (`duckReleaseSeconds`). The engine makes the ramps
 * (crates/aula-engine/src/music.rs). */
export interface MusicMix {
  levelDb: number;
  ducksDb: Record<InstrumentName, number>;
  cardDuckDb: number;
  holdSeconds: number;
  duckLeadSeconds: number;
  releaseDelaySeconds: number;
  duckReleaseSeconds: number;
}

/** aula's mix: the mix of every video. The values of the engine are the same (`Mix::DEFAULT`).
 * The instruments in the voice band (pulse, piano) go down more than the bass. Since #1009
 * aula-voice speaks each sentence in its own calls, and its speech is about 0.4 LU louder: the
 * bed is 0.4 dB louder too (−12.6 dB), so it stays the same number of LU under the narration. The
 * player's settings can change the mix while a person watches (#1115). */
export const MUSIC_MIX: MusicMix = {
  levelDb: -12.6,
  ducksDb: { pulse: -14, piano: -12, pad: -11, bass: -6 },
  cardDuckDb: -6,
  holdSeconds: 4,
  duckLeadSeconds: 1,
  releaseDelaySeconds: 0.5,
  duckReleaseSeconds: 5,
};

/** The release of aula-ost with the stems: the source of the host's copies. */
export const MUSIC_RELEASE = "v0.1.0";

/** The host of the stems: the GitHub Pages site of aula-ost. Its workflow downloads the stems
 * from the release and checks them. The CLI and the page download each stem from there. */
export const MUSIC_HOST = "https://lucasavila00.github.io/aula-ost/stems/";

/** The stem library. Each take is a WAV file: mono, 16-bit, `sampleRate`, `loopSamples`
 * samples. */
export const MUSIC_LIBRARY: {
  sampleRate: number;
  loopSamples: number;
  instruments: readonly Instrument[];
} = {
  sampleRate: 24_000,
  loopSamples: 860_160,
  instruments: [
    {
      name: "pulse",
      gainDb: -14,
      enterAt: 0.25,
      takes: [
        {
          path: "pulse-0.wav",
          bytes: 1_720_364,
          sha256: "8d89078f818d6fceff387af13521e3bee6b21d0681fdb93a04949a390e5c256e",
        },
        {
          path: "pulse-1.wav",
          bytes: 1_720_364,
          sha256: "29cf9dffa8c4c15be170cd532ef7e402d40312dc69613b273dbb3be50cccf722",
        },
        {
          path: "pulse-2.wav",
          bytes: 1_720_364,
          sha256: "73a8f0fd86332efb9e7eb91043d9e1494c71d09d2bb54169d36f2774ac26b0cd",
        },
        {
          path: "pulse-3.wav",
          bytes: 1_720_364,
          sha256: "2644db092ec09764b4f6dc5359893ec71b8810140990cb1d3ceb0c3f039961e1",
        },
      ],
    },
    {
      name: "piano",
      gainDb: -9,
      enterAt: 0.5,
      takes: [
        {
          path: "piano-0.wav",
          bytes: 1_720_364,
          sha256: "6fff0708ef9506e3fcb1577228e28d811abc58369d161eafbd578c0d13e5c2a1",
        },
        {
          path: "piano-1.wav",
          bytes: 1_720_364,
          sha256: "d1c28d17025b68555da9ef1ad06ed32557d78fb774434bdedb0367170206a825",
        },
        {
          path: "piano-2.wav",
          bytes: 1_720_364,
          sha256: "344cd18b342eb740f15230eff83a3b29dd32c96f86c30959f0040c7bf0d7f9d9",
        },
        {
          path: "piano-3.wav",
          bytes: 1_720_364,
          sha256: "8749f0f0366e37a4f0be288581f57fa6b935c5485dedad6aff1b0c8824412c0c",
        },
      ],
    },
    {
      name: "pad",
      gainDb: -12,
      enterAt: 0,
      takes: [
        {
          path: "pad-0.wav",
          bytes: 1_720_364,
          sha256: "1d37f97e907e11f40fc8bd67f5d891346dc9f838c309b44cc66dbf08877e8336",
        },
        {
          path: "pad-1.wav",
          bytes: 1_720_364,
          sha256: "5d46a16bd15ca2de76ef2ad1f97e56017608061696b7aa72286d69295c4e6dec",
        },
        {
          path: "pad-2.wav",
          bytes: 1_720_364,
          sha256: "d321cd5fc3b36c9b9121d18808b3212fa5289e78a16a6669aced59eb699a4e52",
        },
        {
          path: "pad-3.wav",
          bytes: 1_720_364,
          sha256: "22b7d6d4ceb358eebc06de42590df4eaa321be88fa21d8488830723f77f569e2",
        },
      ],
    },
    {
      name: "bass",
      gainDb: -12,
      enterAt: 0,
      takes: [
        {
          path: "bass-0.wav",
          bytes: 1_720_364,
          sha256: "fdfb20623627955a7f20735539b8ef2a18c61a3fd43c573506b0180a0b605550",
        },
        {
          path: "bass-1.wav",
          bytes: 1_720_364,
          sha256: "0ccd9cacf0ba0a76df09bd70d26809a028c4a354f28f7c45a7a831a66720db46",
        },
        {
          path: "bass-2.wav",
          bytes: 1_720_364,
          sha256: "32183dde8272bde6ad6bd29b8494bdfff5539a11b537c3eaf1b9b35c846f690a",
        },
        {
          path: "bass-3.wav",
          bytes: 1_720_364,
          sha256: "81de70d7db3eff4a2e1b8bdd4d1b908271cbea5276d703d7553970e1857c1fe0",
        },
      ],
    },
  ],
};

/** The take of each instrument of the library for `seed` (the engine's fixed hash), as files,
 * in the order of `MUSIC_LIBRARY.instruments`. Load the engine first. */
export function pickBed(seed: string): StemFile[] {
  const { instruments } = MUSIC_LIBRARY;
  const takes = music.pick(
    seed,
    Uint32Array.from(instruments, (i) => i.takes.length),
  );
  return instruments.map((instrument, i) => {
    const file = instrument.takes[takes[i] ?? 0];
    if (!file) throw new Error(`the music library has no take of ${instrument.name}`);
    return file;
  });
}

/** The name of a bed: the take of each instrument (`pulse-2 piano-0 …`). */
export function bedName(files: readonly StemFile[]): string {
  return files.map((f) => f.path.replace(/\.wav$/, "")).join(" ");
}

/** The samples of a stem file: a mono 16-bit PCM WAV at the library's rate with the library's
 * loop length. Any other file is an error. */
export function stemSamples(bytes: Uint8Array, name: string): Int16Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = (at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
  const fail = (why: string): never => {
    throw new Error(`the stem ${name} is not a stem of the music library: ${why}`);
  };
  if (bytes.length < 44 || text(0) !== "RIFF" || text(8) !== "WAVE") fail("not a WAV file");
  let at = 12;
  let format: { channels: number; rate: number; bits: number; code: number } | undefined | null;
  while (at + 8 <= bytes.length) {
    const id = text(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt ") {
      format = {
        code: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        rate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      if (!format || format.code !== 1 || format.channels !== 1 || format.bits !== 16) fail("not mono 16-bit PCM");
      if (format?.rate !== MUSIC_LIBRARY.sampleRate) fail(`not ${String(MUSIC_LIBRARY.sampleRate)} samples a second`);
      const count = Math.floor(Math.min(size, bytes.length - body) / 2);
      if (count !== MUSIC_LIBRARY.loopSamples)
        fail(`${String(count)} samples, not ${String(MUSIC_LIBRARY.loopSamples)}`);
      const out = new Int16Array(count);
      for (let i = 0; i < count; i++) out[i] = view.getInt16(body + i * 2, true);
      return out;
    }
    at = body + size + (size % 2);
  }
  return fail("no data");
}

/** A bed, loaded in the engine: the music of each chapter. */
export interface LoadedBed {
  /** The music of chapter `index` of `count` (0 is the title card): the samples of the chapter,
   * and 2 seconds more (the crossfade into the next chapter) when it is not the last. */
  chapter(timeline: ChapterTimeline, index: number, count: number): Float32Array<ArrayBuffer>;
  /** The mixer of chapter `index` of `count`, with its music, which gives the audio at `rate`
   * samples per second. */
  mixer(timeline: ChapterTimeline, index: number, count: number, rate: number): ChapterMixer;
}

export type { MixSound };

/** The mixer of one chapter, in the engine: it keeps the music of the chapter.
 * `[Symbol.dispose]` frees the music in the engine (`using`): the mixer does not mix after this. */
export interface ChapterMixer extends Disposable {
  /** The audio of the chapter: its music (or silence) with each of `sounds` added at its place.
   * At another `speed` (the player's speed, #1151; the export is at 1) the sounds are stretched
   * to `1 / speed` of their length with the same pitch, and the music plays at 1× under them: it
   * is the music of the chapter's timeline divided by `speed` (#1247). It has the samples of the
   * chapter (divided by `speed`), and 2 seconds more when its music has a tail. */
  mix(sounds: readonly MixSound[], speed: number): Float32Array<ArrayBuffer>;
  /** `mix` in steps: `start` takes the sounds and the speed, each `step` resamples and stretches
   * up to `samples` samples of the audio and gives how many (fewer when the mix is done), and
   * `finish` gives the audio. A new `start` drops a mix that is not finished. */
  start(sounds: readonly MixSound[], speed: number): void;
  step(samples: number): number;
  finish(): Float32Array<ArrayBuffer>;
}

/** The timeline of a chapter that the bed needs: the narration before the waits, the waits of
 * its drawing, and its clips (`embed` items) on the clock of the picture. */
export interface ChapterTimeline {
  narration: Narration;
  waits: readonly NarrationWait[];
  /** Each clip: its first sample and its length in samples, after the waits. */
  clips: readonly { at: number; samples: number }[];
}

/** The timeline of a chapter from its drawing: the narration before the waits, the waits, and
 * the clips of its `embed` items (`start` sample, `frames` at `FPS`). */
export function chapterTimeline(
  narration: Narration,
  waits: readonly NarrationWait[],
  embeds: readonly { start: number; frames: number }[],
): ChapterTimeline {
  return {
    narration,
    waits,
    clips: embeds.map(({ start, frames }) => ({
      at: start,
      samples: Math.round((frames * narration.sampleRate) / FPS),
    })),
  };
}

/** The samples of a chapter, with its waits. */
export const chapterLength = (timeline: ChapterTimeline): number =>
  timeline.narration.endFrame + timeline.waits.reduce((sum, w) => sum + w.samples, 0);

/** The engine's mixer as a `ChapterMixer`. */
function mixerOf(mixer: ReturnType<typeof music.ChapterMix.silent>): ChapterMixer {
  return {
    mix: (sounds, speed) => new Float32Array(mixer.mix([...sounds], speed)),
    start: (sounds, speed) => {
      mixer.start([...sounds], speed);
    },
    step: (samples) => mixer.step(samples),
    finish: () => new Float32Array(mixer.finish()),
    [Symbol.dispose]: () => {
      mixer[Symbol.dispose]();
    },
  };
}

/** The mixer of chapter `index` of `count` on `timeline`: with the music of `bed`, or with no
 * music when `bed` is null. It gives the audio at `rate` samples per second: the export asks for
 * the rate of the narration, and the web app for the rate of its audio context (#1110). The
 * sounds that it mixes are at the rate of the narration. Load the engine first. */
export function chapterMixer(
  bed: LoadedBed | null | undefined,
  timeline: ChapterTimeline,
  index: number,
  count: number,
  rate: number,
): ChapterMixer {
  return bed
    ? bed.mixer(timeline, index, count, rate)
    : mixerOf(music.ChapterMix.silent(chapterLength(timeline), rate));
}

/** The audio of a video: the audio of each chapter (`mix` of its mixer) after the one before it,
 * at the sum of the lengths before it (`length`: the samples of the chapter without its tail).
 * The tail of a chapter adds to the start of the next. The engine joins them. */
export function joinChapters(parts: readonly { samples: Float32Array; length: number }[]): Float32Array<ArrayBuffer> {
  return new Float32Array(music.join(parts.map(({ samples, length }) => ({ samples, length }))));
}

/** The engine's timeline of chapter `index` of `count`: its place in the video gives the
 * instruments of the arc (0 is the title card), and whether it fades in (the first) or fades out
 * (the last). */
const chapterOf = (timeline: ChapterTimeline, index: number, count: number): MusicChapter => ({
  sampleRate: timeline.narration.sampleRate,
  length: chapterLength(timeline),
  index,
  count,
  spans: musicSpans(timeline),
});

/** The bed of the stems `stems` (one take of each instrument, in the order of the library), in
 * the engine, with the mix `mix` (aula's mix by default). Load the engine first. */
export function loadMusicBed(stems: readonly Int16Array[], mix: MusicMix = MUSIC_MIX): LoadedBed {
  const { instruments, sampleRate } = MUSIC_LIBRARY;
  if (stems.length !== instruments.length) throw new Error("a music bed has one stem for each instrument");
  const { ducksDb, ...rest } = mix;
  const bed = music.MusicBed.load(
    stems.map((samples, i) => {
      const instrument = instruments[i];
      if (!instrument) throw new Error("a music bed has one stem for each instrument");
      return {
        samples,
        gainDb: instrument.gainDb,
        duckDb: ducksDb[instrument.name],
        enter: instrument.enterAt,
      };
    }),
    sampleRate,
    rest,
  );
  return {
    chapter: (timeline, index, count) => new Float32Array(bed.chapter(chapterOf(timeline, index, count))),
    mixer: (timeline, index, count, rate) => mixerOf(bed.mixer(chapterOf(timeline, index, count), rate)),
  };
}

/** The spans of a chapter for the bed, on the clock of the picture: the speech of each cue, with
 * the waits inside it cut out (the first cue of a chapter, the title or the heading, is a card),
 * and each clip. */
export function musicSpans(timeline: ChapterTimeline): { start: number; end: number; kind: "card" | "speech" }[] {
  const out: { start: number; end: number; kind: "card" | "speech" }[] = [];
  placeCues(timeline.narration, timeline.waits).forEach((place, i) => {
    const kind = i === 0 ? "card" : "speech";
    // A wait's `sample` is on the clock of the speech alone: each wait before it moves it later.
    let from = place.at;
    let shift = 0;
    for (const wait of place.waits) {
      const at = place.at + wait.sample + shift;
      if (at > from) out.push({ start: from, end: at, kind });
      from = at + wait.samples;
      shift += wait.samples;
    }
    if (place.at + place.length > from) out.push({ start: from, end: place.at + place.length, kind });
  });
  for (const clip of timeline.clips) out.push({ start: clip.at, end: clip.at + clip.samples, kind: "speech" });
  return out;
}
