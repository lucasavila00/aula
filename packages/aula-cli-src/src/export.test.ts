import { type ChildProcess, spawn, spawnSync, type SpawnOptions } from "node:child_process";
import { existsSync } from "node:fs";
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
  NarratorCapability,
  LocksCapability,
  LogCapability,
  RenderCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { exportVideo } from "./commands.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { ffmpeg } from "./media.ts";
import { run } from "./process.ts";
import { createRender } from "./render.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A narrator that speaks each word in 0.3 seconds (7200 samples at 24 kHz), as a quiet tone. */
const RATE = 24_000;
const speak = (text: string): Promise<Speech> => {
  const words = text.split(/\s+/).filter(Boolean);
  const samples = Float32Array.from({ length: words.length * 7200 }, (_, i) => 0.1 * Math.sin(i / 10));
  let char = 0;
  const times = words.map((word, i) => {
    char = text.indexOf(word, char);
    const at = { text: word, char, start: i * 0.3, end: (i + 1) * 0.3 };
    char += word.length;
    return at;
  });
  return Promise.resolve({ samples, sampleRate: RATE, words: times });
};
const narrator: AulaVoice = {
  speak,
  time: async (text) => {
    const { samples, sampleRate, words } = await speak(text);
    return { samples: samples.length, sampleRate, words };
  },
};

const chapter = defineChapter({
  heading: "One square",
  metaphor: "a tile",
  rows: () => [
    paragraph(),
    say`A square comes in from the left, and it stays in the middle of the frame.`,
    show`the square comes in``25%`((s) => {
      s.play(m.FadeIn(m.Square({ sideLength: 2 })));
    }),
  ],
});
const project = defineProject({ title: "Export", theme, chapters: [chapter] });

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
  "export writes an H.264 and AAC MP4 at 1280x720 and 30 fps, as long as the narration",
  { timeout: 120_000 },
  async () => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(), "aula-export-test-"));
    const out: string[] = [];
    const base = Capabilities.create<EnvCapability | FsCapability | LogCapability | SpawnCapability>({
      env: { variables: {}, temp, parallelism: 2 },
      fs: { ...fs, existsSync },
      log: {
        out: (line) => void out.push(line),
        write: (text) => void out.push(text),
        err: (line) => void out.push(line),
      },
      spawn,
    });
    const capabilities = Capabilities.extend(
      base,
      Capabilities.create<NarratorCapability | LocksCapability | RenderCapability>({
        narrator,
        locks: { heavy: () => Promise.resolve(() => Promise.resolve()) },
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
        { codec_type: "video", codec_name: "h264", width: 1280, height: 720, r_frame_rate: "30/1", pix_fmt: "yuv420p" },
        { codec_type: "audio", codec_name: "aac" },
      ],
    });
    // The narration line: the video is as long as the narration, within one frame.
    const line = out.find((l) => l.startsWith("video "));
    const [video, narration] = (line?.match(/[0-9.]+/g) ?? []).map(Number);
    expect(Math.abs((video ?? 0) - (narration ?? 1))).toBeLessThanOrEqual(1 / 30);
    await fs.rm(temp, { recursive: true, force: true });
  },
);

test("export stops at check on an open move", async () => {
  const open = defineChapter({
    heading: "Open",
    metaphor: "a gap",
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
    | NarratorCapability
    | LocksCapability
    | LogCapability
    | RenderCapability
    | SpawnCapability
  >({
    env: { variables: {}, temp: os.tmpdir(), parallelism: 1 },
    fs: { ...fs, existsSync },
    log: {
      out: (line) => void out.push(line),
      write: (text) => void out.push(text),
      err: (line) => void out.push(line),
    },
    spawn,
    narrator,
    locks: { heavy: () => Promise.resolve(() => Promise.resolve()) },
    render: createRender(Capabilities.create<SpawnCapability>({ spawn }), "node"),
  });
  const ok = await exportVideo(capabilities, ROOT, defineProject({ title: "Open", theme, chapters: [open] }), "x.mp4");
  expect(ok).toBe(false);
  expect(out.join("\n")).toContain('show: the move "a move to come" has no animation yet');
});
