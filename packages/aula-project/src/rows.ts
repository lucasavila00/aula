// Timed rows of a chapter: the same narrator clock as `aula timeline`, one model for the agent
// view (full lines) and the review script (beats with on-screen notes).

import { readChapter, renderChapter, type ChapterDefinition, type ProjectDefinition } from "@beff/aula-core";
import { chapterNames, type Host } from "@beff/aula-core/run";
import {
  narrationScript,
  scriptBeats,
  timeline as timelineOf,
  videoPace,
  type ChapterText,
  type Location,
  type Narration,
  type Pace,
  type PaceStretch,
  type ScriptBeat,
} from "@beff/aula-core/text";
import { chapterIndex, chapterText } from "./chapters.ts";
import { type CheckClock, clock, narrationAt } from "./check.ts";
import { Problems } from "./diagnostics.ts";

export type { ScriptBeat };

/** Placeholder text for a chapter outside `only` that did not load, so each chapter keeps its index. */
const EMPTY: ChapterText = {
  heading: "",
  headingSpoken: "",
  headingPlain: [],
  headingReaders: [],
  metaphor: "",
  paragraphs: [],
};

/** One chapter on the narrator's clock: its full agent lines and its review beats. */
export interface TimedChapter {
  index: number;
  name: string;
  heading: string;
  metaphor: string;
  /** The camera mode of the chapter (`defineChapter({ camera })`). */
  camera: ChapterDefinition["camera"];
  /** Length of the chapter audio, in seconds (`Narration.endFrame / sampleRate`). */
  seconds: number;
  /** What `aula timeline` prints for this chapter (engine lines, no `##`, Metaphor or Camera). */
  fullLines: readonly string[];
  beats: readonly ScriptBeat[];
  /** The pace of the chapter on the narrator's clock (`ChapterRun.pace`): undefined for a
   * narration that the narrator did not count. */
  pace: Pace | undefined;
}

/** The timed chapters of a project (all, or the names in `only`). */
export interface TimedProject {
  title: string;
  storyboard: string;
  chapters: readonly TimedChapter[];
}

/** One timed chapter from its narration on the picture clock, its text, its camera mode and the
 * frame where each move started in the drawing (`moves`, `ChapterRun.moves`). */
export function timedChapter(
  index: number,
  name: string,
  text: ChapterText,
  camera: ChapterDefinition["camera"],
  narration: Narration,
  moves: readonly number[],
  pace?: Pace,
): TimedChapter {
  return {
    index,
    name,
    heading: text.heading,
    metaphor: text.metaphor,
    camera,
    seconds: narration.endFrame / narration.sampleRate,
    fullLines: timelineOf(narration, text, moves),
    beats: scriptBeats(narration, text),
    pace,
  };
}

/** Loads the chapters named `only` (all when none) on the narrator's clock, as `timeline` does. */
export async function loadTimed(
  project: ProjectDefinition,
  host: Host,
  narrator: CheckClock,
  only: readonly string[],
): Promise<TimedProject> {
  const names = chapterNames(project);
  const indexes =
    only.length === 0 ? project.chapters.map((_, i) => i + 1) : only.map((name) => chapterIndex(names, name));
  const loaded = new Map<number, ChapterText>();
  for (const index of indexes) loaded.set(index, chapterText(project, host, index));
  const all = project.chapters.map((_, i) => {
    const index = i + 1;
    return loaded.get(index) ?? readChapter(project, index, { host }).value ?? EMPTY;
  });
  const n = await clock(narrator, narrationScript(project, all), indexes, names);
  const chapters: TimedChapter[] = [];
  for (const index of indexes) {
    const text = loaded.get(index) ?? chapterText(project, host, index);
    const run = renderChapter(project, index, { host, narration: narrationAt(n, index), lint: true });
    if (!run.ok || run.value === undefined) throw new Problems(run.diagnostics);
    const camera = project.chapters[index - 1]?.camera ?? "off";
    chapters.push(
      timedChapter(index, names[index] ?? "", text, camera, run.value.narration, run.value.moves, run.value.pace),
    );
  }
  return { title: project.title, storyboard: project.storyboard, chapters };
}

/** The agent view of one chapter: `## name`, metaphor, camera mode, and the engine timeline lines. */
export function formatFullChapter(chapter: TimedChapter): string {
  let out = `## ${chapter.name}\nMetaphor: ${chapter.metaphor}\nCamera: ${chapter.camera}\n`;
  for (const line of chapter.fullLines) out += `${line}\n`;
  return out;
}

/** The text of `moves.md` for a drawn chapter: the full agent view of that chapter. */
export function movesMarkdown(chapter: TimedChapter): string {
  return formatFullChapter(chapter);
}

/** Storyboard header: `# <title>`, then the project's storyboard. */
function storyboardHeader(title: string, storyboard: string): string {
  const body = storyboard.trim();
  return body === "" ? `# ${title}\n` : `# ${title}\n\n${body}\n`;
}

/** `aula timeline`: storyboard header, then the full agent view and the pace of each chapter,
 * then the pace of the video (of the chapters that it prints). */
export function formatTimeline(project: TimedProject): string {
  let out = storyboardHeader(project.title, project.storyboard);
  for (const chapter of project.chapters) out += `\n${formatFullChapter(chapter)}\n${formatPace(chapter.pace)}`;
  out += `\n## Pace of the video\n${formatPace(projectPace(project))}`;
  return out;
}

/** The pace of the video from the chapters of `project` that have a pace: undefined when none
 * has one. */
export function projectPace(project: TimedProject): Pace | undefined {
  const paces = project.chapters.flatMap((c) => (c.pace === undefined ? [] : [c.pace]));
  return paces.length === 0 ? undefined : videoPace(paces);
}

/** `aula timeline --json`: the pace of each chapter and of the video, as one JSON object. */
export function timelineJson(project: TimedProject): string {
  const chapters = project.chapters.map((c) => ({
    name: c.name,
    heading: c.heading,
    camera: c.camera,
    pace: c.pace ?? null,
  }));
  return `${JSON.stringify({ title: project.title, chapters, video: projectPace(project) ?? null }, null, 2)}\n`;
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
export function formatPace(pace: Pace | undefined): string {
  if (pace === undefined) return "Pace: none (the narrator did not count the words)\n";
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

/** Total length for the video line: `12.4 s` or `4 min 12 s`. */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const whole = Math.round(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${String(m)} min ${String(s)} s`;
}

/** `aula script`: the review script for people. */
export function formatScript(project: TimedProject): string {
  const total = project.chapters.reduce((sum, c) => sum + c.seconds, 0);
  const lines: string[] = [`Video: ${project.title} (${formatDuration(total)})`, ""];
  for (const chapter of project.chapters) {
    lines.push(`${chapterLabel(chapter.name, chapter.heading)} (${chapter.seconds.toFixed(1)} s)`);
    for (const beat of chapter.beats) {
      const at = formatClock(beat.seconds);
      if (beat.kind === "say") {
        lines.push(`  ${at}  "${beat.text}"`);
        if (beat.onScreen.length > 0) lines.push(`        On screen: ${beat.onScreen.join("; ")}`);
      } else {
        lines.push(`  ${at}  embed: ${beat.text}`);
      }
    }
    lines.push("");
  }
  return `${lines.join("\n").replace(/\n+$/, "")}\n`;
}
