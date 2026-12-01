// ffmpeg, and the assembly of a video from its chapters with the narration audio (when there is
// one) and the subtitles, with the length and sync checks. The ffmpeg binary is `ffmpeg` on PATH.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import type { Narration } from "@beff/aula/text";

import { expectedFrames } from "./narration.ts";
import { run } from "./process.ts";
import { roundEven, two } from "./progress.ts";

/** Runs ffmpeg quietly with `args`; the error has ffmpeg's message. */
export async function ffmpeg(capabilities: Capabilities<SpawnCapability>, args: readonly string[]): Promise<void> {
  const ran = await run(capabilities, "ffmpeg", ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args]);
  if (ran.code !== 0) throw new Error(`ffmpeg failed: ${ran.stderr.trim()}`);
}

/** The length of a media file in seconds, as ffmpeg reports it. */
async function duration(capabilities: Capabilities<SpawnCapability>, file: string): Promise<number> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file]);
  const stamp = stderr.split("Duration: ")[1]?.split(",")[0];
  if (stamp === undefined) throw new Error(`${file}: ffmpeg reports no duration`);
  const [h, m, s, ...rest] = stamp.split(":").map((p) => Number(p.trim()));
  if (h === undefined || m === undefined || s === undefined || rest.length || [h, m, s].some(Number.isNaN)) {
    throw new Error(`${file}: unreadable duration ${stamp}`);
  }
  return h * 3600 + m * 60 + s;
}

/** `HH:MM:SS,mmm`. */
function srtTime(seconds: number): string {
  const ms = roundEven(seconds * 1000);
  const rest = ms % 3_600_000;
  return `${two(Math.trunc(ms / 3_600_000))}:${two(Math.trunc(rest / 60_000))}:${two(Math.trunc((rest % 60_000) / 1000))},${String(rest % 1000).padStart(3, "0")}`;
}

/** SubRip text with one entry per narration cue of the chapters, timed to its speech. */
export function subtitles(narrations: readonly Narration[]): string {
  let at = 0;
  const cues = narrations.flatMap((n) => {
    const start = at;
    at += n.endFrame / n.sampleRate;
    const seconds = (sample: number): number => start + sample / n.sampleRate;
    return n.cues.map((cue) => [seconds(cue.speechStartFrame), seconds(cue.endFrame), cue.text] as const);
  });
  return cues
    .map(([from, to, text], i) => `${String(i + 1)}\n${srtTime(from)} --> ${srtTime(to)}\n${text}\n`)
    .join("\n");
}

const signed = (x: number): string => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;

/** Checks each chapter video's length against the narration, joins them (in the folder `work`),
 * muxes the narration audio `audio` (none on the estimated clock) and the subtitles, and checks
 * sync. Writes the subtitles to
 * `subtitles` and the video to `video`. */
export async function assemble(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  options: {
    work: string;
    narrations: readonly Narration[];
    audio: string | null;
    videos: readonly string[];
    fps: number;
    video: string;
    subtitles: string;
  },
): Promise<void> {
  const { work, narrations, videos, fps } = options;
  const lengths = await Promise.all(videos.map((v) => duration(capabilities, v)));
  for (const [index, video] of videos.entries()) {
    const narration = narrations[index];
    const expected = narration ? expectedFrames(narration, fps) / fps : 0;
    const actual = lengths[index] ?? 0;
    if (Math.abs(actual - expected) > 1.5 / fps) {
      const name = path.basename(video, path.extname(video));
      throw new Error(`${name}: ${actual.toFixed(3)}s rendered, ${expected.toFixed(3)}s expected`);
    }
  }
  const concat = path.join(work, "concat.txt");
  await capabilities.fs.writeFile(concat, videos.map((v) => `file '${v}'\n`).join(""));
  const srt = options.subtitles;
  await capabilities.fs.mkdir(path.dirname(srt), { recursive: true });
  await capabilities.fs.mkdir(path.dirname(options.video), { recursive: true });
  await capabilities.fs.writeFile(srt, subtitles(narrations));
  const silent = path.join(work, "video-silent.mp4");
  await ffmpeg(capabilities, ["-f", "concat", "-safe", "0", "-i", concat, "-c", "copy", silent]);
  const final = options.video;
  const audio = options.audio;
  const inputs = audio === null ? ["-i", silent, "-i", srt] : ["-i", silent, "-i", audio, "-i", srt];
  const maps =
    audio === null
      ? ["-map", "0:v:0", "-map", "1:0"]
      : ["-map", "0:v:0", "-map", "1:a:0", "-map", "2:0", "-c:a", "aac", "-b:a", "128k"];
  await ffmpeg(capabilities, [
    ...inputs,
    ...maps,
    "-c:v",
    "copy",
    "-c:s",
    "mov_text",
    "-metadata:s:s:0",
    "language=eng",
    "-movflags",
    "+faststart",
    final,
  ]);
  const video = await duration(capabilities, silent);
  const seconds = narrations.reduce((sum, n) => sum + n.endFrame / n.sampleRate, 0);
  const diff = video - seconds;
  capabilities.log.out(`video ${video.toFixed(2)}s  narration ${seconds.toFixed(2)}s  diff ${signed(diff)}s`);
  if (Math.abs(diff) > 1 / fps) {
    throw new Error(`Out of sync: video and narration differ by more than one frame (${final})`);
  }
}
