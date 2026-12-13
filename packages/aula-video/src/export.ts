// The plan of `export`: its check gate, and the video frames of each chapter on the narration
// with its waits. The narration, the drawing and the encoding are the caller's.

import type { ResolvedVideo } from "@beff/aula-core";
import { FPS, type Host } from "@beff/aula-core/run";
import type { EmbedKind, Narration, NarrationWait, PlayedEmbed } from "@beff/aula-core/text";
import {
  chapterLength,
  chapterMixer,
  chapterTimeline,
  joinChapters,
  type LoadedBed,
  type NarratedChapter,
  subtitlesOf,
  type Subtitle,
  withWaits,
} from "@beff/aula-narration";
import { openMoves } from "./chapters.ts";
import { checkProject, type Checked, type Pause } from "./check.ts";
import { error } from "./diagnostics.ts";

export type { Subtitle };

/** `check` of every chapter for `export`: an open move is an error too, because a video has no
 * hold for a move that is not written. */
export async function exportCheck(project: ResolvedVideo, host: Host, pause: Pause): Promise<Checked> {
  const checked = await checkProject(project, host, null, pause);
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

/** One chapter of `export` for its audio: its narration, and the waits and the clips of its
 * drawing. */
export interface ExportedChapter {
  narrated: NarratedChapter;
  waits: readonly NarrationWait[];
  embeds: readonly PlayedEmbed[];
}

/** The audio of `export`: the audio of each chapter, mixed by the engine (the music of `bed`, or
 * none when it is null, and the narration of the chapter with its waits), and the chapters
 * joined. The web app mixes each chapter with the same mixer on the same timeline. */
export function exportAudio(
  bed: LoadedBed | null | undefined,
  chapters: readonly ExportedChapter[],
): { chapters: Float32Array<ArrayBuffer>[]; samples: Float32Array<ArrayBuffer>; sampleRate: number } {
  const parts = chapters.map(({ narrated, waits, embeds }, index) => {
    const timeline = chapterTimeline(narrated.narration, waits, embeds);
    // At the rate of the narration: the export resamples the video's audio once (media.ts).
    using mixer = chapterMixer(bed, timeline, index, chapters.length, narrated.narration.sampleRate);
    // The export is at 1×: the player's speed (#1151) is for the page only.
    return {
      samples: mixer.mix([{ at: 0, samples: withWaits(narrated.samples, waits) }], 1),
      length: chapterLength(timeline),
    };
  });
  const sampleRate = chapters.find((c) => c.narrated.narration.sampleRate > 0)?.narrated.narration.sampleRate ?? 0;
  return { chapters: parts.map((p) => p.samples), samples: joinChapters(parts), sampleRate };
}

/** The video frames of one chapter: `frames` frames from second `from` of its scene. */
export interface Clip {
  from: number;
  frames: number;
}

/** The clips of the chapters with the narrations `narrations` (on the clock of the picture: with
 * the waits, `ChapterRun.narration`), at `fps` video frames a second, and
 * the length of the video in seconds. Chapter `i` has the video frames from the frame of its start
 * in the whole video to the frame of the next chapter's start, so the frames stay on the
 * narration. */
export function clipPlan(narrations: readonly Narration[], fps: number): { clips: Clip[]; seconds: number } {
  const starts = [0];
  for (const narration of narrations) starts.push((starts.at(-1) ?? 0) + narration.endFrame / narration.sampleRate);
  const firsts = starts.map((seconds) => Math.round(seconds * fps));
  const clips = narrations.map((_, index) => {
    const first = firsts[index] ?? 0;
    return { from: first / fps - (starts[index] ?? 0), frames: (firsts[index + 1] ?? first) - first };
  });
  return { clips, seconds: starts.at(-1) ?? 0 };
}

/** Subtitle blocks of the whole video: chapter `i` starts where the chapters before it end
 * (same starts as `clipPlan`). */
export function scriptSubtitles(narrations: readonly Narration[]): Subtitle[] {
  let offset = 0;
  const out: Subtitle[] = [];
  for (const narration of narrations) {
    for (const sub of subtitlesOf(narration)) {
      out.push({
        start: offset + sub.start,
        end: offset + sub.end,
        text: sub.text,
        words: sub.words.map((w) => ({ text: w.text, start: offset + w.start })),
      });
    }
    offset += narration.endFrame / narration.sampleRate;
  }
  return out;
}

/** One clip of an `embed` in the whole video. */
export interface Overlay {
  /** The file: its path from the root of the run (`resolveAsset`). */
  path: string;
  /** The picture of a sound, from the root of the run; undefined for no picture of its own. */
  image: string | undefined | null;
  kind: EmbedKind;
  /** The second where the clip starts in the whole video. */
  at: number;
  /** The seconds that the clip covers: its length rounded up to a frame. */
  seconds: number;
}

/** The clips of the whole video, in order: chapter `i` starts where the chapters before it end
 * (the same starts as `clipPlan`), and each clip starts at its sample (`ChapterRun.embeds`) on
 * the narration of its chapter. */
export function overlayPlan(narrations: readonly Narration[], embeds: readonly (readonly PlayedEmbed[])[]): Overlay[] {
  let offset = 0;
  const out: Overlay[] = [];
  narrations.forEach((narration, index) => {
    for (const e of embeds[index] ?? []) {
      out.push({
        path: e.path,
        image: e.image,
        kind: e.kind,
        at: offset + e.start / narration.sampleRate,
        seconds: e.frames / FPS,
      });
    }
    offset += narration.endFrame / narration.sampleRate;
  });
  return out;
}
