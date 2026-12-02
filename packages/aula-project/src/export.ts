// The plan of `export`: its check gate, and the video frames of each chapter on the narration
// with its waits. The narration, the drawing and the encoding are the caller's.

import type { ProjectDefinition } from "@beff/aula";
import type { Host } from "@beff/aula/run";
import type { Narration } from "@beff/aula/text";
import { openMoves } from "./chapters.ts";
import { checkProject, type Checked } from "./check.ts";
import { error } from "./diagnostics.ts";

/** `check` of every chapter for `export`: an open move is an error too, because a video has no
 * hold for a move that is not written. */
export function exportCheck(project: ProjectDefinition, host: Host): Checked {
  const checked = checkProject(project, host, null);
  const open = checked.texts.flatMap((t) =>
    openMoves(t).map((m) =>
      error(`show: the move "${m.note}" has no animation yet`, {
        location: m.place,
        hint: "give the show its move, show`note``25%`((s) => { … }), or make it a hold, show`note``25%`(() => {})",
      }),
    ),
  );
  return { ...checked, findings: [...checked.findings, ...open], errors: checked.errors + open.length };
}

/** The video frames of one chapter: `frames` frames from second `from` of its Lottie. */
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
