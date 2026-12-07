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
  instruments: [],
};

/** The URL of a stem file of the release. */
export const musicUrl = (file: StemFile): string => `${MUSIC_URL}/${file.path}`;

/** What the music of a project is: off, or on with the seed that picks the bed. */
export type MusicSetting = false | { readonly seed: string };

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
      if (count !== MUSIC_LIBRARY.loopSamples) fail(`${String(count)} samples, not ${String(MUSIC_LIBRARY.loopSamples)}`);
      const out = new Int16Array(count);
      for (let i = 0; i < count; i++) out[i] = view.getInt16(body + i * 2, true);
      return out;
    }
    at = body + size + (size % 2);
  }
  return fail("no data");
}

/** A bed, loaded in the engine: the music of each chapter. */
export interface MusicBed {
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
export function loadMusicBed(stems: readonly Int16Array[]): MusicBed {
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
