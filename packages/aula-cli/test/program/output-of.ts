// A program that a test starts to read a video: ffmpeg or ffprobe.
import { spawnSync } from "node:child_process";

/** The output of `program` with `args`. */
export function outputOf(program: string, args: readonly string[]): string {
  const { status, stdout, stderr, error } = spawnSync(program, args, { encoding: "utf8", maxBuffer: 1 << 28 });
  if (status !== 0) throw new Error(`${program}: ${stderr}`, { cause: error });
  return stdout;
}
