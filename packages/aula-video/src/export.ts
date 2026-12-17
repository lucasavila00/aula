// `export`: its check gate and its audio. The narration, the drawing, the video timeline
// (`videoTimeline` of aula-engine) and the encoding are the caller's.

import type { ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type DrawnTimeline,
  type EngineClient,
  type Host,
  error,
  type RunStorageCapability,
} from "aula-engine";
import { chapterMixer, joinChapters, type LoadedBed } from "aula-music";
import type { Speech } from "aula-voice";
import { openMoves } from "./chapters.ts";
import { checkProject, type Checked, type Pause } from "./check.ts";

/** `check` of every chapter for `export`: an open move is an error too, because a video has no
 * hold for a move that is not written. */
export async function exportCheck(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  project: ResolvedVideo,
  host: Host,
  pause: Pause,
): Promise<Checked> {
  const checked = await checkProject(capabilities, project, host, null, pause);
  const open = checked.texts.flatMap((t) =>
    openMoves(t).map((m) =>
      error(`show: the move "${m.note}" has no animation yet`, {
        code: "show-open-move",
        location: m.place,
        hint: "give the show its move, show`note``25%`((s) => { … }), or make it a hold, show`note``25%`(() => {})",
      }),
    ),
  );
  return { ...checked, findings: [...checked.findings, ...open], errors: checked.errors + open.length };
}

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
  engine: EngineClient,
  bed: LoadedBed | null | undefined,
  chapters: readonly ExportedChapter[],
): { chapters: Float32Array<ArrayBuffer>[]; samples: Float32Array<ArrayBuffer>; sampleRate: number } {
  const parts = chapters.map(({ timeline, speeches }, index) => {
    // At the rate of the narration: the export resamples the video's audio once (media.ts).
    using mixer = chapterMixer(engine, bed, timeline, index, chapters.length, timeline.sampleRate);
    // The export is at 1×: the player's speed (#1151) is for the page only.
    return {
      samples: mixer.mix(
        speeches.map((s) => s.samples),
        1,
      ),
      length: timeline.samples,
    };
  });
  const sampleRate = chapters.find((c) => c.timeline.sampleRate > 0)?.timeline.sampleRate ?? 0;
  return { chapters: parts.map((p) => p.samples), samples: joinChapters(engine, parts), sampleRate };
}
