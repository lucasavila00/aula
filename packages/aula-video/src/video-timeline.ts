// The one model of a video (#1130): its chapters, their rows, the findings on each row, the notes
// and the pace. `aula check`, `aula timeline` and `aula preview` read it. It runs the order pass
// and times the chapters on the narrator's clock at the same time (`checkTimed`); with no error,
// it runs each one time with `lint: true` (no frames): the seconds of the rows, the pace and the
// timing warnings come from that run. `aula check` times the cues on the predicted clock
// (`predictedClock`, #1362), `aula timeline` on the clocks of the voices of the run.

import { DEFAULT_VOICE, NARRATORS, renderChapter, type AulaChapter, type AulaVideo, type Voice } from "@beff/aula-core";
import { chapterNames, type Host } from "@beff/aula-core/run";
import {
  timeline as rowsOf,
  videoPace,
  type ChapterText,
  type Location,
  type Narration,
  type Pace,
  type ScriptCue,
  type TimelineRow as EngineRow,
} from "@beff/aula-core/text";
import type { Narrators } from "@beff/aula-narration";
import { paragraphCue } from "./chapters.ts";
import { checkTimed, type Clocked, clockPredicted, clockWithUnclear, narrationAt, type Pause } from "./check.ts";
import { chapterTargets, targetChapters } from "./preview.ts";
import { type Diagnostic, isError } from "./diagnostics.ts";
import { providerNotes, type ScriptUnclear, type WordNote, wordNotes } from "./notes.ts";
import { twoTimelines } from "./timelines.ts";
import { projectNarrator } from "./voice.ts";

/** One row of the timeline of a chapter: a paragraph, a `say`, a move (`show`, or `open` when it
 * has no function) or an `embed`, with the findings and the unclear words that it owns. */
export interface ChapterRow {
  kind: EngineRow["kind"];
  line: number;
  col: number;
  /** Seconds from the start of the chapter, or null when the chapter is not timed. */
  seconds: number | null;
  /** The words of a `say`, or the note of a move or an `embed`. Empty for a paragraph. */
  text: string;
  /** `show` and `open`: the timing as written (`25%`, `2s`). */
  timing?: string;
  /** `paragraph`: the notes of the kit, in order (`mechanism`, `sources`). */
  notes?: [key: string, values: string[]][];
  /** `embed`: the file and the length of the clip. */
  clip?: { path: string; length: string };
  /** `show`, `open` and `embed`: the name of its still in `preview` (`L0131`, `E0020`). */
  still?: string;
  findings: Diagnostic[];
  unclear: WordNote[];
}

/** One chapter of the timeline. */
export interface ChapterTimeline {
  name: string;
  heading: string;
  /** The chapter module, from the working directory. */
  file: string;
  metaphor: string;
  camera: AulaChapter["camera"];
  /** The length of the chapter, or null when it is not timed. */
  seconds: number | null;
  /** The findings and the notes of the chapter that no row owns. */
  findings: Diagnostic[];
  notes: WordNote[];
  rows: ChapterRow[];
  /** The pace of the chapter, or null: not timed, not counted, or only one paragraph. */
  pace: Pace | null;
  /** `<chapter>:<line>`: the line whose paragraph the rows are. */
  line?: number;
}

/** The model of a video: what `aula timeline --json` prints. */
export interface VideoTimeline {
  /** The id of the video, as in `check --json`. */
  name: string;
  title: string;
  storyboard: string;
  /** The voice of the run (`--voice`, or the narrator that the video recommends). */
  voice: Voice;
  errors: number;
  warnings: number;
  openMoves: number;
  /** The counts of the chapters that are not in the scope. */
  others: { errors: number; warnings: number };
  /** The findings and the notes of the video: no chapter owns them. */
  findings: Diagnostic[];
  notes: WordNote[];
  chapters: ChapterTimeline[];
  /** The pace of the video (of its chapters in the scope), or null. */
  video: Pace | null;
}

/** One chapter run on the clock of one voice, with no frames. */
interface ClockRun {
  /** The narration on the clock of the picture, or undefined when the run failed. */
  narration: Narration | undefined;
  moves: readonly number[];
  pace: Pace | undefined;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

/** The runs of the chapters on one clock, the unclear words of each cue (null when the clock
 * stopped), and the cue-no-spoken finding of each cue with no spoken words, by chapter: such a cue
 * stops the clock, and then there are no runs. */
interface Clock {
  runs: Map<number, ClockRun>;
  unclear: ScriptUnclear | null;
  unspoken: ReadonlyMap<number, Diagnostic[]>;
}

/** The chapters of `only` (all when null) that have a clock: not the title card. */
function timedChapters(project: AulaVideo, only: readonly number[] | null): number[] {
  return (only ?? chapterNames(project).map((_, i) => i)).filter((i) => i > 0);
}

/** The cues of chapters `only` on the clock of one voice, or null when no chapter has a clock. */
export interface VoiceClock {
  voice: Voice;
  clocked: Clocked | null;
}

/** How the cues of a video are timed: on the clocks of the voices of the run (`voiceClocks`, the
 * clock of the sound), or on the predicted clock (`predictedClock`, the duration predictor alone). */
export type Clocks = (
  narrators: Narrators,
  project: AulaVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null,
  voice: Voice,
) => Promise<VoiceClock[]>;

/** The clocks of the voices of a run: the cues on the clock of `voice`, and also on the clock of
 * aula-voice when `voice` is another voice: a viewer can get either (a viewer can pick aula-voice
 * in the player). The project's voice is clocked first and aula-voice after it (#1365): a non-aula
 * timing carries the aula clock of its cue, and `keepingCueTimes` serves the aula lookup from it,
 * so the aula clock of a Phonon project enqueues no task. The cues of the first voice fill the
 * pool, so it loses no parallelism. `aula timeline` times the cues with it; `aula check` uses
 * `predictedClock` instead (#1362), which has one clock and nothing to sequence. */
export const voiceClocks: Clocks = async (narrators, project, host, cues, only, voice) => {
  const names = chapterNames(project);
  const clocks: VoiceClock[] = [];
  for (const each of new Set<Voice>([voice, DEFAULT_VOICE])) {
    const narrator = await projectNarrator(narrators, project, each, host);
    if (timedChapters(project, only).length === 0) clocks.push({ voice: each, clocked: null });
    else clocks.push({ voice: each, clocked: await clockWithUnclear(narrator, cues, only, names) });
  }
  return clocks;
};

/** The predicted clock of a run (#1362): the cues on the clock of aula-voice's duration predictor
 * alone, whatever the voice of the run. No sound is made and no other voice runs, so only
 * aula-voice's weight file is needed. `aula check` times the cues with it. */
export const predictedClock: Clocks = async (narrators, project, host, cues, only, voice) => {
  const names = chapterNames(project);
  const narrator = await projectNarrator(narrators, project, DEFAULT_VOICE, host);
  const clocked = timedChapters(project, only).length === 0 ? null : await clockPredicted(narrator, cues, only, names);
  return [{ voice, clocked }];
};

/** The runs of chapters `only` (all when null) on one clock, and the unclear words of each cue. */
function clockRuns(
  project: AulaVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null,
  clocked: Clocked | null,
): Clock {
  const runs = new Map<number, ClockRun>();
  if (clocked === null) return { runs, unclear: cues.map((chapter) => chapter.map(() => [])), unspoken: new Map() };
  const { narrations, unclear, unspoken } = clocked;
  if (unspoken.size > 0) return { runs, unclear: null, unspoken };
  for (const index of timedChapters(project, only)) {
    const run = renderChapter(project, index, { host, narration: narrationAt(narrations, index), lint: true });
    const value = run.ok ? run.value : undefined;
    runs.set(index, {
      narration: value?.narration,
      moves: value?.moves ?? [],
      pace: value?.pace,
      errors: run.diagnostics.filter(isError),
      warnings: run.diagnostics.filter((d) => !isError(d)),
    });
  }
  return { runs, unclear, unspoken };
}

/** The runs on the clocks of the run. The rows, the pace and the errors are those of the first
 * voice. A timing warning of one timeline only names its voice (`twoTimelines`). The unclear words
 * come from aula-voice's clock. */
function timeVoices(
  project: AulaVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null,
  clocks: readonly VoiceClock[],
): Clock {
  const timelines = clocks.map(({ voice, clocked }) => ({ voice, ...clockRuns(project, host, cues, only, clocked) }));
  const [first, second] = timelines;
  if (first === undefined) throw new Error("timeVoices: no timeline");
  if (second === undefined || first.unspoken.size > 0) return first;
  if (second.unspoken.size > 0) return second;
  const runs = new Map(
    [...first.runs].map(([index, run]) => {
      const other = second.runs.get(index)?.warnings ?? [];
      const warnings = twoTimelines(
        { voice: first.voice, warnings: run.warnings },
        { voice: second.voice, warnings: other },
      );
      return [index, { ...run, warnings }];
    }),
  );
  return { runs, unclear: second.unclear, unspoken: new Map() };
}

/** The index of the row of `rows` that owns a finding at `at`: the last row of its file whose
 * line is at or before its line. A move function is below its `show` line and before the next
 * row, so a finding inside it goes to its move. Undefined when no row is there. */
export function rowAt(rows: readonly Pick<EngineRow, "place">[], at: Location | undefined): number | undefined {
  if (at === undefined) return undefined;
  let found: number | undefined;
  let line = -1;
  rows.forEach((row, i) => {
    const place = row.place;
    if (place !== undefined && place.file === at.file && place.line <= at.line && place.line >= line) {
      found = i;
      line = place.line;
    }
  });
  return found;
}

/** The place of a note (`file:line`), or undefined for the title. */
function notePlace(note: WordNote): Location | undefined {
  if (note.place === null) return undefined;
  const colon = note.place.lastIndexOf(":");
  const line = Number(note.place.slice(colon + 1));
  return colon > 0 && Number.isInteger(line) ? { file: note.place.slice(0, colon), line, col: 0 } : undefined;
}

/** The name of the still of a row in `preview`: `L0131` for a move, `E0020` for an `embed`. */
function stillName(row: EngineRow): string | undefined {
  const line = String(row.place?.line ?? 0).padStart(4, "0");
  if (row.kind === "show" || row.kind === "open") return `L${line}`;
  return row.kind === "embed" ? `E${line}` : undefined;
}

/** The model row of an engine row, with no findings yet. */
export function timelineRow(row: EngineRow): ChapterRow {
  const still = stillName(row);
  return {
    kind: row.kind,
    line: row.place?.line ?? 0,
    col: row.place?.col ?? 0,
    seconds: row.seconds ?? null,
    text: row.text,
    ...(row.kind === "show" || row.kind === "open" ? { timing: row.timing } : {}),
    ...(row.kind === "paragraph" ? { notes: row.notes.map((n): [string, string[]] => [n.key, n.values]) } : {}),
    ...(row.clip === undefined ? {} : { clip: { path: row.clip.path, length: row.clip.length } }),
    ...(still === undefined ? {} : { still }),
    findings: [],
    unclear: [],
  };
}

/** The rows of paragraph `cue` (1 is the first) of `rows`: from its paragraph row to the next. */
function paragraphRows(rows: readonly ChapterRow[], cue: number): ChapterRow[] {
  let k = 0;
  return rows.filter((row) => {
    if (row.kind === "paragraph") k += 1;
    return k === cue;
  });
}

/** The model of `project` with the voice `voice`, for the targets `given` (`<chapter>` or
 * `<chapter>:<line>`; every chapter when none), with the cues timed by `clocks`. Every finding is
 * in one place: on its row, on its chapter, or on the video. With an error in the chapters (or a
 * cue with no spoken words), it does not time them: the rows have no seconds and the chapters no
 * pace. A `<chapter>:<line>` target has only the rows of the paragraph of that line, and no pace.
 * The counts are those of the chapters of the targets. Throws Problems for a wrong target. The cues
 * go to the narrator during the order pass, which calls `pause` before each chapter. */
export async function videoTimeline(
  narrators: Narrators,
  project: AulaVideo,
  host: Host,
  voice: Voice,
  given: readonly string[],
  pause: Pause,
  clocks: Clocks,
): Promise<VideoTimeline> {
  const targets = chapterTargets(project, given);
  const only = targetChapters(targets, given);
  const {
    checked,
    cues,
    timed: timedClocks,
  } = await checkTimed(project, host, only, pause, (script) => clocks(narrators, project, host, script, only, voice));
  const timed = timedClocks === null ? null : timeVoices(project, host, cues, only, timedClocks);
  const unspoken = timed?.unspoken ?? new Map<number, Diagnostic[]>();
  const names = chapterNames(project);
  const notes = [
    ...wordNotes(cues, only, timed?.unclear ?? null),
    ...providerNotes(cues, only, NARRATORS[voice].provider),
  ];
  const video: VideoTimeline = {
    name: project.id,
    title: project.title,
    storyboard: project.storyboard,
    voice,
    errors: checked.errors,
    warnings: checked.warnings,
    openMoves: checked.open,
    others: checked.others,
    findings: [...checked.video, ...(checked.chapters.get(0) ?? []), ...(unspoken.get(0) ?? [])],
    notes: [],
    chapters: [],
    video: null,
  };
  video.errors += unspoken.get(0)?.length ?? 0;
  const indexes = [...new Set(targets.map((t) => t.index).filter((i) => i > 0))];
  const chapters = new Map<number, { chapter: ChapterTimeline; rows: EngineRow[]; text: ChapterText | undefined }>();
  for (const index of indexes) {
    const read = checked.texts[index - 1];
    const text = read !== undefined && !checked.unloaded.has(index) ? read : undefined;
    const run = timed?.runs.get(index);
    const rows = text === undefined ? [] : rowsOf(run?.narration, text, run?.moves ?? []);
    const chapter: ChapterTimeline = {
      name: names[index] ?? "",
      heading: text?.heading ?? "",
      file: text?.place?.file ?? "",
      metaphor: text?.metaphor ?? "",
      camera: project.chapters[index - 1]?.camera ?? "off",
      seconds: run?.narration === undefined ? null : run.narration.endFrame / run.narration.sampleRate,
      findings: [],
      notes: [],
      rows: rows.map(timelineRow),
      pace: run?.pace ?? null,
    };
    const errors = [...(run?.errors ?? []), ...(unspoken.get(index) ?? [])];
    const findings = [...(checked.chapters.get(index) ?? []), ...errors, ...(run?.warnings ?? [])];
    video.errors += errors.length;
    video.warnings += run?.warnings.length ?? 0;
    for (const d of findings) {
      const at = rowAt(rows, d.location);
      (at === undefined ? chapter.findings : (chapter.rows[at]?.findings ?? chapter.findings)).push(d);
    }
    chapters.set(index, { chapter, rows, text });
  }
  for (const note of notes) {
    const at = notePlace(note);
    const owner = [...chapters.values()].flatMap(({ chapter, rows, text }) => {
      if (at === undefined) return [];
      if (text?.place?.file === at.file && text.place.line === at.line) return [chapter.notes];
      const row = rows.findIndex(
        (r) => r.kind === "paragraph" && r.place?.file === at.file && r.place.line === at.line,
      );
      const owned = chapter.rows[row];
      return owned === undefined ? [] : [owned.unclear];
    })[0];
    (owner ?? video.notes).push(note);
  }
  for (const target of targets) {
    const entry = chapters.get(target.index);
    if (entry === undefined) continue;
    const { chapter, text } = entry;
    if (target.line === null || text === undefined) {
      video.chapters.push(chapter);
      continue;
    }
    const cue = paragraphCue(text, target.name, target.line);
    video.chapters.push({ ...chapter, line: target.line, rows: paragraphRows(chapter.rows, cue), pace: null });
  }
  const paces = video.chapters.flatMap((c) => (c.pace === null ? [] : [c.pace]));
  video.video = paces.length === 0 ? null : videoPace(paces);
  return video;
}
