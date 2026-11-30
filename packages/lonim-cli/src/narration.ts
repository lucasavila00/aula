// `narration.meta.json`: the cues and chapters of a narration, as the commands read them. The
// engine's functions take the JSON text itself (`json`).

import type { Capabilities } from "@beff/diy";

import type { FsCapability } from "./capabilities.ts";
import type { NarrationCue, NarrationChapter } from "./parsers.ts";
import { Parsers } from "./parsers.ts";
import { LonimError } from "./lonim-error.ts";
import { roundEven } from "./progress.ts";

/** Frames per second of the Lottie files. */
export const LOTTIE_FPS = 15;

/** A narration (or its estimate). */
export interface Narration {
  /** The JSON text. */
  json: string;
  sampleRate: number;
  durationSeconds: number;
  cues: NarrationCue[];
  chapters: { firstCue: number; startFrame: number; endFrame: number }[];
  estimated: boolean;
}

const chapter = (s: NarrationChapter): Narration["chapters"][number] => ({
  firstCue: s.first_cue,
  startFrame: s.start_frame ?? 0,
  endFrame: s.end_frame ?? 0,
});

/** A narration from its JSON text. */
export function parseNarration(json: string): Narration {
  const data = Parsers.NarrationMeta.parse(JSON.parse(json));
  return {
    json,
    sampleRate: data.sample_rate,
    durationSeconds: data.duration_seconds,
    cues: data.cues,
    chapters: data.chapters.map(chapter),
    estimated: data.estimated ?? false,
  };
}

/** Reads `narration.meta.json`. */
export async function readNarration(capabilities: Capabilities<FsCapability>, file: string): Promise<Narration> {
  return parseNarration(await capabilities.fs.readFile(file, "utf8"));
}

/** Chapter `index`; throws past the last one. */
export function chapterAt(n: Narration, index: number): Narration["chapters"][number] {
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

/** The audio seconds of chapter `index`. */
export function chapterSeconds(n: Narration, index: number): number {
  const s = chapterAt(n, index);
  return (s.endFrame - s.startFrame) / n.sampleRate;
}

/** Seconds from the start of the narration where chapter `index` starts. */
export function chapterStart(n: Narration, index: number): number {
  return chapterAt(n, index).startFrame / n.sampleRate;
}

/** Frames of chapter `index` at `fps`, as the engine counts them. */
export function expectedFrames(n: Narration, index: number, fps: number): number {
  const s = chapterAt(n, index);
  return roundEven((s.endFrame / n.sampleRate) * fps) - roundEven((s.startFrame / n.sampleRate) * fps);
}

/** Where a cue's speech starts. */
export function speechStart(cue: NarrationCue): number {
  return cue.speech_start_frame ?? cue.start_frame;
}

/** The fix of a cue window that the chapter does not have. */
const LINE = "give a line of the chapter file";

/** `[start, end)` Lottie frames of local cues `"a-b"` (or `"a"`) of chapter `index`. */
export function cueWindow(n: Narration, index: number, cues: string, frames: number): [number, number] {
  const dash = cues.indexOf("-");
  const a = dash < 0 ? cues : cues.slice(0, dash);
  const b = dash < 0 ? a : cues.slice(dash + 1);
  const parse = (s: string): number => {
    if (!/^\s*[0-9]+\s*$/.test(s)) throw new LonimError(`Cues ${cues} are not numbers`, LINE);
    return Number(s);
  };
  const first = parse(a);
  const last = parse(b === "" ? a : b);
  const list = chapterCues(n, index);
  const start = list[first];
  if (!(first <= last && last < list.length) || !start) {
    throw new LonimError(`Cues ${cues} are not in 0-${String(list.length - 1)}`, LINE);
  }
  const frame = (sample: number): number => roundEven((sample / n.sampleRate) * LOTTIE_FPS);
  const f0 = frame(chapterAt(n, index).startFrame);
  const next = list[last + 1];
  return [Math.max(frame(start.start_frame) - f0, 0), next ? Math.max(frame(next.start_frame) - f0, 0) : frames];
}
