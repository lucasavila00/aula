// The error of a failure that lonim expects. This module imports nothing, so that the modules
// that load before the engine is built (cli.ts, kokoro.ts, process.ts) can throw it.

/** A failure that lonim expects, thrown where it happens, with the fix: "ffmpeg is not on the
 * PATH: install ffmpeg". Only a boundary catches it, to report it. */
export class LonimError extends Error {
  override readonly name = "LonimError";

  constructor(problem: string, fix: string) {
    super(`${problem}: ${fix}`);
  }
}
