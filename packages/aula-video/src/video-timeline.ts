// The one model of a video (#1130): its chapters, their rows, the findings on each row, the notes
// and the pace. `aula check`, `aula timeline` and `aula preview` read it. It runs the order pass
// (`checkProject`); with no error, it times the chapters on the narrator's clock and runs each
// one time with `lint: true` (no frames): the seconds of the rows, the pace and the timing
// warnings come from that run.

import { DEFAULT_VOICE, NARRATORS, renderChapter, type AulaChapter, type AulaVideo, type Voice } from "@beff/aula-core";
import { chapterNames, type Host } from "@beff/aula-core/run";
import {
  narrationScript,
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
import { checkProject, type CheckClock, clockWithUnclear, narrationAt } from "./check.ts";
import { type Diagnostic, isError } from "./diagnostics.ts";
import { providerNotes, type ScriptUnclear, type WordNote, wordNotes } from "./notes.ts";
import { twoTimelines } from "./timelines.ts";
import { projectNarrator } from "./voice.ts";

/** One row of the timeline of a chapter: a paragraph, a `say`, a move (`show`, or `open` when it
 * has no function) or an `embed`, with the findings and the unclear words that it owns. */
export interface TimelineRow {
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
  rows: TimelineRow[];
  pace: Pace | null;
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

/** The runs of chapters `only` (all when null) on the clock of `narrator`, and the unclear words
 * of each cue. */
async function clockRuns(
  narrator: CheckClock,
  project: AulaVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null,
): Promise<{ runs: Map<number, ClockRun>; unclear: ScriptUnclear }> {
  const names = chapterNames(project);
  const indexes = (only ?? names.map((_, i) => i)).filter((i) => i > 0);
  const runs = new Map<number, ClockRun>();
  if (indexes.length === 0) return { runs, unclear: cues.map((chapter) => chapter.map(() => [])) };
  const { narrations, unclear } = await clockWithUnclear(narrator, cues, only, names);
  for (const index of indexes) {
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
  return { runs, unclear };
}

/** The runs on the clock of `voice`, and also on the clock of aula-voice when `voice` is another
 * voice: a viewer can get either (a page that cannot run the voice plays aula-voice). The rows,
 * the pace and the errors are those of `voice`. A timing warning of one timeline only names its
 * voice (`twoTimelines`). The unclear words come from aula-voice's clock. The cues of both voices
 * go to the pool at once, before it reads either clock. */
async function timeVoices(
  narrators: Narrators,
  project: AulaVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null,
  voice: Voice,
): Promise<{ runs: Map<number, ClockRun>; unclear: ScriptUnclear }> {
  const timelines = await Promise.all(
    [...new Set<Voice>([voice, DEFAULT_VOICE])].map(async (each) => {
      const narrator = await projectNarrator(narrators, project, each, host);
      return { voice: each, ...(await clockRuns(narrator, project, host, cues, only)) };
    }),
  );
  const [first, second] = timelines;
  if (first === undefined) throw new Error("timeVoices: no timeline");
  if (second === undefined) return first;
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
  return { runs, unclear: second.unclear };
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
function modelRow(row: EngineRow): TimelineRow {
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

/** One chapter drawn on `narration` (the narration on the clock of the picture) with `moves`
 * (the frame where each move started), with no findings: the view of a drawing. */
export function drawnChapter(
  project: AulaVideo,
  index: number,
  text: ChapterText,
  narration: Narration,
  moves: readonly number[],
): ChapterTimeline {
  return {
    name: chapterNames(project)[index] ?? "",
    heading: text.heading,
    file: text.place?.file ?? "",
    metaphor: text.metaphor,
    camera: project.chapters[index - 1]?.camera ?? "off",
    seconds: narration.endFrame / narration.sampleRate,
    findings: [],
    notes: [],
    rows: rowsOf(narration, text, moves).map(modelRow),
    pace: null,
  };
}

/** The model of `project` for chapters `only` (all when null) with the voice `voice`. Every
 * finding is in one place: on its row, on its chapter, or on the video. With an error in the
 * chapters, it does not time them: the rows have no seconds and the chapters no pace. Throws
 * Problems for a cue with no spoken words. */
export async function videoTimeline(
  narrators: Narrators,
  project: AulaVideo,
  host: Host,
  voice: Voice,
  only: readonly number[] | null,
): Promise<VideoTimeline> {
  const checked = checkProject(project, host, only);
  const cues = narrationScript(project, checked.texts);
  const timed = checked.errors === 0 ? await timeVoices(narrators, project, host, cues, only, voice) : null;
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
    findings: [...checked.video, ...(checked.chapters.get(0) ?? [])],
    notes: [],
    chapters: [],
    video: null,
  };
  const indexes = (only ?? names.map((_, i) => i)).filter((i) => i > 0);
  const engineRows: EngineRow[][] = [];
  for (const index of indexes) {
    const text = checked.texts[index - 1];
    const run = timed?.runs.get(index);
    const loaded = text !== undefined && !checked.unloaded.has(index);
    const rows = loaded ? rowsOf(run?.narration, text, run?.moves ?? []) : [];
    const chapter: ChapterTimeline = {
      name: names[index] ?? "",
      heading: loaded ? text.heading : "",
      file: (loaded ? text.place?.file : undefined) ?? "",
      metaphor: loaded ? text.metaphor : "",
      camera: project.chapters[index - 1]?.camera ?? "off",
      seconds: run?.narration === undefined ? null : run.narration.endFrame / run.narration.sampleRate,
      findings: [],
      notes: [],
      rows: rows.map(modelRow),
      pace: run?.pace ?? null,
    };
    const findings = [...(checked.chapters.get(index) ?? []), ...(run?.errors ?? []), ...(run?.warnings ?? [])];
    video.errors += run?.errors.length ?? 0;
    video.warnings += run?.warnings.length ?? 0;
    for (const d of findings) {
      const at = rowAt(rows, d.location);
      (at === undefined ? chapter.findings : (chapter.rows[at]?.findings ?? chapter.findings)).push(d);
    }
    video.chapters.push(chapter);
    engineRows.push(rows);
  }
  for (const note of notes) {
    const at = notePlace(note);
    const owner = video.chapters.flatMap((chapter, i) => {
      if (at === undefined) return [];
      const text = checked.texts[(indexes[i] ?? 0) - 1];
      if (text?.place?.file === at.file && text.place.line === at.line) return [chapter.notes];
      const row = (engineRows[i] ?? []).findIndex(
        (r) => r.kind === "paragraph" && r.place?.file === at.file && r.place.line === at.line,
      );
      const owned = chapter.rows[row];
      return owned === undefined ? [] : [owned.unclear];
    })[0];
    (owner ?? video.notes).push(note);
  }
  const paces = video.chapters.flatMap((c) => (c.pace === null ? [] : [c.pace]));
  video.video = paces.length === 0 ? null : videoPace(paces);
  return video;
}
