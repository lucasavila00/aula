import { createHash } from "node:crypto";

import { TRACKS } from "@beff/aula";
import { loadEngine } from "aula-engine";
import { beforeAll, expect, test } from "vitest";

import type { Timing } from "aula-voice";
import {
  bedName,
  type ChapterMixer,
  chapterMixer,
  joinChapters,
  loadMusicBed,
  MUSIC_LIBRARY,
  MUSIC_MIX,
  musicSpans,
  pickBed,
  stemSamples,
} from "../src/music.ts";
import { timeChapter } from "aula-voice";
import type { ScriptCue } from "aula-engine";

beforeAll(async () => {
  await loadEngine();
});

const RATE = MUSIC_LIBRARY.sampleRate;

/** The SHA-256 of the bytes of `x`. */
const hash = (x: Float32Array): string => createHash("sha256").update(new Uint8Array(x.buffer)).digest("hex");

const CUES: ScriptCue[] = [
  {
    text: "One heading.",
    words: ["One", "heading."],
    plain: ["One", "heading."],
    readers: Array.from({ length: 2 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "heading",
    pause: 2,
  },
  {
    text: "First words.",
    words: ["First", "words."],
    plain: ["First", "words."],
    readers: Array.from({ length: 2 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0.5,
  },
  {
    text: "Second words.",
    words: ["Second", "words."],
    plain: ["Second", "words."],
    readers: Array.from({ length: 2 }, () => ({ aula: false, phonon: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0,
  },
];

/** One second of speech for each cue, at the rate of the library. */
const timings: Timing[] = CUES.map(() => ({
  samples: RATE,
  sampleRate: RATE,
  sentences: null,
  words: [
    { text: "a", start: 0, end: 0.5 },
    { text: "b", start: 0.5, end: 1 },
  ],
}));
const narration = timeChapter(CUES, timings);

/** A WAV file of `samples` (mono, 16-bit) at `rate`. */
function wavFile(samples: Int16Array, rate: number, channels: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string): void => {
    for (let i = 0; i < 4; i++) view.setUint8(at + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2 * channels, true);
  view.setUint16(32, 2 * channels, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, s, true));
  return bytes;
}

/** The loop length of the default track. */
const LOOP = MUSIC_LIBRARY.tracks["major-125"].loopSamples;

/** A stem of the default track's length: a slow ramp, so that each sample is different. */
const stem = (offset: number): Int16Array =>
  Int16Array.from({ length: LOOP }, (_, i) => ((i * 7 + offset) % 20_000) - 10_000);

test("the stems of a bed load from their WAV files, with the loop length of their track", () => {
  const samples = stem(0);
  const [file] = pickBed("major-125", "x");
  const name = file?.path ?? "";
  expect(stemSamples(wavFile(samples, RATE, 1), name)).toEqual(samples);
  expect(() => stemSamples(wavFile(samples, 48_000, 1), name)).toThrow("not 24000 samples a second");
  expect(() => stemSamples(wavFile(samples.subarray(1), RATE, 1), name)).toThrow(
    `${String(LOOP - 1)} samples, not ${String(LOOP)}`,
  );
  expect(() => stemSamples(new Uint8Array(10), name)).toThrow("not a WAV file");
  for (const track of TRACKS.filter((t) => t !== "major-125")) {
    const [other] = pickBed(track, "x");
    const otherLoop = MUSIC_LIBRARY.tracks[track].loopSamples;
    expect(otherLoop).not.toBe(LOOP);
    expect(() => stemSamples(wavFile(samples, RATE, 1), other?.path ?? "")).toThrow(
      `${String(LOOP)} samples, not ${String(otherLoop)}`,
    );
  }
  expect(() => stemSamples(wavFile(samples, RATE, 1), "x.wav")).toThrow("no track of the library has it");
});

test("a seed picks one take of each instrument of the track, the same each time", () => {
  for (const track of TRACKS) {
    const { instruments } = MUSIC_LIBRARY.tracks[track];
    const files = pickBed(track, "my-video");
    expect(files).toHaveLength(instruments.length);
    files.forEach((file, i) => expect(instruments[i]?.takes).toContain(file));
    expect(pickBed(track, "my-video")).toEqual(files);
    expect(bedName(track, files)).toMatch(new RegExp(`^${track}: pulse-\\d piano-\\d pad-\\d bass-\\d$`));
  }
  // The tracks have no stem in common, by content or by name.
  const files = TRACKS.flatMap((track) => MUSIC_LIBRARY.tracks[track].instruments.flatMap((i) => i.takes));
  expect(files).toHaveLength(TRACKS.length * 16);
  expect(new Set(files.map((file) => file.sha256)).size).toBe(files.length);
  expect(new Set(files.map((file) => file.path)).size).toBe(files.length);
});

test("the speech of each cue is a span, the first cue is a card, and a wait cuts a span", () => {
  // A wait of 0.5 s in the middle of the second cue, and a clip after the last cue.
  const second = narration.cues[1];
  if (!second) throw new Error("no second cue");
  const at = second.speechStartFrame + RATE / 2;
  const waits = [{ sample: at, samples: RATE / 2 }];
  const clips = [{ at: 10 * RATE, samples: RATE }];
  expect(musicSpans({ narration, waits, clips })).toEqual([
    { start: 0, end: RATE, kind: "card" },
    { start: second.speechStartFrame, end: at, kind: "speech" },
    { start: at + RATE / 2, end: second.speechStartFrame + RATE + RATE / 2, kind: "speech" },
    {
      start: (narration.cues[2]?.speechStartFrame ?? 0) + RATE / 2,
      end: (narration.cues[2]?.endFrame ?? 0) + RATE / 2,
      kind: "speech",
    },
    { start: 10 * RATE, end: 11 * RATE, kind: "speech" },
  ]);
});

test("the music of a chapter is the same bytes on each run, and the last chapter has no tail", () => {
  const stems = MUSIC_LIBRARY.tracks["major-125"].instruments.map((_, i) => stem(i * 1000));
  const timeline = { narration, waits: [], clips: [] };
  const a = loadMusicBed("major-125", stems, MUSIC_MIX).chapter(timeline, 1, 3);
  const b = loadMusicBed("major-125", stems, MUSIC_MIX).chapter(timeline, 1, 3);
  expect(hash(a)).toBe(hash(b));
  expect(a.length).toBe(narration.endFrame + 2 * RATE);
  expect(loadMusicBed("major-125", stems, MUSIC_MIX).chapter(timeline, 2, 3).length).toBe(narration.endFrame);
});

test("the mix of the bed is aula's mix by default, and another mix gives other music", () => {
  const stems = MUSIC_LIBRARY.tracks["major-125"].instruments.map((_, i) => stem(i * 1000));
  const timeline = { narration, waits: [], clips: [] };
  const of = (bed: ReturnType<typeof loadMusicBed>): string => hash(bed.chapter(timeline, 1, 3));
  const aula = of(loadMusicBed("major-125", stems, MUSIC_MIX));
  expect(of(loadMusicBed("major-125", stems, MUSIC_MIX))).toBe(aula);
  // The level of the bed: every sample 6 dB up.
  const level = loadMusicBed("major-125", stems, { ...MUSIC_MIX, levelDb: MUSIC_MIX.levelDb + 6 }).chapter(
    timeline,
    1,
    3,
  );
  const base = loadMusicBed("major-125", stems, MUSIC_MIX).chapter(timeline, 1, 3);
  const at = 3 * RATE;
  expect((level[at] ?? 0) / (base[at] ?? 1)).toBeCloseTo(10 ** (6 / 20), 5);
  // The duck of one instrument, and each time of the duck.
  for (const mix of [
    { ...MUSIC_MIX, ducksDb: { ...MUSIC_MIX.ducksDb, piano: -20 } },
    { ...MUSIC_MIX, holdSeconds: 1 },
    { ...MUSIC_MIX, releaseDelaySeconds: 2 },
    { ...MUSIC_MIX, duckReleaseSeconds: 1 },
  ])
    expect({ mix, music: of(loadMusicBed("major-125", stems, mix)) }).not.toEqual({ mix, music: aula });
  // The card duck and the lead: under the heading, and before the speech after it, when the pause
  // after the heading does not join them.
  const alone = { ...MUSIC_MIX, holdSeconds: 1 };
  for (const mix of [
    { ...alone, cardDuckDb: -1 },
    { ...alone, duckLeadSeconds: 0.25 },
  ])
    expect({ mix, music: of(loadMusicBed("major-125", stems, mix)) }).not.toEqual({
      mix,
      music: of(loadMusicBed("major-125", stems, alone)),
    });
});

test("the heading joins its paragraph, and the music goes up only in a long pause", () => {
  const stems = MUSIC_LIBRARY.tracks["major-125"].instruments.map((_, i) => stem(i * 1000));
  // A pause of 8 s after the second cue: the music is at its full level 6 to 7 s after it.
  const long = timeChapter(
    CUES.map((cue, i) => (i === 1 ? { ...cue, pause: 8 } : cue)),
    timings,
  );
  const a = loadMusicBed("major-125", stems, MUSIC_MIX).chapter({ narration: long, waits: [], clips: [] }, 1, 3);
  const level = (from: number, to: number): number =>
    Math.sqrt(a.subarray(from, to).reduce((sum, x) => sum + x * x, 0) / (to - from));
  const heading = long.cues[0];
  const first = long.cues[1];
  if (!heading || !first) throw new Error("no cues");
  const full = level(first.endFrame + 6 * RATE, first.endFrame + 7 * RATE);
  const speech = level(first.speechStartFrame, first.endFrame);
  expect(speech).toBeLessThan(full / 2);
  // The pause of 2 s after the heading keeps the speech duck: no swell.
  const pause = level(heading.endFrame, first.speechStartFrame);
  expect(pause).toBeLessThan(full / 2);
});

test("the mix of a chapter is its music with each sound at its place", () => {
  const stems = MUSIC_LIBRARY.tracks["major-125"].instruments.map((_, i) => stem(i * 1000));
  const timeline = { narration, waits: [], clips: [] };
  const bed = loadMusicBed("major-125", stems, MUSIC_MIX);
  const music = bed.chapter(timeline, 1, 3);
  using mixer = chapterMixer(bed, timeline, 1, 3, 24_000);
  const sound = new Float32Array(RATE).fill(0.25);
  const out = mixer.mix([{ at: RATE, samples: sound }], 1);
  // With no music: the sounds in silence, at the gain of the mix, and no tail.
  const silent = chapterMixer(null, timeline, 1, 3, 24_000).mix([{ at: 1, samples: new Float32Array([0.5, 1]) }], 1);
  expect(silent.length).toBe(narration.endFrame);
  const gain = silent[2] ?? 0;
  // The gain of the mix is -2 dB (crates/aula-stage/src/mix.rs).
  expect(gain).toBeCloseTo(10 ** (-2 / 20), 6);
  expect([...silent.subarray(0, 4)]).toEqual([0, Math.fround(0.5 * gain), gain, 0]);
  // The music and the sounds at the gain of the mix.
  const atGain = (xs: Float32Array, add?: number | null | undefined): number[] =>
    [...xs].map((x) => Math.fround((add == null ? x : Math.fround(x + add)) * gain));
  expect(out.length).toBe(music.length);
  expect([...out.subarray(0, RATE)]).toEqual(atGain(music.subarray(0, RATE)));
  expect([...out.subarray(RATE, 2 * RATE)]).toEqual(atGain(music.subarray(RATE, 2 * RATE), 0.25));
  expect([...out.subarray(2 * RATE)]).toEqual(atGain(music.subarray(2 * RATE)));
});

test("a video is its chapters one after the other, each tail on the next chapter", () => {
  const out = joinChapters([
    { samples: new Float32Array([1, 1, 1, 0.5]), length: 3 },
    { samples: new Float32Array([0.25, 0.25]), length: 2 },
  ]);
  expect([...out]).toEqual([1, 1, 1, 0.75, 0.25]);
});

test("an error in the scope of a mixer frees its music in the engine", () => {
  const stems = MUSIC_LIBRARY.tracks["major-125"].instruments.map((_, i) => stem(i * 1000));
  const timeline = { narration, waits: [], clips: [] };
  const sound = [{ at: 0, samples: new Float32Array([0.5]) }];
  for (const bed of [loadMusicBed("major-125", stems, MUSIC_MIX), null]) {
    let kept: ChapterMixer | undefined | null;
    expect(() => {
      using mixer = chapterMixer(bed, timeline, 1, 3, 24_000);
      kept = mixer;
      mixer.mix(sound, 1);
      throw new Error("stopped");
    }).toThrow("stopped");
    // The engine has no music for a freed mixer.
    expect(() => kept?.mix(sound, 1)).toThrow('Not a valid "ChapterMix" resource');
  }
});
