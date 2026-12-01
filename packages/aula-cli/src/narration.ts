// The narration of a chapter (or its estimate), as the commands read it.

import type { Narration } from "@beff/aula/text";
import { fault } from "@beff/aula/errors";
import { FPS } from "@beff/aula/run";
import { roundEven } from "./progress.ts";

/** Frames of a chapter with narration `n` at `fps`, as the engine counts them. */
export function expectedFrames(n: Narration, fps: number): number {
  return roundEven((n.endFrame / n.sampleRate) * fps);
}

/** `[start, end)` Lottie frames of cue `cue` of a chapter with narration `n` and `frames` frames. */
export function cueWindow(n: Narration, cue: number, frames: number): [number, number] {
  const start = n.cues[cue];
  if (!start) fault(`Cue ${String(cue)} is not in 0-${String(n.cues.length - 1)}`, "give a line of the chapter file");
  const frame = (sample: number): number => roundEven((sample / n.sampleRate) * FPS);
  const next = n.cues[cue + 1];
  return [frame(start.startFrame), next ? frame(next.startFrame) : frames];
}
