import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { type ChildProcess, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { AulaChapter, AulaVideo, m, paragraph, say, show, AulaThumbnail, videoRun } from "@beff/aula";
import {
  getEngine,
  AulaError,
  settled,
  type TexCapability,
  type AssetsCapability,
  type RunStorageCapability,
  type PinnedFile,
} from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import { type Speech, type Narrator, type NarratorCapability } from "aula-voice";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  DrawCapability,
  EnvCapability,
  FfmpegCapability,
  RepositoryModulesCapability,
  ThreadCapability,
} from "../src/capabilities.ts";
import type { FsCapability } from "aula-voice/node";
import { stillClock } from "./fixtures/clock.ts";
import { collectingLog, fakeNarrator, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { exportVideo } from "../src/commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { missingGlyph } from "./fixtures/rules.ts";
import { ffmpeg } from "../src/media.ts";
import { fixtureVideo } from "./repository-video.ts";
import { run } from "../src/process.ts";
import { testDrawing, testFfmpeg } from "./fixtures/drawing.ts";
import { threads } from "./fixtures/test-pool.ts";
import { exportFormat, run as runCommand } from "../src/run.ts";
import { EN, lazy, resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "@beff/aula/node";
import { nodeModules } from "../src/node-modules.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

const RATE = 24_000;

/** The default format of `aula export`: 1280×720 at 60 fps. */
const VIDEO = { width: 1280, height: 720, fps: 60 };
/** A small format for the tests that assert the audio or the clips of the picture, not its size:
 * the export draws every frame at the width and height given. */
const SMALL = { width: 640, height: 360, fps: 10 };

/** The format of the `--resolution` and `--fps` options `values`. */
const formatOf = (values: [string, number][]) => exportFormat(tested, new Map(values));

/** A narrator that speaks each word in 0.3 seconds (7200 samples at 24 kHz): sample `i` of a cue
 * is `signal(i)`. */
function narratorOf(signal: (i: number) => number): { speak: Narrator["speak"]; narrator: Narrator } {
  const speak = (words: readonly string[]): Promise<Speech> => {
    const samples = Float32Array.from({ length: words.length * 7200 }, (_, i) => signal(i));
    const times = Uint32Array.from({ length: words.length }, (_, i) => i * 7200);
    return Promise.resolve({ samples, sampleRate: RATE, sentences: undefined, words: times });
  };
  const narrator: Narrator = {
    speak,
    time: async (given) => {
      const { samples, sampleRate, words } = await speak(given);
      return { samples: samples.length, sampleRate, words, sentences: undefined };
    },
    tryTime: async (given) => {
      const { samples, sampleRate, words } = await speak(given);
      return { tag: "timing", val: { samples: samples.length, sampleRate, words, sentences: undefined } };
    },
    // The check that export runs first (ADR 10) times the cues on the predicted clock.
    predict: async (given) => {
      const { samples, sampleRate, words } = await speak(given);
      return { tag: "timing", val: { samples: samples.length, sampleRate, words, sentences: undefined } };
    },
  };
  return { speak, narrator };
}

/** An export with no host makes no request. */
const noHttp = (url: string): Promise<Response> => Promise.reject(new Error(`a request to ${url}`));

/** A narrator that speaks as a quiet tone. */
const { speak, narrator } = narratorOf((i) => 0.1 * Math.sin(i / 10));

/** The test signal of the audio: tones at 220 Hz, 1.5, 5, 9 and 11 kHz, each at 0.1, that rise
 * and fall every 60 ms (1440 samples: a sound start as often as in speech). Each word of 7200
 * samples is 5 of them, so a cue ends on silence. */
const TONES = [220, 1500, 5000, 9000, 11_000];
const tones = (i: number): number =>
  Math.sin((Math.PI * i) / 1440) ** 2 * TONES.reduce((sum, f) => sum + 0.1 * Math.sin((2 * Math.PI * f * i) / RATE), 0);

const chapter = AulaChapter({
  id: "one-square",
  heading: say`One square`,
  metaphor: "a tile",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`A square comes in from the left, and it stays in the middle of the frame.`,
    show`the square comes in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 2 })));
    }),
  ],
});
const project = await resolvedVideo(
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "export",
    music: false,
    title: say`Export`,
    theme,
    chapters: [lazy(chapter)],
  }),
);

test("the export format: the default is 1280x720 at 60 fps; --resolution gives the height (the width is the height × 16 / 9)", async () => {
  await using _opened = await videoRun(await nodeEngine());
  expect(formatOf([])).toEqual(VIDEO);
  expect(formatOf([["--resolution", 720]])).toEqual({ width: 1280, height: 720, fps: 60 });
  expect(formatOf([["--resolution", 1080]])).toEqual({ width: 1920, height: 1080, fps: 60 });
  expect(formatOf([["--resolution", 1440]])).toEqual({ width: 2560, height: 1440, fps: 60 });
  expect(formatOf([["--resolution", 2160]])).toEqual({ width: 3840, height: 2160, fps: 60 });
  expect(formatOf([["--fps", 30]])).toEqual({ width: 1280, height: 720, fps: 30 });
  expect(
    formatOf([
      ["--resolution", 2160],
      ["--fps", 30],
    ]),
  ).toEqual({
    width: 3840,
    height: 2160,
    fps: 30,
  });
});

/** The milliseconds of an SRT time stamp (`00:00:01,250`). */
function milliseconds(stamp: string): number {
  const [hours = 0, minutes = 0, seconds = 0, ms = 0] = stamp.split(/[:,]/).map(Number);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms;
}

/** The cues of an SRT text: start and end in milliseconds, and the text. */
function cues(srt: string): { start: number; end: number; text: string }[] {
  return srt
    .replace(/\r/g, "")
    .trim()
    .split(/\n\n+/)
    .map((block) => {
      const [, times = "", ...text] = block.split("\n");
      const [start = "", end = ""] = times.split(" --> ");
      return { start: milliseconds(start), end: milliseconds(end), text: text.join("\n") };
    });
}

/** The streams of `file`, as ffprobe reports them. */
async function streams(capabilities: Capabilities<SpawnCapability>, file: string): Promise<unknown> {
  const entries = "stream=codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels";
  const probe = await run(
    capabilities,
    "ffprobe",
    ["-v", "error", "-of", "json", "-show_entries", `${entries}:stream_tags=language:stream_disposition=default`, file],
    {},
  );
  return JSON.parse(probe?.stdout ?? "");
}

/** The subtitle track of `file`, read back as SRT text. */
async function track(capabilities: Capabilities<SpawnCapability>, file: string): Promise<string> {
  const read = await run(capabilities, "ffmpeg", ["-v", "error", "-i", file, "-map", "0:s:0", "-f", "srt", "-"], {});
  return read?.stdout ?? "";
}

/** The resampler of the export, in ffmpeg (swresample). */
const resample = (rate: number): string => `aresample=${String(rate)}:filter_size=256:phase_shift=10:cutoff=0.99`;

/** The audio track of `file`, decoded and resampled to `rate`, as float samples (through the
 * file `raw`). */
async function decoded(
  capabilities: Capabilities<FfmpegCapability | FsCapability>,
  file: string,
  rate: number,
  raw: string,
): Promise<Float32Array> {
  await ffmpeg(capabilities, ["-i", file, "-map", "0:a:0", "-af", resample(rate), "-ac", "1", "-f", "f32le", raw]);
  const bytes = await capabilities.fs.readFile(raw);
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

/** The level of the tone at `frequency` Hz in `samples` (at `rate`), from `from` for `length`
 * samples: its amplitude. */
function level(samples: ArrayLike<number>, rate: number, frequency: number, from: number, length: number): number {
  let re = 0;
  let im = 0;
  for (let i = 0; i < length; i++) {
    const x = samples[from + i] ?? 0;
    const phase = (2 * Math.PI * frequency * i) / rate;
    re += x * Math.cos(phase);
    im += x * Math.sin(phase);
  }
  return (2 / length) * Math.hypot(re, im);
}

const decibels = (ratio: number): number => 20 * Math.log10(ratio);

/** The samples of a mono WAV file: 16-bit PCM (format 1) or 32-bit float (format 3). */
function samplesOf(bytes: Uint8Array): Float32Array {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const float = data.getUint16(20, true) === 3;
  let at = 12;
  while (at + 8 <= bytes.length && String.fromCharCode(...bytes.subarray(at, at + 4)) !== "data") {
    at += 8 + data.getUint32(at + 4, true);
  }
  const size = float ? 4 : 2;
  const count = Math.floor(data.getUint32(at + 4, true) / size);
  return Float32Array.from({ length: count }, (_, i) =>
    float ? data.getFloat32(at + 8 + i * 4, true) : data.getInt16(at + 8 + i * 2, true) / 32767,
  );
}

/** Where `reference` starts in `audio`: the shift within 10 ms of the start that gives the least
 * difference. */
function startOf(audio: Float32Array, reference: Float32Array): number {
  let best = 0;
  let least = Infinity;
  for (let at = 0; at <= 240; at++) {
    let sum = 0;
    for (let i = 0; i < reference.length; i += 7) sum += ((audio[at + i] ?? 0) - (reference[i] ?? 0)) ** 2;
    if (sum < least) [best, least] = [at, sum];
  }
  return best;
}

/** The subtitle stream that export writes: `mov_text`, in the narration language, on by default. */
const SUBTITLES = {
  codec_type: "subtitle",
  codec_name: "mov_text",
  tags: { language: "eng" },
  disposition: { default: 1 },
};

/** True when ffmpeg and ffprobe are on the PATH. */
const media = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"]).error == null);

// Outside CI it skips when ffmpeg or ffprobe is missing. In CI it always runs: the workflow
// installs them, and a missing ffmpeg fails the test with "ffmpeg is not on the PATH".
/** An input of ffmpeg that fails before its first frame, when ffmpeg already waits for it on its
 * stdin: a SIGTERM alone does not stop ffmpeg there. */
const failingFrames = async (): Promise<void> => {
  await delay(200);
  throw new Error("the frame cannot be drawn");
};

/** A sound at 24 kHz for the resamplers, made as the narrator makes the sound of a cue: silent
 * margins of 150 ms and 200 ms around white noise (the whole band, the hardest input for a
 * resampler) from a fixed generator, at a level of speech, faded in and out over 10 ms. */
function cueSound(seconds: number): Float32Array {
  let state = 12_345;
  const lead = 0.15 * RATE;
  const length = Math.round(seconds * RATE);
  const fade = 240;
  const sound = new Float32Array(lead + length + 0.2 * RATE);
  for (let i = 0; i < length; i++) {
    state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
    sound[lead + i] = 0.3 * (state / 2 ** 30 - 1) * Math.min(1, i / fade, (length - 1 - i) / fade);
  }
  return sound;
}

test.skipIf(!media && process.env["CI"] == null)(
  "the mixer resamples as the export does: at 48 kHz and 44.1 kHz, the mix is the export's resample of the 24 kHz mix",
  { timeout: 60_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    const capabilities = Capabilities.create<FfmpegCapability>({ ffmpeg: testFfmpeg });
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "aula-resample-"));
    const sound = cueSound(2);
    const length = sound.length + RATE;
    const at = RATE / 2;
    const mixOf = (rate: number): Float32Array => {
      const pieces = [{ from: 0, at, samples: sound.length }];
      const timeline = {
        sampleRate: RATE,
        samples: length,
        frames: 0,
        narration: { sampleRate: RATE, endFrame: length, cues: [] },
        cues: [{ at, samples: sound.length, pieces }],
        clips: [],
        moves: new Uint32Array(),
        width: 854,
        height: 480,
        cardFrame: 0,
        stills: [],
        paragraphs: [],
      };
      using mixer = getEngine(tested).music.ChapterMix.silent(timeline, rate);
      return mixer.mix([sound], 1);
    };
    const base = mixOf(RATE);
    const input = path.join(dir, "mix.f32");
    await fs.writeFile(input, new Uint8Array(base.buffer, base.byteOffset, base.byteLength));
    for (const rate of [48_000, 44_100]) {
      const output = path.join(dir, `${String(rate)}.f32`);
      await ffmpeg(capabilities, [
        "-f",
        "f32le",
        "-ar",
        String(RATE),
        "-ac",
        "1",
        "-i",
        input,
        "-af",
        resample(rate),
        "-f",
        "f32le",
        output,
      ]);
      const bytes = await fs.readFile(output);
      const reference = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      const ours = mixOf(rate);
      // The same samples, to the rounding of a sum of floats in another order: measured 138 dB
      // (48 kHz) and 136 dB (44.1 kHz) under the signal, and a largest difference of 1.2e-7
      // and 1.5e-7.
      expect(ours.length).toBe(reference.length);
      let signal = 0;
      let error = 0;
      let peak = 0;
      for (const [i, value] of ours.entries()) {
        const want = reference[i] ?? 0;
        signal += want * want;
        error += (value - want) ** 2;
        peak = Math.max(peak, Math.abs(value - want));
      }
      expect(decibels(Math.sqrt(signal / error))).toBeGreaterThan(125);
      expect(peak).toBeLessThan(1e-6);
    }
    await fs.rm(dir, { recursive: true });
  },
);

/** `spawn` with an empty PATH: no program is on it. */
const noPath = (command: string, args: readonly string[], options: SpawnOptions): ChildProcess =>
  spawn(command, args, { ...options, env: { PATH: "" } });

test("a missing ffmpeg is the same AulaError with and without frames", async () => {
  await using _opened = await videoRun(await nodeEngine());
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- run() calls spawn as (command, args, options)
  const empty = Capabilities.create<SpawnCapability>({ spawn: noPath as typeof spawn });
  const plain = await run(empty, "ffmpeg", ["-version"], {});
  const fed = await run(empty, "ffmpeg", ["-version"], { feed: async () => undefined });
  for (const ran of [plain, fed]) {
    const outcome = await settled(ffmpeg(Capabilities.create<FfmpegCapability>({ ffmpeg: async () => ran }), []));
    const left = outcome._tag === "Left" ? outcome.left : null;
    expect(left).toBeInstanceOf(AulaError);
    expect(left).toMatchObject({ message: "ffmpeg is not on the PATH", hint: "install ffmpeg" });
  }
});

test.skipIf(!media && process.env["CI"] == null)(
  "when the input of ffmpeg throws, its error comes out and ffmpeg stops",
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    const children: ChildProcess[] = [];
    const recording = (command: string, args: readonly string[], options: SpawnOptions): ChildProcess => {
      const child = spawn(command, args, options);
      children.push(child);
      return child;
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- run() calls spawn as (command, args, options)
    const capabilities = Capabilities.create<SpawnCapability>({ spawn: recording as typeof spawn });
    // ffmpeg reads raw frames from its stdin: without the input's end, it waits.
    const args = ["-f", "rawvideo", "-pix_fmt", "rgba", "-s", "2x2", "-i", "-", "-f", "null", "-"];
    await expect(run(capabilities, "ffmpeg", args, { feed: failingFrames })).rejects.toThrow(
      "the frame cannot be drawn",
    );
    const [child] = children;
    if (child == null) throw new Error("ffmpeg did not start");
    expect(child.pid).toBeTypeOf("number");
    // The SIGTERM is sent; ffmpeg can catch it and exit with its own code.
    expect(child.killed).toBe(true);
    if (child.exitCode == null && child.signalCode == null) await once(child, "exit");
    expect(child.exitCode != null || child.signalCode != null).toBe(true);
  },
);

test.skipIf(!media && process.env["CI"] == null)(
  "export --captions track writes an H.264 and AAC-LC MP4 at 1280x720 and 60 fps, as long as the narration, with the captions as a track",
  { timeout: 120_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-test-"));
    const temp = tempFolder.path;
    const out: string[] = [];
    // The narrator speaks the test signal. The test keeps the narration file that the engine
    // writes for ffmpeg: the samples of the engine's mix.
    let mixed: Uint8Array | undefined | null;
    const writeFile = async (...args: Parameters<typeof fs.writeFile>): Promise<void> => {
      const [file, data] = args;
      if (typeof file === "string" && file.endsWith("narration.wav") && data instanceof Uint8Array) {
        mixed = data.slice();
      }
      await fs.writeFile(...args);
    };
    const base = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | DrawCapability
      | EnvCapability
      | FfmpegCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | SpawnCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      draw: testDrawing,
      env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: { ...testFs, writeFile },
      repositoryModules: nodeModules,
      http: noHttp,
      log: collectingLog(out, out),
      ffmpeg: testFfmpeg,
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<NarratorCapability | RunStorageCapability | ThreadCapability>({
        narrator: oneNarrator(narratorOf(tones).narrator),
        ...threads(),
      }),
    );
    // The command line: `aula export out/export.mp4 --captions track`.
    const ok = await runCommand(
      capabilities,
      temp,
      temp,
      "export",
      project,
      ["out/export.mp4"],
      new Set(),
      new Map([["--captions", "track"]]),
    );
    expect(ok).toBe(true);
    const file = path.join(temp, "out", "export.mp4");
    const info = await streams(capabilities, file);
    expect(info).toHaveProperty("streams.length", 3);
    expect(info).toMatchObject({
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1280, height: 720, r_frame_rate: "60/1", pix_fmt: "yuv420p" },
        { codec_type: "audio", codec_name: "aac", profile: "LC", sample_rate: "48000", channels: 1 },
        SUBTITLES,
      ],
    });
    // The audio keeps the samples of the narrator: decoded and resampled to 24 kHz, the difference
    // is at least 42 dB below the signal (AAC at 24 kHz and 128 kb/s from 16-bit samples gives
    // 35 dB, AAC-LC at 48 kHz and 256 kb/s gives 48 dB), and the tone at 11 kHz keeps its level
    // within 1 dB.
    const reference = samplesOf(mixed ?? new Uint8Array());
    expect(reference.length).toBeGreaterThan(RATE);
    const audio = await decoded(capabilities, file, RATE, path.join(temp, "decoded.f32"));
    const at = startOf(audio, reference);
    let error = 0;
    let power = 0;
    reference.forEach((x, i) => {
      error += ((audio[at + i] ?? 0) - x) ** 2;
      power += x ** 2;
    });
    expect(10 * Math.log10(power / error)).toBeGreaterThanOrEqual(42);
    const top = level(audio, RATE, 11_000, at, reference.length);
    expect(Math.abs(decibels(top / level(reference, RATE, 11_000, 0, reference.length)))).toBeLessThanOrEqual(1);
    // The result line names the MP4 file and its length; the sync check passed.
    expect(out.some((line) => line.startsWith(`${file}: `))).toBe(true);
    // The MP4 and nothing else: the captions are its track, in order, with the narration's text.
    expect(out.some((line) => line.startsWith(`${file}: `))).toBe(true);
    expect(await fs.readdir(path.join(temp, "out"))).toEqual(["export.mp4"]);
    const inTrack = cues(await track(capabilities, file));
    expect(inTrack.length).toBeGreaterThan(1);
    inTrack.forEach((cue, i) => {
      expect(cue.end).toBeGreaterThan(cue.start);
      expect(cue.start).toBeGreaterThanOrEqual(inTrack[i - 1]?.end ?? 0);
    });
    expect(inTrack.map((cue) => cue.text).join(" ")).toContain("A square comes in from the left");
  },
);

/** A project of one word of narration, for the caption and notice cases below. */
const shortChapter = AulaChapter({
  id: "one-word",
  heading: say`One`,
  metaphor: "a tile",
  camera: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Go.`,
    show`the square comes in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 2 })));
    }),
  ],
});
const shortVideo = AulaVideo({
  thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
  id: "export-short",
  music: false,
  title: say`Export`,
  theme,
  chapters: [lazy(shortChapter)],
});
const shortProject = await resolvedVideo(shortVideo);
/** For the non-commercial voice `phonon/noa`, whose language is es. */
const shortSpanish = await resolvedVideo(shortVideo, { ...EN, language: "es" });

/** A project of the title card alone, for the resolution cases below: they assert only the size
 * and rate ffprobe reports (and the length line), so encoding the longer video at 3840x2160
 * would only multiply the frames. */
const titleProject = await resolvedVideo(
  AulaVideo({
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
    id: "export-title",
    music: false,
    title: say`Go.`,
    theme,
    chapters: [],
  }),
);

test.skipIf(!media && process.env["CI"] == null)(
  "export --resolution and --fps: the file has the size and the rate asked for, as ffprobe reports them",
  { timeout: 240_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-format-test-"));
    const temp = tempFolder.path;
    const out: string[] = [];
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | DrawCapability
      | EnvCapability
      | FfmpegCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | NarratorCapability
      | ThreadCapability
      | SpawnCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      draw: testDrawing,
      env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: testFs,
      repositoryModules: nodeModules,
      http: noHttp,
      log: collectingLog(out, out),
      ffmpeg: testFfmpeg,
      spawn,
      narrator: oneNarrator(narrator),
      ...threads(),
    });
    // The options as `parseArgs` gives them (numbers), and the video stream ffprobe must report.
    // The default (no option) is already exported and checked at 1280x720 and 60 fps by the
    // captions tests below.
    const cases: { values: Map<string, number | string>; width: number; height: number; rate: string }[] = [
      { values: new Map([["--resolution", 1080]]), width: 1920, height: 1080, rate: "60/1" },
      {
        values: new Map([
          ["--resolution", 1440],
          ["--fps", 30],
        ]),
        width: 2560,
        height: 1440,
        rate: "30/1",
      },
      {
        values: new Map([
          ["--resolution", 2160],
          ["--fps", 30],
        ]),
        width: 3840,
        height: 2160,
        rate: "30/1",
      },
    ];
    for (const each of cases) {
      const name = `export-${String(each.height)}-${each.rate}.mp4`;
      const ok = await runCommand(
        capabilities,
        temp,
        temp,
        "export",
        titleProject,
        [path.join("out", name)],
        new Set(),
        each.values,
      );
      expect(ok).toBe(true);
      const file = path.join(temp, "out", name);
      const info = await streams(capabilities, file);
      expect(info).toMatchObject({
        streams: [
          {
            codec_type: "video",
            codec_name: "h264",
            width: each.width,
            height: each.height,
            r_frame_rate: each.rate,
            pix_fmt: "yuv420p",
          },
          { codec_type: "audio", codec_name: "aac", sample_rate: "48000", channels: 1 },
          SUBTITLES,
        ],
      });
      // The default captions are a subtitle track in the MP4.
      expect(info).toHaveProperty("streams.length", 3);
      // The result line names the MP4 file and its length.
      expect(out.some((line) => line.startsWith(`${file}: `))).toBe(true);
    }
  },
);

/** The pixels of the rows `from` to `to` of two grey 1280-wide frames that differ by more than 40. */
function changed(x: Uint8Array | null | undefined, y: Uint8Array | null | undefined, from: number, to: number): number {
  let count = 0;
  for (let i = from * 1280; i < to * 1280; i++) if (Math.abs((x?.[i] ?? 0) - (y?.[i] ?? 0)) > 40) count += 1;
  return count;
}

/** The grey pixels (one byte each) of the frame of `file` at second `at`. */
async function greyFrame(
  capabilities: Capabilities<FfmpegCapability | FsCapability>,
  file: string,
  at: number,
): Promise<Uint8Array> {
  const raw = `${file}.grey`;
  await ffmpeg(capabilities, [
    "-ss",
    at.toFixed(3),
    "-i",
    file,
    "-frames:v",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "gray",
    raw,
  ]);
  return capabilities.fs.readFile(raw);
}

test.skipIf(!media && process.env["CI"] == null)(
  "export --captions: track (the default) writes a clean picture and a subtitle track in the MP4, picture draws them in the caption band, srt writes the SRT file next to the MP4, off writes none",
  { timeout: 240_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-captions-test-"));
    const temp = tempFolder.path;
    const capabilities = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | DrawCapability
      | EnvCapability
      | FfmpegCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | NarratorCapability
      | ThreadCapability
      | SpawnCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      draw: testDrawing,
      env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: testFs,
      repositoryModules: nodeModules,
      http: noHttp,
      log: collectingLog([], []),
      ffmpeg: testFfmpeg,
      spawn,
      narrator: oneNarrator(narrator),
      ...threads(),
    });
    const exported = async (mode: "picture" | "srt" | "off" | "default"): Promise<string> => {
      const file = path.join(temp, mode, "video.mp4");
      const values: Map<string, number | string> = mode === "default" ? new Map() : new Map([["--captions", mode]]);
      expect(await runCommand(capabilities, temp, temp, "export", shortProject, [file], new Set(), values)).toBe(true);
      return file;
    };
    const defaulted = await exported("default");
    const drawn = await exported("picture");
    const clean = await exported("srt");
    const off = await exported("off");
    // track (the default): a mov_text subtitle track in the language of the video, on by
    // default, and the MP4 alone.
    const defaultInfo = await streams(capabilities, defaulted);
    expect(defaultInfo).toMatchObject({
      streams: [{ codec_type: "video" }, { codec_type: "audio" }, SUBTITLES],
    });
    expect(defaultInfo).toHaveProperty("streams.length", 3);
    expect(await fs.readdir(path.join(temp, "default"))).toEqual(["video.mp4"]);
    expect(await track(capabilities, defaulted)).toContain("Go.");
    // picture and off: the MP4 alone, with a video and an audio stream and no subtitle track.
    // srt: a clean picture, and the SRT file next to the MP4, with its name.
    expect(await streams(capabilities, drawn)).toHaveProperty("streams.length", 2);
    expect(await streams(capabilities, clean)).toHaveProperty("streams.length", 2);
    expect(await streams(capabilities, off)).toHaveProperty("streams.length", 2);
    expect(await fs.readdir(path.join(temp, "picture"))).toEqual(["video.mp4"]);
    expect(await fs.readdir(path.join(temp, "off"))).toEqual(["video.mp4"]);
    expect((await fs.readdir(path.join(temp, "srt"))).toSorted()).toEqual(["video.mp4", "video.srt"]);
    const text = await fs.readFile(path.join(temp, "srt", "video.srt"), "utf8");
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text).toMatch(/^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\nGo\.\n/m);
    // The middle of the first caption: the drawn picture differs from the clean ones only in
    // the caption band (the bottom quarter), around its middle; off and the default track are
    // the clean picture.
    const [first] = cues(text);
    const at = ((first?.start ?? 0) + (first?.end ?? 0)) / 2000;
    const [a, b, c, d] = await Promise.all(
      [drawn, clean, off, defaulted].map((file) => greyFrame(capabilities, file, at)),
    );
    expect(changed(a, b, 0, 540)).toBe(0);
    expect(changed(b, c, 0, 720)).toBe(0);
    // The default track has no caption pixels in the picture.
    expect(changed(d, c, 0, 720)).toBe(0);
    // The glyphs of "Go." at the medium size, 18 pixels of a picture 860 high: more than 500
    // pixels at 18 of 480, so more than 500 × (480 / 860)² of the smaller text.
    expect(changed(a, d, 540, 720)).toBeGreaterThan(500 * (480 / 860) ** 2);
  },
);

const near = (a: number | undefined | null, b: number): boolean => Math.abs((a ?? 999) - b) <= 12;

/** A video with the embed items of fixtures/embed-clip and a short say between two clips. */
const EMBED_ITEMS = fileURLToPath(new URL("fixtures/embed-items", import.meta.url));

/** The seconds (every quarter) where the pixel of the frame of `file` at the centre of row `y`
 * (the centre of the frame by default) is the green of the pictures of `fixtures/embed-clip`
 * (RGB 45, 106, 79, within the rounding of the encoder). */
async function greenSeconds(
  capabilities: Capabilities<FfmpegCapability | FsCapability>,
  file: string,
  x: number,
  y: number,
): Promise<number[]> {
  const pixels = `${file}.rgb`;
  const args = [
    "-v",
    "error",
    "-i",
    file,
    "-vf",
    `fps=4,format=rgb24,crop=1:1:${String(x)}:${String(y)}`,
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
  ];
  await ffmpeg(capabilities, [...args.slice(2), pixels]);
  const bytes = await capabilities.fs.readFile(pixels);
  const seconds: number[] = [];
  for (let at = 0; at * 3 < bytes.length; at++) {
    if (near(bytes[at * 3], 45) && near(bytes[at * 3 + 1], 106) && near(bytes[at * 3 + 2], 79)) seconds.push(at / 4);
  }
  return seconds;
}

test.skipIf(!media && process.env["CI"] == null)(
  "export lays the clips of the embed rows over the picture and into the audio",
  { timeout: 240_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-embed-test-"));
    const temp = tempFolder.path;
    const out: string[] = [];
    const base = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | DrawCapability
      | EnvCapability
      | FfmpegCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | SpawnCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: testFs,
      repositoryModules: nodeModules,
      http: noHttp,
      log: collectingLog(out, out),
      draw: testDrawing,
      ffmpeg: testFfmpeg,
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<NarratorCapability | RunStorageCapability | ThreadCapability>({
        narrator: oneNarrator(narrator),
        ...threads(),
      }),
    );
    // The embed rows of fixtures/embed-clip, with short says and no animation.
    const loaded = await fixtureVideo(capabilities, ROOT, EMBED_ITEMS);
    const file = path.join(temp, "out", "embed.mp4");
    expect(await exportVideo(capabilities, ROOT, ROOT, loaded.video, file, SMALL, "picture", loaded.host)).toBe(true);
    // With the captions in the picture, export writes the MP4 and nothing else.
    expect(await fs.readdir(path.join(temp, "out"))).toEqual(["embed.mp4"]);
    expect(out.some((line) => line.startsWith(`${file}: `))).toBe(true);
    // The video is encoded again with the clips, and the captions are drawn over them: no track.
    expect(await streams(capabilities, file)).toMatchObject({
      streams: [
        { codec_type: "video", codec_name: "h264", width: SMALL.width, height: SMALL.height },
        { codec_type: "audio", codec_name: "aac", sample_rate: "48000", channels: 1 },
      ],
    });
    expect(await streams(capabilities, file)).toHaveProperty("streams.length", 2);
    // Two sounds with a picture of their own: each covers 1.2 s and more, so at least 4 quarters.
    expect((await greenSeconds(capabilities, file, SMALL.width / 2, SMALL.height / 2)).length).toBeGreaterThanOrEqual(
      8,
    );
  },
);

test.skipIf(!media && process.env["CI"] == null)(
  "export with a non-commercial voice: the voice notice is in the frames, the log, the comment and copyright tags; with aula/dora-es it is gone, also with picture.notice: false",
  { timeout: 240_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-voice-notice-test-"));
    const temp = tempFolder.path;
    const out: string[] = [];
    const taggerData = new URL("../../../crates/aula-voice-g2p/data/", import.meta.url);
    const base = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | DrawCapability
      | EnvCapability
      | FfmpegCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | SpawnCapability
      | TexCapability
    >({
      ...tested,
      assets: {
        ...tested.assets,
        hosted: (file: PinnedFile) =>
          fs
            .readFile(new URL(file.name.replace(/-[0-9a-f]{8}(?=\.)/, ""), taggerData))
            .then((bytes) => ({ _tag: "Right" as const, right: bytes })),
      },
      clock: stillClock,
      env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: testFs,
      repositoryModules: nodeModules,
      http: noHttp,
      log: collectingLog(out, out),
      draw: testDrawing,
      ffmpeg: testFfmpeg,
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<NarratorCapability | RunStorageCapability | ThreadCapability>({
        narrator: oneNarrator(fakeNarrator(600)),
        ...threads(),
      }),
    );
    // The video has no notice of its own: the voice notice still shows.
    expect(shortSpanish.theme.picture.notice).toBe(false);
    const notice = getEngine(tested).site.runNotice("phonon/noa", undefined);
    if (notice == null) throw new Error("phonon/noa has no notice");
    expect(notice).toContain("Phonon 40M");
    const noticed = path.join(temp, "noticed.mp4");
    expect(
      await exportVideo(capabilities, ROOT, ROOT, shortSpanish, noticed, VIDEO, "track", undefined, "phonon/noa"),
    ).toBe(true);
    expect(out).toContain(notice);
    const beforePlain = out.length;
    const plain = path.join(temp, "plain.mp4");
    expect(
      await exportVideo(capabilities, ROOT, ROOT, shortSpanish, plain, VIDEO, "track", undefined, "aula/dora-es"),
    ).toBe(true);
    expect(out.slice(beforePlain)).not.toContain(notice);
    const tagsOf = async (file: string): Promise<string> =>
      (
        await run(
          capabilities,
          "ffprobe",
          ["-v", "error", "-of", "json", "-show_entries", "format_tags=comment,copyright", file],
          {},
        )
      )?.stdout ?? "";
    expect(JSON.parse(await tagsOf(noticed))).toMatchObject({
      format: { tags: { comment: notice, copyright: notice } },
    });
    expect(JSON.parse(await tagsOf(plain))).not.toHaveProperty("format.tags.comment");
    expect(JSON.parse(await tagsOf(plain))).not.toHaveProperty("format.tags.copyright");
    // The title card at 0 s: the notice text is in the bottom band with the non-commercial voice,
    // and the band is the empty background with aula/dora-es.
    const [withNotice, without] = await Promise.all([
      greyFrame(capabilities, noticed, 0),
      greyFrame(capabilities, plain, 0),
    ]);
    expect(changed(withNotice, without, 0, 684)).toBe(0);
    expect(changed(withNotice, without, 684, 720)).toBeGreaterThan(50);
    const background = without[684 * 1280];
    let other = 0;
    for (let i = 684 * 1280; i < 720 * 1280; i++) {
      if (Math.abs((without[i] ?? 0) - (background ?? 0)) > 20) other += 1;
    }
    expect(other).toBe(0);
  },
);

test.skipIf(!media && process.env["CI"] == null)(
  "export mixes the sound of an embed clip at 48 kHz: a tone at 16 kHz stays",
  { timeout: 240_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using tempFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-top-band-test-"));
    const temp = tempFolder.path;
    const out: string[] = [];
    const base = Capabilities.create<
      | AssetsCapability
      | ClockCapability
      | DrawCapability
      | EnvCapability
      | FfmpegCapability
      | FsCapability
      | RepositoryModulesCapability
      | HttpCapability
      | RunStorageCapability
      | LogCapability
      | SpawnCapability
      | TexCapability
    >({
      ...tested,
      clock: stillClock,
      env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
      fs: testFs,
      repositoryModules: nodeModules,
      http: noHttp,
      log: collectingLog(out, out),
      draw: testDrawing,
      ffmpeg: testFfmpeg,
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<NarratorCapability | RunStorageCapability | ThreadCapability>({
        narrator: oneNarrator(narrator),
        ...threads(),
      }),
    );
    // The clip is a WAV sound at 48 kHz: a tone at 16 kHz with the amplitude 0.5, for 1 second.
    const loaded = await fixtureVideo(capabilities, ROOT, path.join(ROOT, "fixtures"), "embed-top-band");
    const file = path.join(temp, "embed.mp4");
    expect(await exportVideo(capabilities, ROOT, ROOT, loaded.video, file, SMALL, "picture", loaded.host)).toBe(true);
    const rate = 48_000;
    const audio = await decoded(capabilities, file, rate, path.join(temp, "decoded.f32"));
    // The loudest 50 ms of the tone in the track: within 1 dB of the clip.
    const window = rate / 20;
    let loudest = 0;
    for (let from = 0; from + window <= audio.length; from += window / 2) {
      loudest = Math.max(loudest, level(audio, rate, 16_000, from, window));
    }
    expect(Math.abs(decibels(loudest / 0.5))).toBeLessThanOrEqual(1);
  },
);

test("export stops at check on an open move", async () => {
  await using _opened = await videoRun(await nodeEngine());
  const open = AulaChapter({
    id: "open",
    heading: say`Open`,
    metaphor: "a gap",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`Nothing moves here yet, and the frame waits for its move.`,
      show`a move to come``25%`,
    ],
  });
  const out: string[] = [];
  const capabilities = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | DrawCapability
    | EnvCapability
    | FfmpegCapability
    | FsCapability
    | RepositoryModulesCapability
    | HttpCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | ThreadCapability
    | SpawnCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    env: { variables: {}, temp: os.tmpdir(), cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    repositoryModules: nodeModules,
    http: noHttp,
    log: collectingLog(out, out),
    draw: testDrawing,
    ffmpeg: testFfmpeg,
    spawn,
    narrator: oneNarrator(narrator),
    ...threads(),
  });
  const ok = await exportVideo(
    capabilities,
    ROOT,
    ROOT,
    await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "open",
        music: false,
        title: say`Open`,
        theme,
        chapters: [lazy(open)],
      }),
    ),
    "x.mp4",
    VIDEO,
    "picture",
  );
  expect(ok).toBe(false);
  expect(out.join("\n")).toContain('show: the move "a move to come" has no animation yet');
});

test("export stops at check on an error of a rule of the theme (#1330)", async () => {
  await using _opened = await videoRun(await nodeEngine());
  const glyph = AulaChapter({
    id: "missing-glyph",
    heading: say`Missing glyph`,
    metaphor: "a box",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A word shows on the page.`,
      show`the word fades in``25%`((s) => {
        s.play(m.FadeIn(m.Text("ok 日本")));
      }),
    ],
  });
  const out: string[] = [];
  const capabilities = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | DrawCapability
    | EnvCapability
    | FfmpegCapability
    | FsCapability
    | RepositoryModulesCapability
    | HttpCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | ThreadCapability
    | SpawnCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    env: { variables: {}, temp: os.tmpdir(), cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    repositoryModules: nodeModules,
    http: noHttp,
    log: collectingLog(out, out),
    draw: testDrawing,
    ffmpeg: testFfmpeg,
    spawn,
    narrator: oneNarrator(narrator),
    ...threads(),
  });
  const ok = await exportVideo(
    capabilities,
    ROOT,
    ROOT,
    await resolvedVideo(
      AulaVideo({
        thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
        id: "missing-glyph",
        music: false,
        title: say`Missing glyph`,
        theme: { ...theme, rules: { "test-missing-glyph": missingGlyph } },
        chapters: [lazy(glyph)],
      }),
    ),
    "x.mp4",
    VIDEO,
    "picture",
  );
  expect(ok).toBe(false);
  expect(out.join("\n")).toContain("error[test-missing-glyph]: no glyph for 日本: ok 日本");
  expect(out.join("\n")).toContain("export missing-glyph: stopped at check: fix the errors above");
});

test("a video path that does not end in .mp4 is an error before the narration", async () => {
  await using _opened = await videoRun(await nodeEngine());
  let spoken = 0;
  const silent: Narrator = {
    ...narrator,
    speak: (words, text) => {
      spoken += 1;
      return speak(words, text);
    },
  };
  const out: string[] = [];
  const capabilities = Capabilities.create<
    | AssetsCapability
    | ClockCapability
    | DrawCapability
    | EnvCapability
    | FfmpegCapability
    | FsCapability
    | RepositoryModulesCapability
    | HttpCapability
    | RunStorageCapability
    | LogCapability
    | NarratorCapability
    | ThreadCapability
    | SpawnCapability
    | TexCapability
  >({
    ...tested,
    clock: stillClock,
    draw: testDrawing,
    env: { variables: {}, temp: os.tmpdir(), cores: 1, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    repositoryModules: nodeModules,
    http: noHttp,
    log: collectingLog(out, out),
    ffmpeg: testFfmpeg,
    spawn,
    narrator: oneNarrator(silent),
    ...threads(),
  });
  await using cwdFolder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-path-test-"));
  const cwd = cwdFolder.path;
  await expect(
    runCommand(capabilities, cwd, cwd, "export", project, ["export.mov"], new Set(), new Map()),
  ).rejects.toThrow("the video path must end with .mp4");
  expect(spoken).toBe(0);
  expect(await fs.readdir(cwd)).toEqual([]);
});
