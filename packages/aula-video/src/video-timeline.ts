// The one model of a video: its chapters, their items, the findings on each item, the notes
// and the pace. `aula check` and `aula timeline` read it (`aula preview` times its cues on the
// same clock). With no error in the order pass, each chapter is drawn one time (`checkChapters`): the seconds of the items,
// the pace, the timing warnings and the size of the scenes come from that drawing. The three commands time the cues with
// the duration predictor of aula-voice alone, whatever the voice of the run. No sound is made and no other voice runs.
// The engine joins what the drawings give (`video-check`) and writes its texts.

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
  type DrawnTimeline,
  type ScriptCue,
  type Diagnostic,
  planned,
  type RunStorageCapability,
} from "aula-engine";
import { checkChapters, checkedChapter, type ChapterWork, NO_FINDINGS, type Working } from "./check.ts";

/** What the model of a video uses: aula's files and the values of the run. */
type TimelineCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** The model of a video: what `aula timeline --json` prints. */
export type VideoTimeline = CheckedVideo;

/** One chapter of a snapshot: its scene bytes, its narration script, its clips and the bytes of the
 * files that it shows (the pictures and the clips). */
export interface SnapshotChapterData {
  scene: Uint8Array;
  script: ScriptCue[];
  clips: DrawnTimeline["clips"];
  files: Uint8Array[];
}

/** What the snapshot of a build needs of a video besides its closed model. */
export interface SnapshotVideoData {
  /** The text of its first paragraph, or none. */
  description: string | null | undefined;
  /** The initial narrator. */
  narrator: string;
  /** The language of the narration. */
  language: ResolvedVideo["language"];
  /** The notice of the video, or none. */
  notice: string | null | undefined;
  /** The captions of the theme. */
  captions: ResolvedVideo["theme"]["captions"];
  /** The track of its music bed and its seed, or none. */
  music: { track: string; seed: string } | null | undefined;
  /** The bytes of the scene of its title card. */
  titleCard: Uint8Array;
  /** The narration script of its title card. */
  titleScript: ScriptCue[];
  /** The timeline of its title card. */
  titleTimeline: DrawnTimeline;
  /** The data of each chapter, in the order of the chapters of its model. */
  chapters: SnapshotChapterData[];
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
  const model = engine.engine.videoCheck(chapters, {
    name: project.id,
    title: project.title,
    storyboard: project.storyboard ?? "",
    voice: engine.site.defaultVoice(project.language),
    findings: checked.video,
    titleCard: {
      ...(checked.chapters.get(0) ?? NO_FINDINGS),
      timing: titleRun?.diagnostics ?? [],
    },
    ...(titleRun?.timeline == null ? {} : { titleTimeline: titleRun.timeline }),
    targets: checkTargets,
    script: cues,
    ...(only == null ? {} : { scope: Uint32Array.from(only) }),
    unclear,
    language: project.language,
    warningsAreErrors,
    openMovesAreErrors,
  });
  if (!snapshot || model.errors > 0) return { model, snapshot: null };
  const snapshotChapters: SnapshotChapterData[] = [];
  for (const index of indexes) {
    const run = drawn.get(index);
    if (run?.scene == null || run.files == null) return { model, snapshot: null };
    snapshotChapters.push({
      scene: run.scene.bytes,
      script: cues[index] ?? [],
      clips: run.timeline?.clips ?? [],
      files: run.files,
    });
  }
  if (titleRun?.scene == null || titleRun.timeline == null) return { model, snapshot: null };
  const description = cues.flat().find((cue) => cue.kind === "paragraph")?.text;
  return {
    model,
    snapshot: {
      description,
      narrator: project.theme.narration.narrator,
      language: project.language,
      notice: noticeText(project.theme.picture.notice),
      captions: project.theme.captions,
      music: project.music === false ? null : { track: project.music.track, seed: project.music.seed },
      titleCard: titleRun.scene.bytes,
      titleScript: cues[0] ?? [],
      titleTimeline: titleRun.timeline,
      chapters: snapshotChapters,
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
