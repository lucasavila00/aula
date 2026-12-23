// The ffmpeg processes of `aula export`: the engine's `exportPlan` gives their arguments. The
// ffmpeg binary is `ffmpeg` on the PATH.

import type { Capabilities } from "@beff/diy";
import { aulaError } from "aula-engine";
import type { Ran } from "aula-engine/site";

import type { FfmpegCapability } from "./capabilities.ts";

/** The arguments of an ffmpeg that writes a file with `args`: it writes only errors, and it asks nothing. */
export const quiet = (args: readonly string[]): string[] => [
  "-hide_banner",
  "-loglevel",
  "error",
  "-nostdin",
  "-y",
  ...args,
];

/** `ran`, or the error of an ffmpeg that is not on the PATH. */
function started(ran: Ran | null | undefined): Ran {
  if (ran == null) throw aulaError("ffmpeg is not on the PATH", "install ffmpeg");
  return ran;
}

/** The stdout of the ffmpeg `result`, or an error with its message when it failed. */
export function succeeded(result: Ran | null | undefined): string {
  const ran = started(result);
  if (ran.code !== 0) {
    const why = ran.stderr.trim() || ran.signal || `exit status: ${String(ran.code)}`;
    throw new Error(`ffmpeg failed: ${why}`);
  }
  return ran.stdout;
}

/** Runs ffmpeg quietly with `args` and gives its stdout; the error has ffmpeg's message. */
export const ffmpeg = async (capabilities: Capabilities<FfmpegCapability>, args: readonly string[]): Promise<string> =>
  succeeded(await capabilities.ffmpeg(quiet(args)));

/** What ffmpeg says about the media file `file`. With no output file, its exit code is always an error. */
const about = async (capabilities: Capabilities<FfmpegCapability>, file: string): Promise<string> =>
  started(await capabilities.ffmpeg(["-i", file])).stderr;

/** The length of a media file in seconds, as ffmpeg reports it. */
export async function duration(capabilities: Capabilities<FfmpegCapability>, file: string): Promise<number> {
  const stamp = (await about(capabilities, file)).split("Duration: ")[1]?.split(",")[0];
  if (stamp == null) throw new Error(`${file}: ffmpeg reports no duration`);
  const [h, m, s, ...rest] = stamp.split(":").map((p) => Number(p.trim()));
  if (h == null || m == null || s == null || rest.length || [h, m, s].some(Number.isNaN)) {
    throw new Error(`${file}: unreadable duration ${stamp}`);
  }
  return h * 3600 + m * 60 + s;
}

/** True when ffmpeg finds an audio stream in `file`. */
export async function hasAudio(capabilities: Capabilities<FfmpegCapability>, file: string): Promise<boolean> {
  return /Stream #\S+: Audio:/.test(await about(capabilities, file));
}
