// The ffmpeg processes of `aula export`: the engine's `exportPlan` gives their arguments. The
// ffmpeg binary is `ffmpeg` on the PATH.

import type { Writable } from "node:stream";

import type { Capabilities } from "@beff/diy";

import type { SpawnCapability } from "aula-project/node";
import { run } from "./process.ts";

/** Runs ffmpeg quietly with `args` and gives its stdout (with `input` writing its stdin, when given, through
 * `run` of process.ts); the error has ffmpeg's message. A missing ffmpeg is the same error on
 * both paths: `ffmpeg is not on the PATH`, with the hint to install it. When `input` throws,
 * ffmpeg stops and the error of `input` comes out. */
async function ffmpegRun(
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  input?: ((stdin: Writable) => Promise<void>) | null | undefined,
): Promise<string> {
  const options = input == null ? {} : { feed: input };
  const ran = await run(
    capabilities,
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...args],
    options,
  );
  if (ran.code !== 0) {
    const why = ran.stderr.trim() || ran.signal || `exit status: ${String(ran.code)}`;
    throw new Error(`ffmpeg failed: ${why}`);
  }
  return ran.stdout;
}

/** Runs ffmpeg quietly with `args` and gives its stdout; the error has ffmpeg's message. */
export const ffmpeg: (capabilities: Capabilities<SpawnCapability>, args: readonly string[]) => Promise<string> =
  ffmpegRun;

/** Runs ffmpeg quietly with `args`, writing `input` to its stdin; the error has ffmpeg's message.
 * When `input` throws, ffmpeg stops and the error of `input` comes out. */
export const ffmpegFed: (
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  input: (stdin: Writable) => Promise<void>,
) => Promise<unknown> = ffmpegRun;

/** The length of a media file in seconds, as ffmpeg reports it. */
export async function duration(capabilities: Capabilities<SpawnCapability>, file: string): Promise<number> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file], {});
  const stamp = stderr.split("Duration: ")[1]?.split(",")[0];
  if (stamp == null) throw new Error(`${file}: ffmpeg reports no duration`);
  const [h, m, s, ...rest] = stamp.split(":").map((p) => Number(p.trim()));
  if (h == null || m == null || s == null || rest.length || [h, m, s].some(Number.isNaN)) {
    throw new Error(`${file}: unreadable duration ${stamp}`);
  }
  return h * 3600 + m * 60 + s;
}

/** True when ffmpeg finds an audio stream in `file`. */
export async function hasAudio(capabilities: Capabilities<SpawnCapability>, file: string): Promise<boolean> {
  const { stderr } = await run(capabilities, "ffmpeg", ["-i", file], {});
  return /Stream #\S+: Audio:/.test(stderr);
}
