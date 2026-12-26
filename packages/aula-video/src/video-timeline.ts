// The one model of a video: its chapters, their items, the findings on each item, the notes
// and the pace. `aula check` and `aula timeline` read it (`aula preview` times its cues on the
// same clock). With no error in the order pass, each chapter is drawn one time (`checkChapters`): the seconds of the items,
// the pace, the timing warnings and the size of the scenes come from that drawing. The three commands time the cues with
// the duration predictor of aula-voice alone, whatever the voice of the run. No sound is made and no other voice runs.
// The program joins what the drawings give (`Checks`) and writes its texts.

import type { Capabilities } from "@beff/diy";
import { noticeText, type ResolvedVideo } from "@beff/aula";
import {
  type AssetsCapability,
  chapterNames,
  getEngineMemoized,
  type Host,
  type CheckedChapter,
  type CheckedVideo,
  type CheckTarget,
  type Diagnostic,
  planned,
  type RunStorageCapability,
  type SnapshotVideo,
} from "aula-engine";
import {
  checkChapters,
  checkedChapter,
  checkedTimeline,
  type ChapterWork,
  type ChecksCapability,
  NO_FINDINGS,
  type Working,
} from "./check.ts";

/** What the model of a video uses: aula's files, the values of the run and the check of the program. */
type TimelineCapabilities = Capabilities<AssetsCapability | ChecksCapability | RunStorageCapability>;

/** The model of a video: what `aula timeline --json` prints. */
export type VideoTimeline = CheckedVideo;

/** What the snapshot of a build needs of a video besides its closed model. */
export interface SnapshotVideoData {
  video: Omit<SnapshotVideo, "checked">;
  /** The scene of its title card. */
  titleCard: Uint8Array;
  /** For each chapter, its scene, and the files that it shows (the pictures and the clips). */
  chapters: Uint8Array[][];
}

/** What one check of a video gives: a step after the check reads it here and draws nothing again. */
export interface VideoCheck {
  model: VideoTimeline;
  /** The data of the snapshot: none when the caller does not ask for it, and after an error. */
  snapshot: SnapshotVideoData | null | undefined;
}

/** The chapters that a check of `only` (all when null) draws on the clock. The length of the video needs them all, with
 * the title card (0). */
function drawnChapters(project: ResolvedVideo, only: readonly number[] | null | undefined): number[] {
  if (only == null) return chapterNames(project).map((_, i) => i);
  return only.filter((i) => i > 0);
}

/** The model of `project`, for the targets `given` (`<chapter>` or `<chapter>:<line>`; every
 * chapter when none), with the cues timed only with aula-voice's durations. Every finding is
 * in one place: on its item, on its chapter, or on the video. With an error in the chapters (or a
 * cue with no spoken words), it does not time them: the items have no seconds and the chapters no
 * pace. A `<chapter>:<line>` target has only the items of the paragraph of that line, and no pace.
 * The counts are those of the chapters of the targets. Throws Problems for a wrong target. The cues
 * are timed during the order pass. With
 * `openMovesAreErrors` (`aula export`), each open move is an error. */
export async function videoTimeline(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  work: ChapterWork,
  given: readonly string[],
  parts: readonly Diagnostic[],
  warningsAreErrors: boolean,
  openMovesAreErrors: boolean,
): Promise<VideoTimeline> {
  return (
    await checkTimelineOf(
      capabilities,
      project,
      host,
      work,
      given,
      parts,
      warningsAreErrors,
      openMovesAreErrors,
      false,
      null,
    )
  ).model;
}

/** The check of `project`, with the snapshot data of the same run when `snapshot` is true. */
async function checkTimelineOf(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  work: ChapterWork,
  given: readonly string[],
  parts: readonly Diagnostic[],
  warningsAreErrors: boolean,
  openMovesAreErrors: boolean,
  snapshot: boolean,
  working: Working,
): Promise<VideoCheck> {
  const engine = await getEngineMemoized(capabilities);
  const { targets, chapters: wanted } = planned(capabilities, () =>
    engine.engine.runTargets(chapterNames(project), [...given]),
  );
  const only = wanted == null ? null : [...wanted];
  const checked = await checkChapters(
    project,
    host,
    work,
    { only, draws: drawnChapters(project, only), keeps: snapshot ? "files" : "timeline" },
    parts,
    working,
  );
  const { cues, unclear, drawn } = checked;
  const indexes = [...new Set(targets.map((t) => t.chapter).filter((i) => i > 0))];
  const chapters: CheckedChapter[] = indexes.map((index) => {
    const run = drawn.get(index);
    return checkedChapter(project, checked, index, {
      timing: run?.diagnostics ?? [],
      timeline: run?.timeline,
      pace: run?.pace,
    });
  });
  const checkTargets: CheckTarget[] = targets.flatMap((target) => {
    const chapter = indexes.indexOf(target.chapter);
    if (chapter < 0) return [];
    const text = chapters[chapter]?.text;
    const { line } = target;
    if (line == null || text == null) return [{ chapter }];
    return [{ chapter, line, cue: planned(capabilities, () => engine.engine.paragraphCue(text, target.name, line)) }];
  });
  const titleRun = drawn.get(0);
  const model = capabilities.checks.model(chapters, {
    name: project.id,
    title: project.title,
    storyboard: project.storyboard ?? "",
    voice: engine.site.defaultVoice(project.language),
    findings: checked.video,
    titleCard: {
      ...(checked.chapters.get(0) ?? NO_FINDINGS),
      timing: titleRun?.diagnostics ?? [],
    },
    ...(titleRun?.timeline == null ? {} : { titleTimeline: checkedTimeline(titleRun.timeline) }),
    targets: checkTargets,
    script: cues,
    ...(only == null ? {} : { scope: only }),
    unclear,
    warningsAreErrors,
    openMovesAreErrors,
  });
  if (!snapshot || model.errors > 0) return { model, snapshot: null };
  const said: SnapshotVideo["chapters"][number][] = [];
  const bytes: Uint8Array[][] = [];
  for (const index of indexes) {
    const run = drawn.get(index);
    if (run?.scene == null || run.files == null) return { model, snapshot: null };
    said.push({ script: cues[index] ?? [], clips: run.timeline?.clips ?? [] });
    bytes.push([run.scene.bytes, ...run.files]);
  }
  if (titleRun?.scene == null) return { model, snapshot: null };
  return {
    model,
    snapshot: {
      video: {
        description: cues.flat().find((cue) => cue.kind === "paragraph")?.text,
        narrator: project.theme.narration.narrator,
        language: project.language,
        notice: noticeText(project.theme.picture.notice),
        captions: project.theme.captions,
        music: project.music === false ? null : { track: project.music.track, seed: project.music.seed },
        titleScript: cues[0] ?? [],
        chapters: said,
      },
      titleCard: titleRun.scene.bytes,
      chapters: bytes,
    },
  };
}

/** The model of `aula check` of `project` for the targets `given` (every chapter when none):
 * `videoTimeline`, with each warning as an error when the repository's `warningsAreErrors` is true.
 * `aula check` prints it, and every command that builds output (`build`, `export`) runs it first
 * and stops on an error (ADR 10): `aula export` with `openMovesAreErrors`. */
export function checkModel(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  work: ChapterWork,
  given: readonly string[],
  parts: readonly Diagnostic[],
  openMovesAreErrors: boolean,
): Promise<VideoTimeline> {
  return videoTimeline(capabilities, project, host, work, given, parts, project.warningsAreErrors, openMovesAreErrors);
}

/** The check of one video of a repository, for the targets `given` (every chapter when none): its model and,
 * with `snapshot`, the data of its snapshot. Each scene, script and file comes from the timed run
 * of its chapter: no chapter is drawn a second time. `working` gets a line for each part that ended. */
export function checkVideo(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  work: ChapterWork,
  given: readonly string[],
  parts: readonly Diagnostic[],
  snapshot: boolean,
  working: Working,
): Promise<VideoCheck> {
  return checkTimelineOf(
    capabilities,
    project,
    host,
    work,
    given,
    parts,
    project.warningsAreErrors,
    false,
    snapshot,
    working,
  );
}
