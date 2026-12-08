import { type ChildProcess, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineChapter, defineProject, m, paragraph, say, show } from "@beff/aula";
import { iso639Code, NARRATION_LANGUAGE, type Speech } from "@beff/aula-narration";
import type { AulaVoice } from "@beff/aula-narration/node";
import { Capabilities } from "@beff/diy";
import { expect, test } from "vitest";

import type {
  EnvCapability,
  FsCapability,
  MusicCapability,
  NarratorCapability,
  LogCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { exportVideo } from "./commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { ffmpeg } from "./media.ts";
import { loadProject } from "./project.ts";
import { run } from "./process.ts";
import { createRender } from "./render.ts";
import { run as runCommand } from "./run.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A narrator that speaks each word in 0.3 seconds (7200 samples at 24 kHz), as a quiet tone. */
const RATE = 24_000;
const speak = (words: readonly string[]): Promise<Speech> => {
  const samples = Float32Array.from({ length: words.length * 7200 }, (_, i) => 0.1 * Math.sin(i / 10));
  const times = words.map((text, i) => ({ text, start: i * 0.3, end: (i + 1) * 0.3 }));
  return Promise.resolve({ samples, sampleRate: RATE, words: times });
};
const narrator: AulaVoice = {
  speak,
  time: async (given) => {
    const { samples, sampleRate, words } = await speak(given);
    return { samples: samples.length, sampleRate, words };
  },
  tryTime: async (_capabilities, given) => {
    const { samples, sampleRate, words } = await speak(given);
    return { _tag: "Right", right: { samples: samples.length, sampleRate, words } };
  },
};

const chapter = defineChapter({
  heading: "One square",
  metaphor: "a tile",
  camera: "off",
  rows: () => [
    paragraph(),
    say`A square comes in from the left, and it stays in the middle of the frame.`,
    show`the square comes in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 2 })));
    }),
  ],
});
const project = defineProject({ music: false, title: "Export", theme, chapters: [chapter] });

/** `spawn` with an empty PATH: no program is on it. */
const noPath = (command: string, args: readonly string[], options: SpawnOptions): ChildProcess =>
  spawn(command, args, { ...options, env: { PATH: "" } });

test("a missing ffmpeg is one clear error", async () => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- run() calls spawn as (command, args, options)
  const empty = Capabilities.create<SpawnCapability>({ spawn: noPath as typeof spawn });
  await expect(ffmpeg(empty, ["-version"])).rejects.toThrow("ffmpeg is not on the PATH");
});

test("the narration language maps to its ISO 639-2 code; an unknown language is an error", () => {
  expect(iso639Code("en-GB")).toBe("eng");
  expect(iso639Code("en")).toBe("eng");
  expect(() => iso639Code("xx-YY")).toThrow('No ISO 639-2 code for the language tag "xx-YY"');
  expect(() => iso639Code("")).toThrow("No ISO 639-2 code");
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
  const entries = "stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,sample_rate,channels";
  const probe = await run(capabilities, "ffprobe", [
    "-v",
    "error",
    "-of",
    "json",
    "-show_entries",
    `${entries}:stream_tags=language:stream_disposition=default`,
    file,
  ]);
  return JSON.parse(probe.stdout);
}

/** The subtitle track of `file`, read back as SRT text. */
async function track(capabilities: Capabilities<SpawnCapability>, file: string): Promise<string> {
  const read = await run(capabilities, "ffmpeg", ["-v", "error", "-i", file, "-map", "0:s:0", "-f", "srt", "-"]);
  return read.stdout;
}

/** The subtitle stream that export writes: `mov_text`, in the narration language, on by default. */
const SUBTITLES = {
  codec_type: "subtitle",
  codec_name: "mov_text",
  tags: { language: iso639Code(NARRATION_LANGUAGE) },
  disposition: { default: 1 },
};

/** True when ffmpeg and ffprobe are on the PATH. */
const media = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"]).error === undefined);

// Outside CI it skips when ffmpeg or ffprobe is missing. In CI it always runs: the workflow
// installs them, and a missing ffmpeg fails the test with "ffmpeg is not on the PATH".
test.skipIf(!media && process.env["CI"] === undefined)(
  "export writes an H.264 and AAC MP4 at 1280x720 and 60 fps, as long as the narration",
  { timeout: 120_000 },
  async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), "aula-export-test-"));
    const out: string[] = [];
    const base = Capabilities.create<EnvCapability | FsCapability | LogCapability | SpawnCapability>({
      env: { variables: {}, temp, parallelism: 2 },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<MusicCapability | NarratorCapability | RenderCapability>({
        narrator,
        music: () => Promise.reject(new Error("these projects have no music")),
        render: createRender(base, "node"),
      }),
    );
    // The command line: `aula export . out/export.mp4 --srt other/captions.srt`.
    const ok = await runCommand(
      capabilities,
      temp,
      "export",
      project,
      ["out/export.mp4"],
      new Set(),
      new Map([["--srt", "other/captions.srt"]]),
    );
    expect(ok).toBe(true);
    const file = path.join(temp, "out", "export.mp4");
    const info = await streams(capabilities, file);
    expect(info).toHaveProperty("streams.length", 3);
    expect(info).toMatchObject({
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1280, height: 720, r_frame_rate: "60/1", pix_fmt: "yuv420p" },
        { codec_type: "audio", codec_name: "aac" },
        SUBTITLES,
      ],
    });
    // The narration line: the video is as long as the narration, within one frame.
    const line = out.find((l) => l.startsWith("video "));
    const [video, narration] = (line?.match(/[0-9.]+/g) ?? []).map(Number);
    expect(Math.abs((video ?? 0) - (narration ?? 1))).toBeLessThanOrEqual(1 / 60);
    // The SRT file is at the path of --srt, and no .srt is next to the MP4.
    const srt = path.join(temp, "other", "captions.srt");
    expect(out).toContain(file);
    expect(out).toContain(srt);
    expect(await fs.readdir(path.join(temp, "out"))).toEqual(["export.mp4"]);
    const text = await fs.readFile(srt, "utf8");
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text).toMatch(/^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/m);
    expect(text).toContain("A square comes in from the left");
    // The track has the cues of the SRT file (the captions of the narration), within 1 ms.
    const inFile = cues(text);
    const inTrack = cues(await track(capabilities, file));
    expect(inTrack.map((cue) => cue.text)).toEqual(inFile.map((cue) => cue.text));
    inTrack.forEach((cue, i) => {
      expect(Math.abs(cue.start - (inFile[i]?.start ?? -9))).toBeLessThanOrEqual(1);
      expect(Math.abs(cue.end - (inFile[i]?.end ?? -9))).toBeLessThanOrEqual(1);
    });
    expect(inTrack.map((cue) => cue.text).join(" ")).toContain("A square comes in from the left");
    await fs.rm(temp, { recursive: true, force: true });
  },
);

const near = (a: number | undefined, b: number): boolean => Math.abs((a ?? 999) - b) <= 12;

/** The seconds (every quarter) where the centre pixel of the frame of `file` is the green of the
 * pictures of `examples/embed-clip` (RGB 45, 106, 79, within the rounding of the encoder). */
async function greenSeconds(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  file: string,
): Promise<number[]> {
  const pixels = `${file}.rgb`;
  const args = [
    "-v",
    "error",
    "-i",
    file,
    "-vf",
    "fps=4,format=rgb24,crop=1:1:640:360",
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

test.skipIf(!media && process.env["CI"] === undefined)(
  "export lays the clips of the embed rows over the picture and into the audio",
  { timeout: 240_000 },
  async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), "aula-export-embed-test-"));
    const out: string[] = [];
    const base = Capabilities.create<EnvCapability | FsCapability | LogCapability | SpawnCapability>({
      env: { variables: {}, temp, parallelism: 2 },
      fs: { ...fs, existsSync, statSync, readFileSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<MusicCapability | NarratorCapability | RenderCapability>({
        narrator,
        music: () => Promise.reject(new Error("these projects have no music")),
        render: createRender(base, "node"),
      }),
    );
    const example = await loadProject(capabilities, ROOT, path.join(ROOT, "examples/embed-clip"));
    const file = path.join(temp, "out", "embed.mp4");
    expect(await exportVideo(capabilities, ROOT, example, file)).toBe(true);
    // Without --srt, export writes the MP4 and nothing else.
    expect(await fs.readdir(path.join(temp, "out"))).toEqual(["embed.mp4"]);
    const line = out.find((l) => l.startsWith("video "));
    const [video, narration] = (line?.match(/[0-9.]+/g) ?? []).map(Number);
    expect(Math.abs((video ?? 0) - (narration ?? 1))).toBeLessThanOrEqual(1 / 60);
    // The video is encoded again with the clips: the captions are still a track.
    expect(await streams(capabilities, file)).toMatchObject({
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1280, height: 720 },
        { codec_type: "audio", codec_name: "aac", sample_rate: "48000", channels: 1 },
        SUBTITLES,
      ],
    });
    // Two sounds with a picture of their own: each covers 1.2 s and more, so at least 4 quarters.
    expect((await greenSeconds(capabilities, file)).length).toBeGreaterThanOrEqual(8);
    await fs.rm(temp, { recursive: true, force: true });
  },
);

test("export stops at check on an open move", async () => {
  const open = defineChapter({
    heading: "Open",
    metaphor: "a gap",
    camera: "off",
    rows: () => [
      paragraph(),
      say`Nothing moves here yet, and the frame waits for its move.`,
      show`a move to come``25%`,
    ],
  });
  const out: string[] = [];
  const capabilities = Capabilities.create<
    | EnvCapability
    | FsCapability
    | MusicCapability
    | NarratorCapability
    | LogCapability
    | RenderCapability
    | SpawnCapability
  >({
    env: { variables: {}, temp: os.tmpdir(), parallelism: 1 },
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
    spawn,
    narrator,
    music: () => Promise.reject(new Error("this project has no music")),
    render: createRender(Capabilities.create<SpawnCapability>({ spawn }), "node"),
  });
  const ok = await exportVideo(
    capabilities,
    ROOT,
    defineProject({ music: false, title: "Open", theme, chapters: [open] }),
    "x.mp4",
  );
  expect(ok).toBe(false);
  expect(out.join("\n")).toContain('show: the move "a move to come" has no animation yet');
});

test("an --srt path that does not end in .srt is an error before the narration", async () => {
  let spoken = 0;
  const silent: AulaVoice = {
    ...narrator,
    speak: (words) => {
      spoken += 1;
      return speak(words);
    },
  };
  const out: string[] = [];
  const capabilities = Capabilities.create<
    | EnvCapability
    | FsCapability
    | MusicCapability
    | NarratorCapability
    | LogCapability
    | RenderCapability
    | SpawnCapability
  >({
    env: { variables: {}, temp: os.tmpdir(), parallelism: 1 },
    fs: { ...fs, existsSync, statSync, readFileSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
    spawn,
    narrator: silent,
    music: () => Promise.reject(new Error("this project has no music")),
    render: createRender(Capabilities.create<SpawnCapability>({ spawn }), "node"),
  });
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "aula-export-srt-test-"));
  await expect(
    runCommand(capabilities, cwd, "export", project, ["export.mp4"], new Set(), new Map([["--srt", "captions.txt"]])),
  ).rejects.toThrow("The SRT path must end with .srt.");
  expect(spoken).toBe(0);
  expect(await fs.readdir(cwd)).toEqual([]);
  await fs.rm(cwd, { recursive: true, force: true });
});
