// A narration (or its estimate): its cues and chapters, as the commands read them.

import type { Narration, NarrationChapter, NarrationCue } from "@beff/aula/text";
import { fault } from "@beff/aula/errors";
import { roundEven } from "./progress.ts";

/** Frames per second of the Lottie files. */
export const LOTTIE_FPS = 15;

/** Chapter `index`; throws past the last one. */
function chapterAt(n: Narration, index: number): NarrationChapter {
  const s = n.chapters[index];
  if (!s)
    throw new Error(
      `the narration has chapters 0 to ${String(n.chapters.length - 1)}; there is no chapter ${String(index)}`,
    );
  return s;
}

/** The cues of chapter `index`. */
export function chapterCues(n: Narration, index: number): NarrationCue[] {
  const stop = n.chapters[index + 1]?.firstCue ?? n.cues.length;
  return n.cues.slice(chapterAt(n, index).firstCue, stop);
}

/** Frames of chapter `index` at `fps`, as the engine counts them. */
export function expectedFrames(n: Narration, index: number, fps: number): number {
  const s = chapterAt(n, index);
  return roundEven((s.endFrame / n.sampleRate) * fps) - roundEven((s.startFrame / n.sampleRate) * fps);
}

/** `[start, end)` Lottie frames of local cue `cue` of chapter `index`. */
export function cueWindow(n: Narration, index: number, cue: number, frames: number): [number, number] {
  const list = chapterCues(n, index);
  const start = list[cue];
  if (!start) fault(`Cue ${String(cue)} is not in 0-${String(list.length - 1)}`, "give a line of the chapter file");
  const frame = (sample: number): number => roundEven((sample / n.sampleRate) * LOTTIE_FPS);
  const f0 = frame(chapterAt(n, index).startFrame);
  const next = list[cue + 1];
  return [Math.max(frame(start.startFrame) - f0, 0), next ? Math.max(frame(next.startFrame) - f0, 0) : frames];
}
