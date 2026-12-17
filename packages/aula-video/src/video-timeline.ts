// The one model of a video: its chapters, their items, the findings on each item, the notes
// and the pace. `aula check` and `aula timeline` read it (`aula preview` times its cues on the
// same clock). It runs the order pass and times the chapters at the same time (`checkTimed`);
// with no error, it runs each one time with `lint: true` (no frames): the seconds of the items, the
// pace and the timing warnings come from that run. All three commands time the cues only with the
// predicted clock (`predictedClock`): aula-voice's duration predictor alone, whatever the voice of
// the run. No sound is made and no other voice runs. The engine joins what the runs give
// (`video-check`) and writes its texts.

import type { Capabilities, Capability } from "@beff/diy";
import { DEFAULT_VOICE, renderChapter, type ResolvedVideo } from "@beff/aula";
import {
  chapterNames,
  type Host,
  type EngineClient,
  isError,
  NARRATION_LANGUAGES,
  type NarrationLanguage,
  type NarrationLanguageInfo,
  type CheckedChapter,
  type CheckedVideo,
  type CheckTarget,
  type DrawnTimeline,
  type Pace,
  type ScriptCue,
  type UnclearWord,
  type Diagnostic,
  getEngineMemoized,
  planned,
  getTaggerMemoized,
  type AssetsCapability,
  type RunStorageCapability,
} from "aula-engine";
import type { Narrators } from "aula-voice";
import { checkTimed, type Clocked, clockPredicted, narrationAt, type Pause } from "./check.ts";

import { projectNarrator } from "aula-voice";

/** The narrators of each voice: the entry gives them. */
type NarratorCapability = Capability<"narrator", Narrators>;

/** What the model of a video uses: aula's files, the values of the run and the narrators. */
type TimelineCapabilities = Capabilities<AssetsCapability | NarratorCapability | RunStorageCapability>;

/** The model of a video: what `aula timeline --json` prints. */
export type VideoTimeline = CheckedVideo;

/** True when the narration language has data for the word notes: an ambiguous list. A tag with
 * no registry row (only reachable past the type) has none. */
function hasWordData(language: NarrationLanguage): boolean {
  const row: NarrationLanguageInfo | null | undefined = NARRATION_LANGUAGES[language];
  return row?.ambiguousList ?? false;
}

/** One chapter run on the predicted clock, with no frames. */
interface ClockRun {
  /** The timeline of the run, or undefined when the run failed. */
  timeline: DrawnTimeline | undefined | null;
  pace: Pace | undefined | null;
  errors: Diagnostic[];
  warnings: Diagnostic[];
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
  client: EngineClient,
  narrators: Narrators,
  project: ResolvedVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<Clocked | null | undefined> {
  if (timedChapters(project, only).length === 0) return null;
  const narrator = await projectNarrator(narrators, project, DEFAULT_VOICE, host);
  return clockPredicted(client, project.language, narrator, cues, only);
}

/** The runs of chapters `only` (all when null) on one clock, and the unclear words of each cue. */
function clockRuns(
  project: ResolvedVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
  clocked: Clocked | null | undefined,
): Clock {
  const runs = new Map<number, ClockRun>();
  if (clocked == null) return { runs, unclear: cues.map((chapter) => chapter.map(() => [])), unspoken: new Map() };
  const { narrations, unclear, unspoken } = clocked;
  if (unspoken.size > 0) return { runs, unclear: null, unspoken };
  for (const index of timedChapters(project, only)) {
    const run = renderChapter(project, index, { host, narration: narrationAt(narrations, index), lint: true });
    const value = run.ok ? run.value : undefined;
    runs.set(index, {
      timeline: value?.timeline,
      pace: value?.pace,
      errors: run.diagnostics.filter(isError),
      warnings: run.diagnostics.filter((d) => !isError(d)),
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
 * go to the narrator during the order pass, which calls `pause` before each chapter. */
export async function videoTimeline(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  pause: Pause,
  parts: readonly Diagnostic[],
  warningsAreErrors: boolean,
): Promise<VideoTimeline> {
  const client = await getEngineMemoized(capabilities);
  const { targets, chapters: wanted } = planned(client, () =>
    client.engine.runTargets(chapterNames(project), [...given], false),
  );
  const only = wanted == null ? null : [...wanted];
  const {
    checked,
    cues,
    timed: clocked,
  } = await checkTimed(
    client,
    project,
    host,
    only,
    pause,
    (script) => predictedClock(client, capabilities.narrator, project, host, script, only),
    parts,
  );
  const timed = clocked == null ? null : clockRuns(project, host, cues, only, clocked);
  // The length of a drawn chapter comes with its captions, whose line breaks may need a tagger.
  if (timed != null) await getTaggerMemoized(capabilities, project.language);
  const unspoken = timed?.unspoken ?? new Map<number, Diagnostic[]>();
  const names = chapterNames(project);
  const indexes = [...new Set(targets.map((t) => t.chapter).filter((i) => i > 0))];
  const chapters: CheckedChapter[] = indexes.map((index) => {
    const read = checked.texts[index - 1];
    const text = read != null && !checked.unloaded.has(index) ? read : undefined;
    const run = timed?.runs.get(index);
    return {
      name: names[index] ?? "",
      ...(text == null ? {} : { text }),
      camera: project.chapters[index - 1]?.camera ?? "off",
      findings: [
        ...(checked.chapters.get(index) ?? []),
        ...(run?.errors ?? []),
        ...(unspoken.get(index) ?? []),
        ...(run?.warnings ?? []),
      ],
      ...(run?.timeline == null ? {} : { timeline: run.timeline }),
      ...(run?.pace == null ? {} : { pace: run.pace }),
    };
  });
  const checkTargets: CheckTarget[] = targets.flatMap((target) => {
    const chapter = indexes.indexOf(target.chapter);
    if (chapter < 0) return [];
    const text = chapters[chapter]?.text;
    const { line } = target;
    if (line == null || text == null) return [{ chapter }];
    return [{ chapter, line, cue: planned(client, () => client.engine.paragraphCue(text, target.name, line)) }];
  });
  const unclear = timed?.unclear;
  return client.engine.videoCheck(chapters, {
    name: project.id,
    title: project.title,
    storyboard: project.storyboard ?? "",
    voice: DEFAULT_VOICE,
    findings: [...checked.video, ...(checked.chapters.get(0) ?? []), ...(unspoken.get(0) ?? [])],
    openMoves: checked.open,
    targets: checkTargets,
    script: cues,
    ...(only == null ? {} : { scope: Uint32Array.from(only) }),
    ...(unclear == null ? {} : { unclear: unclear.map((chapter) => chapter.map((cue) => [...cue])) }),
    language: project.language,
    wordData: hasWordData(project.language),
    warningsAreErrors,
  });
}

/** The model of `aula check` of `project` for the targets `given` (every chapter when none):
 * `videoTimeline`, with each warning as an error when the root's `warningsAreErrors` is true.
 * `aula check` prints it, and every command that builds output (`site`, `export`) runs it first
 * and stops on an error (ADR 10). */
export function checkModel(
  capabilities: TimelineCapabilities,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  pause: Pause,
  parts: readonly Diagnostic[],
): Promise<VideoTimeline> {
  return videoTimeline(capabilities, project, host, given, pause, parts, project.warningsAreErrors);
}
