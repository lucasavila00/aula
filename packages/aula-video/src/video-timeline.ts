// The one model of a video (#1130): its chapters, their items, the findings on each item, the notes
// and the pace. `aula check` and `aula timeline` read it (`aula preview` times its cues on the
// same clock). It runs the order pass and times the chapters at the same time (`checkTimed`);
// with no error, it runs each one time with `lint: true` (no frames): the seconds of the items, the
// pace and the timing warnings come from that run. All three commands time the cues only with the
// predicted clock (`predictedClock`, #1362, #1384): aula-voice's duration predictor alone, whatever
// the voice of the run. No sound is made and no other voice runs.

import { DEFAULT_VOICE, renderChapter, type AulaChapter, type ResolvedVideo, type Voice } from "@beff/aula-core";
import { chapterNames, type Host } from "@beff/aula-core/run";
import {
  timeline as engineTimeline,
  videoPace,
  type ChapterText,
  type Location,
  type Narration,
  type Pace,
  type ScriptCue,
  type TimelineEntry as EngineItem,
} from "@beff/aula-core/text";
import type { Narrators } from "@beff/aula-narration";
import { paragraphCue } from "./chapters.ts";
import { checkTimed, type Clocked, clockPredicted, narrationAt, type Pause } from "./check.ts";
import { chapterTargets, targetChapters } from "./preview.ts";
import { type Diagnostic, isError } from "./diagnostics.ts";
import { providerNotes, type ScriptUnclear, type WordNote, wordNotes } from "./notes.ts";
import { projectNarrator } from "./voice.ts";

/** One item of the timeline of a chapter: a paragraph, a `say`, a move (`show`, or `open` when it
 * has no function) or an `embed`, with the findings and the unclear words that it owns. */
export interface ChapterItem {
  kind: EngineItem["kind"];
  line: number;
  col: number;
  /** Seconds from the start of the chapter, or null when the chapter is not timed. */
  seconds: number | null | undefined;
  /** The words of a `say`, or the note of a move or an `embed`. Empty for a paragraph. */
  text: string;
  /** `show` and `open`: the timing as written (`25%`, `2s`). */
  timing?: string | null | undefined;
  /** `paragraph`: the notes of the kit, in order (`mechanism`, `sources`). */
  notes?: [key: string, values: string[]][] | null | undefined;
  /** `embed`: the file and the length of the clip. */
  clip?: { path: string; length: string } | null | undefined;
  /** `show`, `open` and `embed`: the name of its still in `preview` (`L0131`, `E0020`). */
  still?: string | null | undefined;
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
  seconds: number | null | undefined;
  /** The findings and the notes of the chapter that no item owns. */
  findings: Diagnostic[];
  notes: WordNote[];
  items: ChapterItem[];
  /** The pace of the chapter, or null: not timed, not counted, or only one paragraph. */
  pace: Pace | null | undefined;
  /** `<chapter>:<line>`: the line whose paragraph the items are. */
  line?: number | null | undefined;
}

/** The model of a video: what `aula timeline --json` prints. */
export interface VideoTimeline {
  /** The id of the video, as in `check --json`. */
  name: string;
  title: string;
  storyboard: string;
  /** aula-voice (`aula/aula`): the voice whose durations time `check`, `timeline` and `preview`. */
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
  video: Pace | null | undefined;
}

/** One chapter run on the predicted clock, with no frames. */
interface ClockRun {
  /** The narration on the clock of the picture, or undefined when the run failed. */
  narration: Narration | undefined | null;
  moves: readonly number[];
  pace: Pace | undefined | null;
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

/** The runs of the chapters on one clock, the unclear words of each cue (null when the clock
 * stopped), and the cue-no-spoken finding of each cue with no spoken words, by chapter: such a cue
 * stops the clock, and then there are no runs. */
interface Clock {
  runs: Map<number, ClockRun>;
  unclear: ScriptUnclear | null | undefined;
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
  narrators: Narrators,
  project: ResolvedVideo,
  host: Host,
  cues: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<Clocked | null | undefined> {
  if (timedChapters(project, only).length === 0) return null;
  const names = chapterNames(project);
  const narrator = await projectNarrator(narrators, project, DEFAULT_VOICE, host);
  return clockPredicted(narrator, cues, only, names);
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
      narration: value?.narration,
      moves: value?.moves ?? [],
      pace: value?.pace,
      errors: run.diagnostics.filter(isError),
      warnings: run.diagnostics.filter((d) => !isError(d)),
    });
  }
  return { runs, unclear, unspoken };
}

/** The index of the item of `items` that owns a finding at `at`: the last item of its file whose
 * line is at or before its line. A move function is below its `show` line and before the next
 * item, so a finding inside it goes to its move. Undefined when no item is there. */
export function itemAt(
  items: readonly Pick<EngineItem, "place">[],
  at: Location | undefined | null,
): number | undefined | null {
  if (at == null) return undefined;
  let found: number | undefined | null;
  let line = -1;
  items.forEach((item, i) => {
    const place = item.place;
    if (place != null && place.file === at.file && place.line <= at.line && place.line >= line) {
      found = i;
      line = place.line;
    }
  });
  return found;
}

/** The place of a note (`file:line`), or undefined for the title. */
function notePlace(note: WordNote): Location | undefined | null {
  if (note.place == null) return undefined;
  const colon = note.place.lastIndexOf(":");
  const line = Number(note.place.slice(colon + 1));
  return colon > 0 && Number.isInteger(line) ? { file: note.place.slice(0, colon), line, col: 0 } : undefined;
}

/** The name of the still of an item in `preview`: `L0131` for a move, `E0020` for an `embed`. */
function stillName(item: EngineItem): string | undefined | null {
  const line = String(item.place?.line ?? 0).padStart(4, "0");
  if (item.kind === "show" || item.kind === "open") return `L${line}`;
  return item.kind === "embed" ? `E${line}` : undefined;
}

/** The model item of an engine item, with no findings yet. */
export function timelineItem(item: EngineItem): ChapterItem {
  const still = stillName(item);
  const timing = item.kind === "show" || item.kind === "open" ? item.timing : undefined;
  return {
    kind: item.kind,
    line: item.place?.line ?? 0,
    col: item.place?.col ?? 0,
    seconds: item.seconds == null ? null : item.seconds,
    text: item.text,
    ...(timing == null ? {} : { timing }),
    ...(item.kind === "paragraph" ? { notes: item.notes.map((n): [string, string[]] => [n.key, n.values]) } : {}),
    ...(item.clip == null ? {} : { clip: { path: item.clip.path, length: item.clip.length } }),
    ...(still == null ? {} : { still }),
    findings: [],
    unclear: [],
  };
}

/** The items of paragraph `cue` (1 is the first) of `items`: from its paragraph item to the next. */
function paragraphItems(items: readonly ChapterItem[], cue: number): ChapterItem[] {
  let k = 0;
  return items.filter((item) => {
    if (item.kind === "paragraph") k += 1;
    return k === cue;
  });
}

/** The model of `project`, for the targets `given` (`<chapter>` or `<chapter>:<line>`; every
 * chapter when none), with the cues timed only with aula-voice's durations. Every finding is
 * in one place: on its item, on its chapter, or on the video. With an error in the chapters (or a
 * cue with no spoken words), it does not time them: the items have no seconds and the chapters no
 * pace. A `<chapter>:<line>` target has only the items of the paragraph of that line, and no pace.
 * The counts are those of the chapters of the targets. Throws Problems for a wrong target. The cues
 * go to the narrator during the order pass, which calls `pause` before each chapter. */
export async function videoTimeline(
  narrators: Narrators,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  pause: Pause,
): Promise<VideoTimeline> {
  const targets = chapterTargets(project, given);
  const only = targetChapters(targets, given);
  const {
    checked,
    cues,
    timed: clocked,
  } = await checkTimed(project, host, only, pause, (script) => predictedClock(narrators, project, host, script, only));
  const timed = clocked == null ? null : clockRuns(project, host, cues, only, clocked);
  const unspoken = timed?.unspoken ?? new Map<number, Diagnostic[]>();
  const names = chapterNames(project);
  // A pt-BR or an es-419 cue has no notes (#1429, #1418, #1416 decision 5): eSpeak NG reads every
  // word by its rules (no dictionary to miss), the ambiguous list is English, and only the
  // aula-voice of the language speaks it (no second provider to miss a reading).
  const notes =
    project.language === "pt-BR" || project.language === "es-419"
      ? []
      : [...wordNotes(cues, only, timed?.unclear), ...providerNotes(cues, only)];
  const video: VideoTimeline = {
    name: project.id,
    title: project.title,
    storyboard: project.storyboard ?? "",
    voice: DEFAULT_VOICE,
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
  const chapters = new Map<
    number,
    { chapter: ChapterTimeline; items: EngineItem[]; text: ChapterText | undefined | null }
  >();
  for (const index of indexes) {
    const read = checked.texts[index - 1];
    const text = read != null && !checked.unloaded.has(index) ? read : undefined;
    const run = timed?.runs.get(index);
    const items = text == null ? [] : engineTimeline(run?.narration, text, run?.moves ?? []);
    const chapter: ChapterTimeline = {
      name: names[index] ?? "",
      heading: text?.heading ?? "",
      file: text?.place?.file ?? "",
      metaphor: text?.metaphor ?? "",
      camera: project.chapters[index - 1]?.camera ?? "off",
      seconds: run?.narration == null ? null : run.narration.endFrame / run.narration.sampleRate,
      findings: [],
      notes: [],
      items: items.map(timelineItem),
      pace: run?.pace == null ? null : run?.pace,
    };
    const errors = [...(run?.errors ?? []), ...(unspoken.get(index) ?? [])];
    const findings = [...(checked.chapters.get(index) ?? []), ...errors, ...(run?.warnings ?? [])];
    video.errors += errors.length;
    video.warnings += run?.warnings.length ?? 0;
    for (const d of findings) {
      const at = itemAt(items, d.location);
      (at == null ? chapter.findings : (chapter.items[at]?.findings ?? chapter.findings)).push(d);
    }
    chapters.set(index, { chapter, items, text });
  }
  for (const note of notes) {
    const at = notePlace(note);
    const owner = [...chapters.values()].flatMap(({ chapter, items, text }) => {
      if (at == null) return [];
      if (text?.place?.file === at.file && text.place.line === at.line) return [chapter.notes];
      const item = items.findIndex(
        (r) => r.kind === "paragraph" && r.place?.file === at.file && r.place.line === at.line,
      );
      const owned = chapter.items[item];
      return owned == null ? [] : [owned.unclear];
    })[0];
    (owner ?? video.notes).push(note);
  }
  for (const target of targets) {
    const entry = chapters.get(target.index);
    if (entry == null) continue;
    const { chapter, text } = entry;
    if (target.line == null || text == null) {
      video.chapters.push(chapter);
      continue;
    }
    const cue = paragraphCue(text, target.name, target.line);
    video.chapters.push({ ...chapter, line: target.line, items: paragraphItems(chapter.items, cue), pace: null });
  }
  const paces = video.chapters.flatMap((c) => (c.pace == null ? [] : [c.pace]));
  video.video = paces.length === 0 ? null : videoPace(paces);
  return video;
}
