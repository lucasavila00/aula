// The text of the model of a video (`VideoTimeline`): `aula timeline`, its JSON, and the lists of
// findings and notes of `aula check`. Pure functions: the callers print.

import type { Location, Pace, PaceStretch } from "@beff/aula-core/text";
import type { Diagnostic } from "./diagnostics.ts";
import type { WordNote } from "./notes.ts";
import type { ChapterTimeline, TimelineRow, VideoTimeline } from "./video-timeline.ts";

/** Storyboard header: `# <title>`, then the project's storyboard. */
function storyboardHeader(title: string, storyboard: string): string {
  const body = storyboard.trim();
  return body === "" ? `# ${title}\n` : `# ${title}\n\n${body}\n`;
}

/** The second column of a row: `  12.5s`, or `      -` when the chapter is not timed. */
const secondsText = (seconds: number | null): string =>
  seconds === null ? "      -" : `${seconds.toFixed(1).padStart(6)}s`;

/** The lines of one row: its line, its second, its kind and its text, and the notes of a
 * paragraph. */
function rowLines(row: TimelineRow): string[] {
  const head = `${String(row.line).padStart(5)} ${secondsText(row.seconds)}`;
  if (row.kind === "paragraph")
    return [`${head} paragraph`, ...(row.notes ?? []).map(([key, values]) => `        ${key}: ${values.join(", ")}`)];
  if (row.kind === "say") return [`${head}   say  ${row.text}`];
  if (row.kind === "embed") return [`${head}   embed ${row.text} (${row.clip?.path ?? ""}, ${row.clip?.length ?? ""})`];
  return [`${head}   ${row.kind} ${row.text} (${row.timing ?? ""})`];
}

/** The chapter line: the heading, its length when it is timed, and its file. */
function chapterLine(chapter: ChapterTimeline): string {
  const length = chapter.seconds === null ? "" : ` (${(Math.round(chapter.seconds * 10) / 10).toFixed(1)} s)`;
  return `${chapter.heading}${length}  ${chapter.file}`;
}

/** The view of one chapter (and the text of `moves.md`): `## name`, metaphor, camera mode, the chapter line and its rows. */
export function formatChapter(chapter: ChapterTimeline): string {
  const lines = [
    `## ${chapter.name}`,
    `Metaphor: ${chapter.metaphor}`,
    `Camera: ${chapter.camera}`,
    chapterLine(chapter),
    ...chapter.rows.flatMap(rowLines),
  ];
  return `${lines.join("\n")}\n`;
}

/** `aula timeline`: storyboard header, then the view and the pace of each chapter, then the pace
 * of the video (of the chapters that it prints). */
export function formatTimeline(model: VideoTimeline): string {
  let out = storyboardHeader(model.title, model.storyboard);
  for (const chapter of model.chapters) out += `\n${formatChapter(chapter)}\n${formatPace(chapter.pace)}`;
  out += `\n## Pace of the video\n${formatPace(model.video)}`;
  return out;
}

/** `aula timeline --json`: the pace of each chapter and of the video, as one JSON object. */
export function timelineJson(model: VideoTimeline): string {
  const chapters = model.chapters.map((c) => ({ name: c.name, heading: c.heading, camera: c.camera, pace: c.pace }));
  return `${JSON.stringify({ title: model.title, chapters, video: model.video }, null, 2)}\n`;
}

/** The findings of the model as one list, in the order of the timeline: the video's, then for
 * each chapter its own and those of its rows. */
export function findingsOf(model: VideoTimeline): Diagnostic[] {
  return [...model.findings, ...model.chapters.flatMap((c) => [...c.findings, ...c.rows.flatMap((r) => r.findings)])];
}

/** The notes of the model as one list, in the order of the timeline. */
export function notesOf(model: VideoTimeline): WordNote[] {
  return [...model.notes, ...model.chapters.flatMap((c) => [...c.notes, ...c.rows.flatMap((r) => r.unclear)])];
}

/** The last line of `check`: the counts of the video. */
export function countLine(model: Pick<VideoTimeline, "name" | "errors" | "warnings" | "openMoves">): string {
  return `${model.name}: ${String(model.errors)} errors, ${String(model.warnings)} warnings, ${String(model.openMoves)} open moves`;
}

/** The line of the counts of the chapters out of the scope, when they have findings. */
export function othersLine(model: Pick<VideoTimeline, "others">): string | undefined {
  const { errors, warnings } = model.others;
  return errors + warnings > 0 ? `other chapters: ${String(errors)} errors, ${String(warnings)} warnings` : undefined;
}

/** A row of a pace: `file:line`, or nothing. */
function placeText(place: Location | undefined): string {
  return place === undefined ? "" : `  ${place.file}:${String(place.line)}`;
}

function stretchText(stretch: PaceStretch | undefined): string {
  if (stretch === undefined) return "none";
  return `${stretch.seconds.toFixed(1)} s at ${stretch.at.toFixed(1)} s${placeText(stretch.place)}`;
}

/** The pace report of a chapter or of the video, as `aula timeline` prints it. */
export function formatPace(pace: Pace | null): string {
  if (pace === null) return "Pace: none (the narrator did not count the words)\n";
  const p = pace.longestParagraph;
  const lines = [
    `Pace: ${pace.wordsAMinute.toFixed(0)} words a minute (${String(pace.words)} words in ${formatDuration(pace.seconds)})`,
    `  Longest paragraph: ${p === undefined ? "none" : `${String(p.words)} words, ${p.seconds.toFixed(1)} s${placeText(p.place)}`}`,
    `  Silence: ${(pace.silenceShare * 100).toFixed(0)}% (${pace.silence.toFixed(1)} s)`,
    `  Longest silence: ${stretchText(pace.longestSilence)}`,
    `  Longest still picture: ${stretchText(pace.longestStill)}`,
    `  Mean shot length: ${pace.meanShot === undefined ? "none" : `${pace.meanShot.toFixed(1)} s (${String(pace.shots)} shots)`}`,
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

/** Chapter label in the review script: `01 The teacher` from name `01-the-teacher` and its heading. */
function chapterLabel(name: string, heading: string): string {
  const prefix = /^(\d+)/.exec(name)?.[1];
  return prefix === undefined ? heading : `${prefix} ${heading}`;
}

/** Clock time inside a chapter: `m:ss`. */
function formatClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds + 1e-9));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m)}:${String(s).padStart(2, "0")}`;
}

/** `aula script`: the review script for people, from the rows of the model: each `say` with the
 * notes of its moves, and each `embed`. */
export function formatScript(model: VideoTimeline): string {
  const total = model.chapters.reduce((sum, c) => sum + (c.seconds ?? 0), 0);
  const lines: string[] = [`Video: ${model.title} (${formatDuration(total)})`, ""];
  for (const chapter of model.chapters) {
    lines.push(`${chapterLabel(chapter.name, chapter.heading)} (${(chapter.seconds ?? 0).toFixed(1)} s)`);
    let screen: string[] = [];
    const flush = (): void => {
      if (screen.length > 0) lines.push(`        On screen: ${screen.join("; ")}`);
      screen = [];
    };
    for (const row of chapter.rows) {
      const at = formatClock(row.seconds ?? 0);
      if (row.kind === "say") {
        flush();
        lines.push(`  ${at}  "${row.text}"`);
      } else if (row.kind === "show" || row.kind === "open") screen.push(row.text);
      else if (row.kind === "embed") {
        flush();
        lines.push(`  ${at}  embed: ${row.text}`);
      } else flush();
    }
    flush();
    lines.push("");
  }
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}
