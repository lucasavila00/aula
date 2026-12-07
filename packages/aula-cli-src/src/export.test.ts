import { type ChildProcess, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineChapter, defineProject, m, paragraph, say, show } from "@beff/aula";
import type { Speech } from "@beff/aula-narration";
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
    const file = path.join(temp, "export.mp4");
    expect(await exportVideo(capabilities, ROOT, project, file)).toBe(true);
    const entries = "stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt";
    const probe = await run(capabilities, "ffprobe", ["-v", "error", "-of", "json", "-show_entries", entries, file]);
    const info: unknown = JSON.parse(probe.stdout);
    expect(info).toMatchObject({
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1280, height: 720, r_frame_rate: "60/1", pix_fmt: "yuv420p" },
        { codec_type: "audio", codec_name: "aac" },
      ],
    });
    // The narration line: the video is as long as the narration, within one frame.
    const line = out.find((l) => l.startsWith("video "));
    const [video, narration] = (line?.match(/[0-9.]+/g) ?? []).map(Number);
    expect(Math.abs((video ?? 0) - (narration ?? 1))).toBeLessThanOrEqual(1 / 60);
    const srt = path.join(temp, "export.srt");
    expect(out).toContain(srt);
    const text = await fs.readFile(srt, "utf8");
    expect(text.charCodeAt(0)).not.toBe(0xfeff);
    expect(text).toMatch(/^\d+\n\d{2}:\d{2}:\d{2},\d{3} --> \d{2}:\d{2}:\d{2},\d{3}\n/m);
    expect(text).toContain("A square comes in from the left");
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
    const file = path.join(temp, "embed.mp4");
    expect(await exportVideo(capabilities, ROOT, example, file)).toBe(true);
    const line = out.find((l) => l.startsWith("video "));
    const [video, narration] = (line?.match(/[0-9.]+/g) ?? []).map(Number);
    expect(Math.abs((video ?? 0) - (narration ?? 1))).toBeLessThanOrEqual(1 / 60);
    const probe = await run(capabilities, "ffprobe", [
      "-v",
      "error",
      "-of",
      "json",
      "-show_entries",
      "stream=codec_type,codec_name,width,height,sample_rate,channels",
      file,
    ]);
    expect(JSON.parse(probe.stdout)).toMatchObject({
      streams: [
        { codec_type: "video", codec_name: "h264", width: 1280, height: 720 },
        { codec_type: "audio", codec_name: "aac", sample_rate: "24000", channels: 1 },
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
