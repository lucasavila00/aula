// The one model of a video: its chapters, their items, the findings on each item, the notes
// and the pace. `aula check` and `aula timeline` read it (`aula preview` times its cues on the
// same clock). It runs the order pass and times the chapters at the same time (`checkTimed`);
// with no error, it runs each one time with `lint: true` (no frames; a snapshot needs them): the seconds of the items, the
// pace and the timing warnings come from that run. All three commands time the cues only with the
// predicted clock (`predictedClock`): aula-voice's duration predictor alone, whatever the voice of
// the run. No sound is made and no other voice runs. The engine joins what the runs give
// (`video-check`) and writes its texts.

import type { Capabilities } from "@beff/diy";
import { noticeText, renderChapter, type ResolvedVideo } from "@beff/aula";
import {
  type AssetsCapability,
  chapterNames,
  estimateNarration,
  getEngine,
  getEngineMemoized,
  type Host,
  type MediaSource,
  type CheckedChapter,
  type CheckedVideo,
  type CheckTarget,
  type DrawnTimeline,
  type Pace,
  type ScriptCue,
  type UnclearWord,
  type Diagnostic,
  planned,
  type RunStorageCapability,
  takesFile,
} from "aula-engine";
import { checkedChapter, checkTimed, type Clocked, clockPredicted, narrationAt, NO_FINDINGS } from "./check.ts";

import { type NarratorCapability, projectNarrator } from "aula-voice";

/** What the model of a video uses: aula's files, the values of the run and the narrators. */
type TimelineCapabilities = Capabilities<AssetsCapability | NarratorCapability | RunStorageCapability>;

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

/** What `aula check --snapshot` needs of a video besides its closed model. */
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

/** The model of a check and, when asked, the snapshot data of the same run. */
export interface SnapshotCheck {
  model: VideoTimeline;
  snapshot: SnapshotVideoData | null | undefined;
}

/** One chapter run on the predicted clock: with no frames, but for a snapshot. */
interface ClockRun {
  /** The timeline of the run, or undefined when the run failed. */
  timeline: DrawnTimeline | undefined | null;
  pace: Pace | undefined | null;
  diagnostics: Diagnostic[];
  /** The bytes of its scene, when the snapshot is captured. */
  scene?: Uint8Array | null | undefined;
  /** The bytes of the files that it shows, when the snapshot is captured. */
  files?: Uint8Array[] | null | undefined;
}

/** The runs of the chapters on one clock, the unclear words of each cue (null when the clock
 * stopped), and the cue-no-spoken finding of each cue with no spoken words, by chapter: such a cue
 * stops the clock, and then there are no runs. */
interface Clock {
  runs: Map<number, ClockRun>;
  unclear: readonly (readonly (readonly UnclearWord[])[])[] | null | undefined;
  unspoken: ReadonlyMap<number, Diagnostic[]>;
}

/** The chapters of `only` (all when null) that have a clock: not the title card. */
function timedChapters(project: ResolvedVideo, only: readonly number[] | null | undefined): number[] {
  return (only ?? chapterNames(project).map((_, i) => i)).filter((i) => i > 0);
}

/** The predicted clock of a run (#1362, #1384): the cues on the clock of aula-voice's duration
 * predictor alone, whatever the voice of the run. No sound is made and no other voice runs, so
 * only aula-voice's weight file is needed. `check`, `timeline` and `preview` time the cues with
 * it, and the narrator of the theme is not read. Null when no chapter has a clock. */
async function predictedClock(
  capabilities: Capabilities<AssetsCapability | NarratorCapability | RunStorageCapability>,
  project: ResolvedVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<Clocked | null | undefined> {
  if (timedChapters(project, only).length === 0) return null;
  const { site } = await getEngineMemoized(capabilities);
  const narrator = await projectNarrator(capabilities, project, site.defaultVoice(project.language), host);
  return clockPredicted(capabilities, project.language, narrator, cues, only);
}

/** True for a file that a chapter shows: a picture or a clip, not a font. */
const isShown = (path: string): boolean => takesFile("m.Image", path) || takesFile("embed", path);

/** `host` with its `media` wrapped to keep the source of each picture and clip that it reads. */
function recordingHost(host: Host, files: Map<string, MediaSource>): Host {
  const media = host.media;
  if (media == null) return host;
  return {
    ...host,
    media: (path) => {
      const source = media(path);
      if (source != null && isShown(path)) files.set(path, source);
      return source;
    },
  };
}

/** The runs of chapters `only` on one clock, and the unclear words of each cue. When null, the title
 * card and every chapter: the length of the video needs them all. */
function clockRuns(
  capabilities: Capabilities<RunStorageCapability>,
  project: ResolvedVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
  clocked: Clocked | null | undefined,
  snapshot: boolean,
): Clock {
  const runs = new Map<number, ClockRun>();
  if (clocked == null) return { runs, unclear: cues.map((chapter) => chapter.map(() => [])), unspoken: new Map() };
  const { narrations, unclear, unspoken } = clocked;
  if (unspoken.size > 0) return { runs, unclear: null, unspoken };
  const voice = getEngine(capabilities).site.defaultVoice(project.language);
  for (const index of only == null ? [0, ...timedChapters(project, only)] : timedChapters(project, only)) {
    const media = new Map<string, MediaSource>();
    const run = renderChapter(project, index, {
      host: snapshot ? recordingHost(host, media) : host,
      narration: narrationAt(narrations, index),
      // The scene of a run with no frames has no object of the chapter: a snapshot needs them.
      lint: !snapshot,
      voice,
    });
    const value = run.ok ? run.value : undefined;
    runs.set(index, {
      timeline: value?.timeline,
      pace: value?.pace,
      diagnostics: run.diagnostics,
      ...(snapshot
        ? {
            scene: value == null ? undefined : new Uint8Array(value.scene),
            files: [...media.values()].map((source) => new Uint8Array(source.read())),
          }
        : {}),
    });
  }
  return { runs, unclear, unspoken };
}

/** The model of `project`, for the targets `given` (`<chapter>` or `<chapter>:<line>`; every
 * chapter when none), with the cues timed only with aula-voice's durations. Every finding is
 * in one place: on its item, on its chapter, or on the video. With an error in the chapters (or a
 * cue with no spoken words), it does not time them: the items have no seconds and the chapters no
 * pace. A `<chapter>:<line>` target has only the items of the paragraph of that line, and no pace.
 * The counts are those of the chapters of the targets. Throws Problems for a wrong target. The cues
 * go to the narrator during the order pass, which calls `pause` before each chapter. With
 * `openMovesAreErrors` (`aula export`), each open move is an error. */
export async function videoTimeline(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  parts: readonly Diagnostic[],
  warningsAreErrors: boolean,
  openMovesAreErrors: boolean,
): Promise<VideoTimeline> {
  return (
    await checkTimelineOf(capabilities, project, host, given, parts, warningsAreErrors, openMovesAreErrors, false)
  ).model;
}

/** The check of `project` with the snapshot data of the same run (`checkModelSnapshot`). */
async function checkTimelineOf(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  parts: readonly Diagnostic[],
  warningsAreErrors: boolean,
  openMovesAreErrors: boolean,
  snapshot: boolean,
): Promise<SnapshotCheck> {
  const engine = await getEngineMemoized(capabilities);
  const { targets, chapters: wanted } = planned(capabilities, () =>
    engine.engine.runTargets(chapterNames(project), [...given]),
  );
  const only = wanted == null ? null : [...wanted];
  const {
    checked,
    cues,
    timed: clocked,
  } = await checkTimed(
    capabilities,
    project,
    host,
    only,
    (script) => predictedClock(capabilities, project, host, script, only),
    parts,
  );
  const timed = clocked == null ? null : clockRuns(capabilities, project, host, cues, only, clocked, snapshot);
  const unspoken = timed?.unspoken ?? new Map<number, Diagnostic[]>();
  const indexes = [...new Set(targets.map((t) => t.chapter).filter((i) => i > 0))];
  const chapters: CheckedChapter[] = indexes.map((index) => {
    const run = timed?.runs.get(index);
    return checkedChapter(project, checked, index, {
      timing: run?.diagnostics ?? [],
      unspoken: unspoken.get(index) ?? [],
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
  const unclear = timed?.unclear;
  const titleRun = timed?.runs.get(0);
  const model = engine.engine.videoCheck(chapters, {
    name: project.id,
    title: project.title,
    storyboard: project.storyboard ?? "",
    voice: engine.site.defaultVoice(project.language),
    findings: checked.video,
    titleCard: {
      ...(checked.chapters.get(0) ?? NO_FINDINGS),
      timing: titleRun?.diagnostics ?? [],
      unspoken: unspoken.get(0) ?? [],
    },
    ...(titleRun?.timeline == null ? {} : { titleTimeline: titleRun.timeline }),
    targets: checkTargets,
    script: cues,
    ...(only == null ? {} : { scope: Uint32Array.from(only) }),
    ...(unclear == null ? {} : { unclear: unclear.map((chapter) => chapter.map((cue) => [...cue])) }),
    language: project.language,
    warningsAreErrors,
    openMovesAreErrors,
  });
  if (!snapshot || model.errors > 0) return { model, snapshot: null };
  const snapshotChapters: SnapshotChapterData[] = [];
  for (const index of indexes) {
    const run = timed?.runs.get(index);
    if (run?.scene == null || run.files == null) return { model, snapshot: null };
    snapshotChapters.push({
      scene: run.scene,
      script: cues[index] ?? [],
      clips: run.timeline?.clips ?? [],
      files: run.files,
    });
  }
  const voice = engine.site.defaultVoice(project.language);
  const titleNarration = clocked?.narrations.get(0) ?? estimateNarration(capabilities, cues[0] ?? [], project.language);
  const titleCard = renderChapter(project, 0, { host, narration: titleNarration, voice });
  if (!titleCard.ok || titleCard.value == null) return { model, snapshot: null };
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
      titleCard: new Uint8Array(titleCard.value.scene),
      titleScript: cues[0] ?? [],
      titleTimeline: titleCard.value.timeline,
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
  given: readonly string[],
  parts: readonly Diagnostic[],
  openMovesAreErrors: boolean,
): Promise<VideoTimeline> {
  return videoTimeline(capabilities, project, host, given, parts, project.warningsAreErrors, openMovesAreErrors);
}

/** The model of `check` of `project` and the snapshot data of the same run (`aula check
 * --snapshot`): each chapter's scene, script and files come from its timed run, and no chapter
 * runs a second time. */
export function checkModelSnapshot(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  parts: readonly Diagnostic[],
  openMovesAreErrors: boolean,
): Promise<SnapshotCheck> {
  return checkTimelineOf(
    capabilities,
    project,
    host,
    given,
    parts,
    project.warningsAreErrors,
    openMovesAreErrors,
    true,
  );
}
