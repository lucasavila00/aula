// The text of the model of a video (`VideoTimeline`): `aula timeline`, and the lists of findings
// and notes and the count line of `aula check`. Pure functions: the callers print.

import {
  renderDiagnostic,
  type Host,
  type Location,
  type Pace,
  type PaceStretch,
  type Diagnostic,
  asErrors,
} from "aula-engine";

import { noteLine, notesLine, type WordNote } from "./notes.ts";
import type { ResolvedVideo } from "@beff/aula";
import type { Narrators } from "aula-voice";
import type { Pause } from "./check.ts";
import { type ChapterTimeline, type ChapterItem, type VideoTimeline, videoTimeline } from "./video-timeline.ts";

/** Storyboard header: `# <title>`, then the project's storyboard. */
function storyboardHeader(title: string, storyboard: string): string {
  const body = storyboard.trim();
  return body === "" ? `# ${title}\n` : `# ${title}\n\n${body}\n`;
}

/** The second column of an item: `  12.5s`, or `      -` when the chapter is not timed. */
const secondsText = (seconds: number | null | undefined): string =>
  seconds == null ? "      -" : `${seconds.toFixed(1).padStart(6)}s`;

/** The lines of one item: its line, its second, its kind and its text, and the notes of a
 * paragraph. */
function itemLines(item: ChapterItem): string[] {
  const head = `${String(item.line).padStart(5)} ${secondsText(item.seconds)}`;
  if (item.kind === "paragraph")
    return [`${head} paragraph`, ...(item.notes ?? []).map(([key, values]) => `        ${key}: ${values.join(", ")}`)];
  if (item.kind === "say") return [`${head}   say  ${item.text}`];
  if (item.kind === "embed")
    return [`${head}   embed ${item.text} (${item.clip?.path ?? ""}, ${item.clip?.length ?? ""})`];
  return [`${head}   ${item.kind} ${item.text} (${item.timing ?? ""})`];
}

/** The chapter line: the heading, its length when it is timed, and its file. */
function chapterLine(chapter: ChapterTimeline): string {
  const length = chapter.seconds == null ? "" : ` (${(Math.round(chapter.seconds * 10) / 10).toFixed(1)} s)`;
  return `${chapter.heading}${length}  ${chapter.file}`;
}

/** The indent of a finding or a note under its item: the column of the text of the items. */
const UNDER = " ".repeat(14);

/** The lines of a finding with no source block: the item or the chapter above it is the source.
 * Under an item (`itemLine`: its line), the `-->` line is there only when the line of the finding is
 * not the line of the item. */
function findingLines(d: Diagnostic, itemLine?: number | null | undefined): string[] {
  const { source: _, location, ...rest } = d;
  const shown = location == null || location.line === itemLine ? rest : { ...rest, location };
  return renderDiagnostic(shown).trimEnd().split("\n");
}

/** The findings and the notes under an item (`itemLine`: its line), a chapter or the video. */
function under(
  findings: readonly Diagnostic[],
  notes: readonly WordNote[],
  itemLine?: number | null | undefined,
): string[] {
  return [...findings.flatMap((d) => findingLines(d, itemLine)), ...notes.map(noteLine)].map((line) => UNDER + line);
}

/** True when a chapter loaded: a chapter that did not load has no file and no items. */
const loaded = (chapter: ChapterTimeline): boolean => chapter.file !== "" || chapter.items.length > 0;

/** The view of one chapter: `## name`, metaphor, camera mode, the chapter line, the findings and
 * notes of the chapter, and each item with its findings and notes under it. A chapter that did not
 * load has only its `##` line and its findings. */
function formatChapter(chapter: ChapterTimeline): string {
  const lines = loaded(chapter)
    ? [
        `## ${chapter.name}`,
        `Metaphor: ${chapter.metaphor}`,
        `Camera: ${chapter.camera}`,
        chapterLine(chapter),
        ...under(chapter.findings, chapter.notes),
        ...chapter.items.flatMap((item) => [...itemLines(item), ...under(item.findings, item.unclear, item.line)]),
      ]
    : [`## ${chapter.name}`, ...under(chapter.findings, chapter.notes)];
  return `${lines.join("\n")}\n`;
}

/** True when the chapter has a pace report: it is timed, and it is whole (not `<chapter>:<line>`). */
const hasPace = (chapter: ChapterTimeline): boolean => chapter.seconds != null && chapter.line == null;

/** `aula timeline`: the storyboard header with the findings and notes of the video, then each
 * chapter with its items, the findings under them, and its pace; then the pace of the video (of the
 * chapters that it prints), the line that counts the notes, and the count line of `aula check`.
 * With no timing (an error stopped it) or with only one paragraph, there is no pace. */
export function formatTimeline(model: VideoTimeline): string {
  const head = under(model.findings, model.notes);
  let out = storyboardHeader(model.title, model.storyboard);
  if (head.length > 0) out += `${head.join("\n")}\n`;
  for (const chapter of model.chapters) {
    out += `\n${formatChapter(chapter)}`;
    if (hasPace(chapter)) out += `\n${formatPace(chapter.pace)}`;
  }
  if (model.chapters.some(hasPace)) out += `\n## Pace of the video\n${formatPace(model.video)}`;
  out += "\n";
  const notes = notesOf(model);
  if (notes.length > 0) out += `${notesLine(notes)}\n`;
  return `${out}${countLine(model)}\n`;
}

/** `aula timeline --json`: the model, as one JSON object. */
export function timelineJson(model: VideoTimeline): string {
  return `${JSON.stringify(model, null, 2)}\n`;
}

/** The findings of the model as one list, in the order of the timeline: the video's, then for
 * each chapter its own and those of its items. */
export function findingsOf(model: VideoTimeline): Diagnostic[] {
  return [...model.findings, ...model.chapters.flatMap((c) => [...c.findings, ...c.items.flatMap((r) => r.findings)])];
}

/** The model with each warning as an error (#1409), for `aula check` when the root's
 * `warningsAreErrors` is true: every finding of the model (the video's, each chapter's and each
 * item's, from the order pass and from the timed runs alike, rules and `s.warn` alike) becomes an
 * error, the counts move with them, and the notes are
 * unchanged. `timeline` does not take this form, so only `check` changes: its text, its JSON and
 * its exit code. Applied after every pass has run, so no pass is cut short by a warning. */
export function warningsAsErrors(model: VideoTimeline): VideoTimeline {
  return {
    ...model,
    errors: model.errors + model.warnings,
    warnings: 0,
    findings: asErrors(model.findings),
    chapters: model.chapters.map((chapter) => ({
      ...chapter,
      findings: asErrors(chapter.findings),
      items: chapter.items.map((item) => ({ ...item, findings: asErrors(item.findings) })),
    })),
  };
}

/** The model of `aula check` of `project` for the targets `given` (every chapter when none):
 * `videoTimeline`, with each warning as an error when the root's `warningsAreErrors` is
 * true (#1409). `aula check` prints it, and every command that builds output (`site`, `export`)
 * runs it first and stops on an error (ADR 10). */
export async function checkModel(
  narrators: Narrators,
  project: ResolvedVideo,
  host: Host,
  given: readonly string[],
  pause: Pause,
  thumbnail: readonly Diagnostic[],
): Promise<VideoTimeline> {
  const built = await videoTimeline(narrators, project, host, given, pause, thumbnail);
  return project.warningsAreErrors ? warningsAsErrors(built) : built;
}

/** The notes of the model as one list, in the order of the timeline. */
export function notesOf(model: VideoTimeline): WordNote[] {
  return [...model.notes, ...model.chapters.flatMap((c) => [...c.notes, ...c.items.flatMap((r) => r.unclear)])];
}

/** The last line of `check`, `timeline` and `preview`: the counts of the video. */
export function countLine(model: Pick<VideoTimeline, "name" | "errors" | "warnings" | "openMoves">): string {
  return `${model.name}: ${String(model.errors)} errors, ${String(model.warnings)} warnings, ${String(model.openMoves)} open moves`;
}

/** A place of a pace: `file:line`, or nothing. */
function placeText(place: Location | undefined | null): string {
  return place == null ? "" : `  ${place.file}:${String(place.line)}`;
}

function stretchText(stretch: PaceStretch | undefined | null): string {
  if (stretch == null) return "none";
  return `${stretch.seconds.toFixed(1)} s at ${stretch.at.toFixed(1)} s${placeText(stretch.place)}`;
}

/** The pace report of a chapter or of the video, as `aula timeline` prints it. */
function formatPace(pace: Pace | null | undefined): string {
  if (pace == null) return "Pace: none (the narrator did not count the words)\n";
  const p = pace.longestParagraph;
  const lines = [
    `Pace: ${pace.wordsAMinute.toFixed(0)} words a minute (${String(pace.words)} words in ${formatDuration(pace.seconds)})`,
    `  Longest paragraph: ${p == null ? "none" : `${String(p.words)} words, ${p.seconds.toFixed(1)} s${placeText(p.place)}`}`,
    `  Silence: ${(pace.silenceShare * 100).toFixed(0)}% (${pace.silence.toFixed(1)} s)`,
    `  Longest silence: ${stretchText(pace.longestSilence)}`,
    `  Longest still picture: ${stretchText(pace.longestStill)}`,
    `  Mean shot length: ${pace.meanShot == null ? "none" : `${pace.meanShot.toFixed(1)} s (${String(pace.shots)} shots)`}`,
    `  Waits: ${String(pace.waits)} (${pace.waitSeconds.toFixed(1)} s)`,
  ];
  return `${lines.join("\n")}\n`;
}

/** Total length for the video line: `12.4 s` or `4 min 12 s`. */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const whole = Math.round(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${String(m)} min ${String(s)} s`;
}
