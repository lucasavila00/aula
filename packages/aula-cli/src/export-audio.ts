// `export`: its audio. The check (`checkModel` with each open move an error), the narration, the
// drawing, the video timeline (`videoTimeline` of aula-engine) and the encoding are the caller's.

import type { Capabilities } from "@beff/diy";
import type { DrawnTimeline, RunStorageCapability } from "aula-engine";
import { chapterMixer, joinChapters, type LoadedBed } from "aula-music";
import type { Speech } from "aula-voice";

/** One chapter of `export` for its audio: the timeline of its drawing, and the speech of each of
 * its cues. */
export interface ExportedChapter {
  timeline: DrawnTimeline;
  speeches: readonly Speech[];
}

/** The audio of `export`: the audio of each chapter, mixed by the engine (the music of `bed`, or
 * none when it is null, and the speech of each cue at its place on the timeline of the chapter),
 * and the chapters joined. A page whose browser speaks mixes with the same
 * mixer. */
export function exportAudio(
  capabilities: Capabilities<RunStorageCapability>,
  bed: LoadedBed | null | undefined,
  chapters: readonly ExportedChapter[],
): { chapters: Float32Array<ArrayBuffer>[]; samples: Float32Array<ArrayBuffer>; sampleRate: number } {
  const parts = chapters.map(({ timeline, ...chapter }, index) => {
    const speeches = chapter.speeches.map((s) => s.samples);
    // At the rate of the narration: the export resamples the audio of the video one time (media.ts).
    using mixer = chapterMixer(capabilities, bed, timeline, speeches, index, chapters.length);
    return { samples: mixer.mix(speeches), length: timeline.samples };
  });
  const sampleRate = chapters.find((c) => c.timeline.sampleRate > 0)?.timeline.sampleRate ?? 0;
  return { chapters: parts.map((p) => p.samples), samples: joinChapters(capabilities, parts), sampleRate };
}
