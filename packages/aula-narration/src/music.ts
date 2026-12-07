// The music bed: one looped take of each instrument of aula's stem library, under the narration.
//
// The stems are a release of aula-ost (https://github.com/lucasavila00/aula-ost): WAV files, mono
// 16-bit at the rate of the narration, all in one key, tempo and chord cycle, with loops of one
// length. aula pins the release, and each file by name, size and SHA-256 (`MUSIC_LIBRARY`). To
// change the library, change this one object.
//
// A project turns the bed on with `defineProject({ music: { seed } })`. The seed picks one take of
// each instrument with a fixed hash (`pickBed`, in the engine). The seed has no other meaning.
//
// The engine makes the music of each chapter from the chapter's timeline (`chapterMusic`): it
// knows where the narration speaks, so the music is low under the speech and up in the pauses and
// on the cards. The music is a pure function of the stems and of the timeline, so the CLI and the
// browser, which run the same engine, give the same samples.

import { music } from "@beff/aula-core/run";
import type { Narration, NarrationWait } from "@beff/aula-core/text";

import { placeCues } from "./script.ts";

/** A file of the stem library: its name in the release, its size and its SHA-256. */
export interface StemFile {
  path: string;
  bytes: number;
  sha256: string;
}

/** One instrument of the library: its takes, and its levels in decibels: `gainDb` in the pauses,
 * and `duckDb` more under the speech of a paragraph. */
export interface Instrument {
  name: string;
  gainDb: number;
  duckDb: number;
  takes: readonly StemFile[];
}

/** The release of aula-ost with the stems, and the stems. */
export const MUSIC_RELEASE = "v0.1.0";
const MUSIC_URL = `https://github.com/lucasavila00/aula-ost/releases/download/${MUSIC_RELEASE}`;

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
      gainDb: -10,
      duckDb: -15,
      takes: [
        {
          path: "pulse-0.wav",
          bytes: 1_720_364,
          sha256: "7d67ad029ce144ccdde70b770f77b4a6b33839abddf01f1e01a208239c2185ef",
        },
        {
          path: "pulse-1.wav",
          bytes: 1_720_364,
          sha256: "d8ba38649e8bd23cc1ad0427d80c086ffe3da655393446a6ee22ba6893e64b5e",
        },
        {
          path: "pulse-2.wav",
          bytes: 1_720_364,
          sha256: "bb6e39d43dd55506b4f00b83cafa7a16c13039eda933648c0b8382a4ac8ae798",
        },
        {
          path: "pulse-3.wav",
          bytes: 1_720_364,
          sha256: "0fadadb5c3e686cc915537cd3f9fba2987bf00980d477c0a7ac2939b12ac1003",
        },
      ],
    },
    {
      name: "piano",
      gainDb: -7,
      duckDb: -15,
      takes: [
        {
          path: "piano-0.wav",
          bytes: 1_720_364,
          sha256: "2b6e50e0245802adfe0d54647d7b9b63688d294dca14a71f94e755b2de3446e3",
        },
        {
          path: "piano-1.wav",
          bytes: 1_720_364,
          sha256: "6beea992f50b297af811aeb83a3bd16eff278130896bf1ebd592686cb0677105",
        },
        {
          path: "piano-2.wav",
          bytes: 1_720_364,
          sha256: "3b7b8de3eb57960dee8f3e8d0be167ae423ffa07dbc8438fd63d9044e883f9d9",
        },
        {
          path: "piano-3.wav",
          bytes: 1_720_364,
          sha256: "b786ebf29924287f313a2e7a04413102b11499a7024d72593391040477748421",
        },
      ],
    },
    {
      name: "pad",
      gainDb: -12,
      duckDb: -12,
      takes: [
        {
          path: "pad-0.wav",
          bytes: 1_720_364,
          sha256: "24f78e399bc30dd8a7ebe201604449b214bbed3adff207852137b571d8c567c0",
        },
        {
          path: "pad-1.wav",
          bytes: 1_720_364,
          sha256: "e908eb2aadf5f8c328c4977eeff07277a5728f8c19b7e232b9113dc57533d0e2",
        },
        {
          path: "pad-2.wav",
          bytes: 1_720_364,
          sha256: "75e5483aadc80f192786544c435183776e70107d4a4e4b24ec82b8bc3db6b14e",
        },
        {
          path: "pad-3.wav",
          bytes: 1_720_364,
          sha256: "ec915a26130d7c5f91bce2a426fc02d6be65c84e993ec3c94c3a9578b24cf791",
        },
      ],
    },
    {
      name: "bass",
      gainDb: -12,
      duckDb: -12,
      takes: [
        {
          path: "bass-0.wav",
          bytes: 1_720_364,
          sha256: "0b90fbdfe5ae5bfbe7de2679f511e3af5fddc6f0704d985f6444752abda938e3",
        },
        {
          path: "bass-1.wav",
          bytes: 1_720_364,
          sha256: "869c2c24f47f9a03e15f88092b9414cc7a41338c7e4130fd753c30336553abdc",
        },
        {
          path: "bass-2.wav",
          bytes: 1_720_364,
          sha256: "9a6ce52aaf752ffa9f38873d8b86b8814057473ae94b5e747ff29a11a317f78a",
        },
        {
          path: "bass-3.wav",
          bytes: 1_720_364,
          sha256: "e1df797351edd86baf79036faafb785666b1c6446a1a329c6467510d15eb89bc",
        },
      ],
    },
  ],
};

/** The URL of a stem file of the release. */
export const musicUrl = (file: StemFile): string => `${MUSIC_URL}/${file.path}`;

/** The path of a stem file for the web app, from the root of the page: `aula web` serves it there
 * from the model cache, and `aula site` writes it there. The release is in the path, so a new
 * library gets new URLs and the browser's HTTP cache cannot keep an old file. */
export const musicPath = (file: StemFile): string => `music/${MUSIC_RELEASE}/${file.path}`;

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
  let format: { channels: number; rate: number; bits: number; code: number } | undefined;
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

/** The samples of the music of a chapter of `length` samples at `rate`: 1 second more (the
 * crossfade into the next chapter) when it is not the last chapter. The engine's music has this
 * length (`TAIL` of crates/aula-engine/src/music.rs). */
export function musicLength(length: number, rate: number, last: boolean): number {
  return last ? length : length + Math.round(rate);
}

/** A bed, loaded in the engine: the music of each chapter. */
export interface LoadedBed {
  /** The music of chapter `index` of `count` (0 is the title card): `chapterLength` samples, and
   * 1 second more (the crossfade into the next chapter) when it is not the last. */
  chapter(timeline: ChapterTimeline, index: number, count: number): Float32Array<ArrayBuffer>;
}

/** The timeline of a chapter that the bed needs: the narration before the waits, the waits of
 * its drawing, and its clips (`embed` rows) on the clock of the picture. */
export interface ChapterTimeline {
  narration: Narration;
  waits: readonly NarrationWait[];
  /** Each clip: its first sample and its length in samples, after the waits. */
  clips: readonly { at: number; samples: number }[];
}

/** The bed of the stems `stems` (one take of each instrument, in the order of the library), in
 * the engine. Load the engine first. */
export function loadMusicBed(stems: readonly Int16Array[]): LoadedBed {
  const { instruments, sampleRate } = MUSIC_LIBRARY;
  if (stems.length !== instruments.length) throw new Error("a music bed has one stem for each instrument");
  const bed = music.MusicBed.load(
    stems.map((samples, i) => ({
      samples,
      gainDb: instruments[i]?.gainDb ?? 0,
      duckDb: instruments[i]?.duckDb ?? 0,
    })),
    sampleRate,
  );
  return {
    chapter: (timeline, index, count) => {
      const length = timeline.narration.endFrame + timeline.waits.reduce((sum, w) => sum + w.samples, 0);
      const out = bed.chapter({
        sampleRate: timeline.narration.sampleRate,
        length,
        first: index === 0,
        last: index === count - 1,
        spans: musicSpans(timeline),
      });
      return new Float32Array(out);
    },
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

/** `narration` (the samples of the whole video) with `chapters` added: chapter `i` starts at
 * `starts[i]`. A chapter's music that is longer than the rest of the video is cut. */
export function mixMusic(
  narration: Float32Array<ArrayBuffer>,
  chapters: readonly Float32Array[],
  starts: readonly number[],
): Float32Array<ArrayBuffer> {
  const out = new Float32Array(narration);
  chapters.forEach((samples, i) => {
    const start = starts[i] ?? 0;
    const end = Math.min(out.length, start + samples.length);
    for (let n = start; n < end; n++) out[n] = (out[n] ?? 0) + (samples[n - start] ?? 0);
  });
  return out;
}
