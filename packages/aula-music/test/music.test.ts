import { createHash } from "node:crypto";

import { TRACKS, videoRun } from "@beff/aula";
import { expect, test } from "vitest";

import type { Timing } from "aula-voice";
import { type ChapterMixer, chapterMixer, joinChapters, loadMusicBed, pickBed, stemSamples } from "../src/music.ts";
import { timeChapter } from "aula-voice";
import { getEngine, type DrawnTimeline, type Narration, type ScriptCue } from "aula-engine";
import { pageEngine } from "aula-engine/test";

const tested = await pageEngine();
const catalog = getEngine(tested).site.catalog();
const RATE = catalog.sampleRate;
const MIX = catalog.mix;

/** The row of `track` in the catalog. */
function trackOf(track: string) {
  const found = catalog.tracks.find((one) => one.id === track);
  if (found == null) throw new Error(`the catalog has no track ${track}`);
  return found;
}

/** The SHA-256 of the bytes of `x`. */
const hash = (x: Float32Array): string => createHash("sha256").update(new Uint8Array(x.buffer)).digest("hex");

const CUES: ScriptCue[] = [
  {
    text: "One heading.",
    words: ["One", "heading."],
    plain: ["One", "heading."],
    readers: Array.from({ length: 2 }, () => ({ phonemes: false, text: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "heading",
    pause: 2,
  },
  {
    text: "First words.",
    words: ["First", "words."],
    plain: ["First", "words."],
    readers: Array.from({ length: 2 }, () => ({ phonemes: false, text: false })),
    sentences: Uint32Array.of(0),
    sentencePause: 1,
    kind: "paragraph",
    pause: 0.5,
  },
  {
    text: "Second words.",
    words: ["Second", "words."],
    plain: ["Second", "words."],
    readers: Array.from({ length: 2 }, () => ({ phonemes: false, text: false })),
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
  sentences: undefined,
  words: Uint32Array.of(0, RATE / 2),
}));
/** The speech of each cue: a tone of 200 Hz. */
const SPEECHES = CUES.map(() =>
  Float32Array.from({ length: RATE }, (_, n) => 0.1 * Math.sin((2 * Math.PI * 200 * n) / RATE)),
);
const narrationOf = (): Narration => timeChapter(tested, CUES, timings);

/** A WAV file of `samples` (mono, 16-bit) at `rate`: its header as words (the tests run on a
 * little-endian machine), then the samples. */
function wavFile(samples: Int16Array, rate: number): Uint8Array {
  const data = samples.length * 2;
  const head = Uint32Array.of(
    0x4646_4952,
    36 + data,
    0x4556_4157,
    0x2074_6d66,
    16,
    0x1_0001,
    rate,
    rate * 2,
    0x10_0002,
    0x6174_6164,
    data,
  );
  const bytes = new Uint8Array(44 + data);
  bytes.set(new Uint8Array(head.buffer));
  bytes.set(new Uint8Array(samples.buffer, samples.byteOffset, data), 44);
  return bytes;
}

/** The loop length of the default track (crates/aula-stage/src/music.rs). */
const LOOP = 737_280;

/** A stem of the default track's length: a slow ramp, so that each sample is different. */
const stem = (offset: number): Int16Array =>
  Int16Array.from({ length: LOOP }, (_, i) => ((i * 7 + offset) % 20_000) - 10_000);

test("the stems of a bed load from their WAV files, with the loop length of their track", async () => {
  await using _run = await videoRun(await pageEngine());
  // The engine reads the file and checks it (crates/aula-media): this checks the rate and the
  // loop length that each stem gets.
  const samples = stem(0);
  const [file] = pickBed(tested, "major-125", "x").files;
  const name = file?.name ?? "";
  expect(stemSamples(tested, wavFile(samples, RATE), name)).toEqual(samples);
  expect(() => stemSamples(tested, new Uint8Array(10), name)).toThrow(
    `the stem ${name} is not a stem of the music library: not a WAV file`,
  );
  for (const track of TRACKS.filter((t) => t !== "major-125")) {
    const [other] = pickBed(tested, track, "x").files;
    expect(() => stemSamples(tested, wavFile(samples, RATE), other?.name ?? "")).toThrow(
      `${String(LOOP)} samples, not `,
    );
  }
  expect(() => stemSamples(tested, wavFile(samples, RATE), "x.wav")).toThrow("no track of the library has it");
});

test("a seed picks one take of each instrument of the track, the same each time", async () => {
  await using _run = await videoRun(await pageEngine());
  for (const track of TRACKS) {
    const { instruments } = trackOf(track);
    const picked = pickBed(tested, track, "my-video");
    expect(picked.files).toHaveLength(instruments.length);
    picked.files.forEach((file, i) =>
      expect(instruments[i]?.takes.some((take) => take.sha256 === file.sha256)).toBe(true),
    );
    expect(pickBed(tested, track, "my-video")).toEqual(picked);
    expect(picked.name).toMatch(new RegExp(`^${track}: pulse-\\d piano-\\d pad-\\d bass-\\d$`));
  }
  // The tracks have no stem in common, by content or by name.
  const files = TRACKS.flatMap((track) => trackOf(track).instruments.flatMap((i) => i.takes));
  expect(files).toHaveLength(TRACKS.length * 16);
  expect(new Set(files.map((file) => file.sha256)).size).toBe(files.length);
  expect(new Set(files.map((file) => file.name)).size).toBe(files.length);
});

/** The timeline of a chapter drawn on `n` with no wait: each speech in one piece at its place. */
const plain = (n: Narration): DrawnTimeline => ({
  sampleRate: n.sampleRate,
  samples: n.endFrame,
  frames: 0,
  narration: n,
  cues: n.cues.map((c) => {
    const samples = c.endFrame - c.speechStartFrame;
    return { at: c.speechStartFrame, samples, pieces: [{ from: 0, at: c.speechStartFrame, samples }] };
  }),
  clips: [],
  moves: new Uint32Array(),
  width: 854,
  height: 480,
  cardFrame: 0,
  stills: [],
  paragraphs: [],
});

/** `plain(narration)` with one cue: `samples` samples at sample `at`. */
const oneCue = (narration: Narration, at: number, samples: number): DrawnTimeline => ({
  ...plain(narration),
  cues: [{ at, samples, pieces: [{ from: 0, at, samples }] }],
});

test("the music of a chapter is the same bytes on each run, and the last chapter has no tail", async () => {
  await using _run = await videoRun(await pageEngine());
  const narration = narrationOf();
  const stems = trackOf("major-125").instruments.map((_, i) => stem(i * 1000));
  const timeline = plain(narration);
  const a = loadMusicBed(tested, "major-125", stems, MIX).chapter(timeline, SPEECHES, 1, 3);
  const b = loadMusicBed(tested, "major-125", stems, MIX).chapter(timeline, SPEECHES, 1, 3);
  expect(hash(a)).toBe(hash(b));
  expect(a.length).toBe(narration.endFrame + 2 * RATE);
  expect(loadMusicBed(tested, "major-125", stems, MIX).chapter(timeline, SPEECHES, 2, 3).length).toBe(
    narration.endFrame,
  );
});

test("the mix of the bed is aula's mix by default, and another mix gives other music", async () => {
  await using _run = await videoRun(await pageEngine());
  const narration = narrationOf();
  const stems = trackOf("major-125").instruments.map((_, i) => stem(i * 1000));
  const timeline = plain(narration);
  const of = (bed: ReturnType<typeof loadMusicBed>): string => hash(bed.chapter(timeline, SPEECHES, 1, 3));
  const aula = of(loadMusicBed(tested, "major-125", stems, MIX));
  expect(of(loadMusicBed(tested, "major-125", stems, MIX))).toBe(aula);
  // The bed 6 LU nearer to the voice: every sample 6 dB up.
  const level = loadMusicBed(tested, "major-125", stems, { ...MIX, underVoiceLu: MIX.underVoiceLu - 6 }).chapter(
    timeline,
    SPEECHES,
    1,
    3,
  );
  const base = loadMusicBed(tested, "major-125", stems, MIX).chapter(timeline, SPEECHES, 1, 3);
  const at = 3 * RATE;
  expect((level[at] ?? 0) / (base[at] ?? 1)).toBeCloseTo(10 ** (6 / 20), 5);
  // The duck of one instrument, and each time of the duck.
  for (const mix of [
    { ...MIX, ducksDb: { ...MIX.ducksDb, piano: -20 } },
    { ...MIX, holdSeconds: 1 },
    { ...MIX, releaseDelaySeconds: 2 },
    { ...MIX, duckReleaseSeconds: 1 },
  ])
    expect({ mix, music: of(loadMusicBed(tested, "major-125", stems, mix)) }).not.toEqual({ mix, music: aula });
  // The card duck and the lead: under the heading, and before the speech after it, when the pause
  // after the heading does not join them.
  const alone = { ...MIX, holdSeconds: 1 };
  for (const mix of [
    { ...alone, cardDuckDb: -1 },
    { ...alone, duckLeadSeconds: 0.25 },
  ])
    expect({ mix, music: of(loadMusicBed(tested, "major-125", stems, mix)) }).not.toEqual({
      mix,
      music: of(loadMusicBed(tested, "major-125", stems, alone)),
    });
});

test("the heading joins its paragraph, and the music goes up only in a long pause", async () => {
  await using _run = await videoRun(await pageEngine());
  const stems = trackOf("major-125").instruments.map((_, i) => stem(i * 1000));
  // A pause of 8 s after the second cue: the music is at its full level 6 to 7 s after it.
  const long = timeChapter(
    tested,
    CUES.map((cue, i) => (i === 1 ? { ...cue, pause: 8 } : cue)),
    timings,
  );
  const a = loadMusicBed(tested, "major-125", stems, MIX).chapter(plain(long), SPEECHES, 1, 3);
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

test("the mix of a chapter is its music with each sound at its place", async () => {
  await using _run = await videoRun(await pageEngine());
  const narration = narrationOf();
  const stems = trackOf("major-125").instruments.map((_, i) => stem(i * 1000));
  const timeline = oneCue(narration, RATE, RATE);
  const bed = loadMusicBed(tested, "major-125", stems, MIX);
  const sound = new Float32Array(RATE).fill(0.25);
  const music = bed.chapter(timeline, [sound], 1, 3);
  using mixer = chapterMixer(tested, bed, timeline, [sound], 1, 3, 24_000);
  const out = mixer.mix([sound], 1);
  // With no music: the sounds in silence, at the gain of the mix, and no tail.
  const two = [new Float32Array([0.5, 1])];
  const silent = chapterMixer(tested, null, oneCue(narration, 1, 2), two, 1, 3, 24_000).mix(two, 1);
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

test("a video is its chapters one after the other, each tail on the next chapter", async () => {
  await using _run = await videoRun(await pageEngine());
  const out = joinChapters(tested, [
    { samples: new Float32Array([1, 1, 1, 0.5]), length: 3 },
    { samples: new Float32Array([0.25, 0.25]), length: 2 },
  ]);
  expect([...out]).toEqual([1, 1, 1, 0.75, 0.25]);
});

test("an error in the scope of a mixer frees its music in the engine", async () => {
  await using _run = await videoRun(await pageEngine());
  const narration = narrationOf();
  const stems = trackOf("major-125").instruments.map((_, i) => stem(i * 1000));
  const timeline = oneCue(narration, 0, 1);
  const sound = [new Float32Array([0.5])];
  for (const bed of [loadMusicBed(tested, "major-125", stems, MIX), null]) {
    let kept: ChapterMixer | undefined | null;
    expect(() => {
      using mixer = chapterMixer(tested, bed, timeline, sound, 1, 3, 24_000);
      kept = mixer;
      mixer.mix(sound, 1);
      throw new Error("stopped");
    }).toThrow("stopped");
    // The engine has no music for a freed mixer.
    expect(() => kept?.mix(sound, 1)).toThrow('Not a valid "ChapterMix" resource');
  }
});
