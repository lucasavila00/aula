// ffmpeg, and the assembly of the video of `aula export` from its chapter videos and the
// narration audio, with the sync check. The ffmpeg binary is `ffmpeg` on the PATH.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { run } from "./process.ts";

/** The one format of `aula export`: H.264 at 1280×720 and 30 fps, with AAC audio. */
export const VIDEO = { width: 1280, height: 720, fps: 30 } as const;

/** Runs ffmpeg quietly with `args`; the error has ffmpeg's message. A missing ffmpeg is the
 * error `ffmpeg is not on the PATH`. */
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

const signed = (x: number): string => `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;

/** Joins the chapter videos `clips` (in the folder `work`), muxes the narration audio `audio`
 * (AAC) and writes `out` with its index at the start (`+faststart`). Checks that the video is as
 * long as the narration (`seconds`), within one frame. */
export async function assemble(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  options: { work: string; clips: readonly string[]; audio: string; seconds: number; out: string },
): Promise<void> {
  const concat = path.join(options.work, "concat.txt");
  await capabilities.fs.writeFile(concat, options.clips.map((v) => `file '${v}'\n`).join(""));
  const join = ["-f", "concat", "-safe", "0", "-i", concat, "-i", options.audio, "-map", "0:v:0", "-map", "1:a:0"];
  const codecs = ["-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"];
  await ffmpeg(capabilities, [...join, ...codecs, options.out]);
  const video = await duration(capabilities, options.out);
  const diff = video - options.seconds;
  capabilities.log.out(`video ${video.toFixed(2)}s  narration ${options.seconds.toFixed(2)}s  diff ${signed(diff)}s`);
  if (Math.abs(diff) > 1 / VIDEO.fps) {
    throw new Error(`Out of sync: video and narration differ by more than one frame (${options.out})`);
  }
}
