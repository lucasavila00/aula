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
 * and the chapters joined. The web app mixes each chapter with the same mixer on the same
 * timeline. */
export function exportAudio(
  capabilities: Capabilities<RunStorageCapability>,
  bed: LoadedBed | null | undefined,
  chapters: readonly ExportedChapter[],
): { chapters: Float32Array<ArrayBuffer>[]; samples: Float32Array<ArrayBuffer>; sampleRate: number } {
  const parts = chapters.map(({ timeline, ...chapter }, index) => {
    const speeches = chapter.speeches.map((s) => s.samples);
    // At the rate of the narration: the export resamples the video's audio once (media.ts).
    using mixer = chapterMixer(capabilities, bed, timeline, speeches, index, chapters.length, timeline.sampleRate);
    // The export is at 1×: the player's speed (#1151) is for the page only.
    return {
      samples: mixer.mix(speeches, 1),
      length: timeline.samples,
    };
  });
  const sampleRate = chapters.find((c) => c.timeline.sampleRate > 0)?.timeline.sampleRate ?? 0;
  return { chapters: parts.map((p) => p.samples), samples: joinChapters(capabilities, parts), sampleRate };
}
