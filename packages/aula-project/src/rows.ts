// Timed rows of a chapter: the same narrator clock as `aula timeline`, one model for the agent
// view (full lines) and the review script (beats with on-screen notes).

import { readChapter, renderChapter, type ProjectDefinition } from "@beff/aula-core";
import { chapterNames, FPS, type Host } from "@beff/aula-core/run";
import {
  narrationScript,
  timeline as timelineOf,
  words,
  type ChapterText,
  type Narration,
  type NarrationCue,
} from "@beff/aula-core/text";
import { chapterIndex, chapterText } from "./chapters.ts";
import { type Clock, clock, narrationAt } from "./check.ts";
import { Problems, wrongArgument } from "./diagnostics.ts";

/** Silence after an embed clip, in frames (`EMBED_TAIL` in the engine). */
const EMBED_TAIL = 15;

/** Placeholder text for a chapter outside `only` that did not load, so each chapter keeps its index. */
const EMPTY: ChapterText = { heading: "", headingSpoken: "", metaphor: "", paragraphs: [] };

/** One spoken or embed beat of the review script. */
export interface ScriptBeat {
  /** Seconds from the chapter start, on the frame grid of the picture. */
  seconds: number;
  kind: "say" | "embed";
  /** The spoken words, or the embed note. */
  text: string;
  /** Show/open notes of the moves of this say (empty for an embed). */
  onScreen: string[];
}

/** One chapter on the narrator's clock: its full agent lines and its review beats. */
export interface TimedChapter {
  index: number;
  name: string;
  heading: string;
  metaphor: string;
  /** Length of the chapter audio, in seconds (`Narration.endFrame / sampleRate`). */
  seconds: number;
  /** What `aula timeline` prints for this chapter (engine lines, no `##` / Metaphor). */
  fullLines: readonly string[];
  beats: readonly ScriptBeat[];
}

/** The timed chapters of a project (all, or the names in `only`). */
export interface TimedProject {
  title: string;
  storyboard: string;
  chapters: readonly TimedChapter[];
}

/** Frame on the chapter grid nearest to audio sample `sample` (ties to even). */
function frameAt(sample: number, rate: number, fps: number): number {
  const x = (sample / rate) * fps;
  const floored = Math.floor(x);
  const frac = x - floored;
  if (frac < 0.5) return floored;
  if (frac > 0.5) return floored + 1;
  return floored % 2 === 0 ? floored : floored + 1;
}

/** Audio sample where word number `word` of `cue` starts. Past the last word: the speech end. */
function sampleAt(cue: NarrationCue, word: number): number {
  if (cue.words.length > 0) return cue.words[word]?.startFrame ?? cue.endFrame;
  // Estimate with no word times: spread by word count across the speech (timeline uses a
  // character weight; production script and timeline always have word times from the narrator).
  const n = Math.max(words(cue.text).length, 1);
  const t = Math.min(word, n) / n;
  return cue.speechStartFrame + t * (cue.endFrame - cue.speechStartFrame);
}

/** Seconds on the picture's frame grid for audio sample `sample`. */
function secondsAt(narration: Narration, sample: number): number {
  return frameAt(sample, narration.sampleRate, FPS) / FPS;
}

/** The review beats of a chapter: each say and each embed, with the notes of its moves. */
export function scriptBeats(narration: Narration, text: ChapterText): ScriptBeat[] {
  const beats: ScriptBeat[] = [];
  for (let n = 0; n < text.paragraphs.length; n++) {
    const p = text.paragraphs[n];
    const cue = narration.cues[n + 1];
    if (p === undefined || cue === undefined) break;
    const firstWord = (index: number): number =>
      p.says.slice(0, index).reduce((sum, say) => sum + words(say.text).length, 0);
    for (let k = 0; k < p.says.length; k++) {
      const say = p.says[k];
      if (say === undefined) continue;
      const onScreen = p.moves.filter((m) => m.say === k).map((m) => m.note);
      beats.push({
        seconds: secondsAt(narration, sampleAt(cue, firstWord(k))),
        kind: "say",
        text: say.text,
        onScreen,
      });
      for (const e of p.embeds.filter((embed) => embed.say === k)) {
        const start = secondsAt(narration, sampleAt(cue, firstWord(k + 1))) - (e.frames + EMBED_TAIL) / FPS;
        beats.push({ seconds: start, kind: "embed", text: e.note, onScreen: [] });
      }
    }
  }
  return beats;
}

/** One timed chapter from its narration on the picture clock and its text. */
export function timedChapter(index: number, name: string, text: ChapterText, narration: Narration): TimedChapter {
  return {
    index,
    name,
    heading: text.heading,
    metaphor: text.metaphor,
    seconds: narration.endFrame / narration.sampleRate,
    fullLines: timelineOf(narration, text),
    beats: scriptBeats(narration, text),
  };
}

/** Loads the chapters named `only` (all when none) on the narrator's clock, as `timeline` does. */
export async function loadTimed(
  project: ProjectDefinition,
  host: Host,
  narrator: Clock,
  only: readonly string[],
): Promise<TimedProject> {
  const names = chapterNames(project);
  const indexes =
    only.length === 0 ? project.chapters.map((_, i) => i + 1) : only.map((name) => chapterIndex(names, name));
  if (indexes.includes(0)) {
    throw wrongArgument("the title card has no timeline. script and timeline do not accept title. give a chapter name");
  }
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
    chapters.push(timedChapter(index, names[index] ?? "", text, run.value.narration));
  }
  return { title: project.title, storyboard: project.storyboard, chapters };
}

/** The agent view of one chapter: `## name`, metaphor, and the engine timeline lines. */
export function formatFullChapter(chapter: TimedChapter): string {
  let out = `## ${chapter.name}\nMetaphor: ${chapter.metaphor}\n`;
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

/** `aula timeline`: storyboard header, then the full agent view of each chapter. */
export function formatTimeline(project: TimedProject): string {
  let out = storyboardHeader(project.title, project.storyboard);
  for (const chapter of project.chapters) out += `\n${formatFullChapter(chapter)}`;
  return out;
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
