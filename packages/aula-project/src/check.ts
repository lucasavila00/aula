// `check` of a project: its findings, its counts and the text of each chapter. `check` needs no
// narration: each move belongs to its say, so its checks look at the pictures in the order of the moves.
// The clock of the narrator (`time`) is for `timeline` and
// `preview`, which draw with no audio.

import { checkChapter, checkLexicon, checkTitle, readChapter, type ProjectDefinition } from "@beff/aula";
import { chapterNames, type Host } from "@beff/aula/run";
import { check as rules } from "@beff/aula/text";
import type { ChapterText, Narration, ScriptCue } from "@beff/aula/text";
import { type Timing, timeChapter } from "@beff/aula-narration";
import { chapterIndex, openCount } from "./chapters.ts";
import { isError, type Diagnostic } from "./diagnostics.ts";

/** The clock of the narrator: the times of the words of a cue at a speed, with no audio. */
export interface Clock {
  time(words: readonly string[], speed: number): Promise<Timing>;
}

/** The narration of each chapter of `chapters` (the narration script) on the clock of the
 * narrator, with no audio. */
export async function clock(narrator: Clock, chapters: readonly ScriptCue[][]): Promise<Narration[]> {
  const narrations: Narration[] = [];
  for (const cues of chapters) {
    const timings: Timing[] = [];
    for (const cue of cues) timings.push(await narrator.time(cue.words, cue.speed));
    narrations.push(timeChapter(cues, timings));
  }
  return narrations;
}

/** The narration of chapter `index`. */
export function narrationAt(narrations: readonly Narration[], index: number): Narration {
  const narration = narrations[index];
  if (narration === undefined) throw new Error(`no narration of chapter ${String(index)}`);
  return narration;
}

/** The findings of `check` on one project, its counts and the text of each chapter. */
export interface Checked {
  /** The findings of the checked chapters. */
  findings: Diagnostic[];
  /** The number of errors and warnings of the other chapters, when chapters are named. */
  others: { errors: number; warnings: number };
  errors: number;
  warnings: number;
  /** The number of open moves (``show`note``25%` `` with no move function) of the checked chapters. */
  open: number;
  texts: ChapterText[];
}

/** The narration script takes a text for each chapter: a chapter that did not load counts as
 * empty, so each chapter keeps its index. */
const EMPTY: ChapterText = { heading: "", headingSpoken: "", metaphor: "", paragraphs: [] };

/** `check` on one project: reads every chapter (its text and text problems) and runs the text
 * rules on each chapter that loaded. With no error in chapters `only` (all when null), it runs
 * their moves in order with no clock (`checkChapter`), with every engine and kit check: the
 * paragraph checks run then, one time. It needs no narration. It counts the open moves of
 * chapters `only`. A chapter that does not load is an error finding and is not run. The findings
 * and the counts are those of chapters `only`: the other chapters give only their counts, so the
 * check of one chapter does not report the half-written code of another. */
export function checkProject(project: ProjectDefinition, host: Host, only: readonly number[] | null): Checked {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const unloaded = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value === undefined) unloaded.set(i + 1, r.diagnostics);
  });
  const all = reads.map((r) => r.value ?? EMPTY);
  // The diagnostics of each chapter that loaded: its read, then the text rules.
  const own = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value !== undefined) own.set(i + 1, [...r.diagnostics, ...rules(r.value)]);
  });
  const targets = (only ?? chapterNames(project).map((_, i) => i)).filter((i) => !unloaded.has(i));
  const inScope = (index: number): boolean => only === null || only.includes(index);
  if (![...own].some(([index, d]) => inScope(index) && d.some(isError))) {
    for (const index of targets) {
      // The check runs the rows again: its diagnostics take the place of the read's.
      const run = checkChapter(project, index, { host });
      const text = all[index - 1];
      own.set(index, [...run.diagnostics, ...(index === 0 || text === undefined ? [] : rules(text))]);
    }
  }
  const byChapter = [...unloaded, ...[...own].toSorted(([a], [b]) => a - b)];
  // The lexicon and the title are the project's: their problems are in each check, once.
  const reported = [
    ...checkLexicon(project, { host }),
    ...checkTitle(project, { host }),
    ...byChapter.flatMap(([index, d]) => (inScope(index) ? d : [])),
  ];
  const elsewhere = byChapter.flatMap(([index, d]) => (inScope(index) ? [] : d));
  const errors = reported.filter(isError).length;
  const otherErrors = elsewhere.filter(isError).length;
  return {
    findings: reported,
    others: { errors: otherErrors, warnings: elsewhere.length - otherErrors },
    errors,
    warnings: reported.length - errors,
    open: openCount(all, targets),
    texts: all,
  };
}

/** The chapter indexes of the chapter names `only`: null (every chapter) when none is given. */
export function chapterIndexes(project: ProjectDefinition, only: readonly string[]): number[] | null {
  const names = chapterNames(project);
  return only.length === 0 ? null : only.map((name) => chapterIndex(names, name));
}
