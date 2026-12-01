// `check` of a project: its findings, its counts, the text of each chapter and the estimated
// narration. `check`, `timeline` and `preview` run on the narration estimated from the text.

import { readChapter, renderChapter, type ProjectDefinition } from "@beff/aula";
import { chapterNames, type Host } from "@beff/aula/run";
import { check as rules, estimateNarration, narrationScript } from "@beff/aula/text";
import type { ChapterText, Narration } from "@beff/aula/text";
import { chapterIndex, openCount } from "./chapters.ts";
import { isError, type Diagnostic } from "./diagnostics.ts";

/** The estimated narration of each chapter (0 is the title card) of a project with `title` and
 * the chapter texts `chapters`. */
export function estimates(title: string, chapters: readonly ChapterText[]): Narration[] {
  return narrationScript(title, [...chapters]).map((cues) => estimateNarration(cues));
}

/** The narration of chapter `index`. */
export function narrationAt(narrations: readonly Narration[], index: number): Narration {
  const narration = narrations[index];
  if (narration === undefined) throw new Error(`no narration of chapter ${String(index)}`);
  return narration;
}

/** The findings of `check` on one project, its counts, the text of each chapter and the
 * estimated narration. */
export interface Checked {
  /** The findings of the checked chapters. */
  findings: Diagnostic[];
  /** The number of errors and warnings of the other chapters, when chapters are named. */
  others: { errors: number; warnings: number };
  errors: number;
  warnings: number;
  /** The number of open moves (``show`note` `` with no move function) of the checked chapters. */
  open: number;
  /** The length of the estimated narration, in seconds. */
  narrationSeconds: number;
  texts: ChapterText[];
  /** The estimated narration of each chapter (0 is the title card). */
  narrations: Narration[];
}

/** The narration script takes a text for each chapter: a chapter that did not load counts as
 * empty, so each chapter keeps its index. */
const EMPTY: ChapterText = { heading: "", metaphor: "", paragraphs: [] };

/** `check` on one project: reads every chapter (its text and text problems) and runs the text
 * rules on each chapter that loaded. With no error in chapters `only` (all when null), it draws
 * them with no frames, with every engine and kit check, on the estimated narration: the
 * paragraph checks run then, one time. It counts the open moves of chapters `only`. A chapter
 * that does not load is an error finding and is not run. The findings and the counts are those
 * of chapters `only`: the other chapters give only their counts, so the check of one chapter does
 * not report the half-written code of another. */
export function checkProject(project: ProjectDefinition, host: Host, only: readonly number[] | null): Checked {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const unloaded = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value === undefined) unloaded.set(i + 1, r.diagnostics);
  });
  const all = reads.map((r) => r.value ?? EMPTY);
  const n = estimates(project.title, all);
  // The diagnostics of each chapter that loaded: its read, then the text rules.
  const own = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value !== undefined) own.set(i + 1, [...r.diagnostics, ...rules(r.value, narrationAt(n, i + 1))]);
  });
  const targets = (only ?? chapterNames(project).map((_, i) => i)).filter((i) => !unloaded.has(i));
  const inScope = (index: number): boolean => only === null || only.includes(index);
  if (![...own].some(([index, d]) => inScope(index) && d.some(isError))) {
    for (const index of targets) {
      // The draw runs the rows again: its diagnostics take the place of the read's.
      const narration = narrationAt(n, index);
      const run = renderChapter(project, index, { host, narration, lint: true });
      const text = all[index - 1];
      own.set(index, [...run.diagnostics, ...(index === 0 || text === undefined ? [] : rules(text, narration))]);
    }
  }
  const byChapter = [...unloaded, ...[...own].toSorted(([a], [b]) => a - b)];
  const reported = byChapter.flatMap(([index, d]) => (inScope(index) ? d : []));
  const elsewhere = byChapter.flatMap(([index, d]) => (inScope(index) ? [] : d));
  const errors = reported.filter(isError).length;
  const otherErrors = elsewhere.filter(isError).length;
  return {
    findings: reported,
    others: { errors: otherErrors, warnings: elsewhere.length - otherErrors },
    errors,
    warnings: reported.length - errors,
    open: openCount(all, targets),
    narrationSeconds: n.reduce((sum, c) => sum + c.endFrame / c.sampleRate, 0),
    texts: all,
    narrations: n,
  };
}

/** The chapter indexes of the chapter names `only`: null (every chapter) when none is given. */
export function chapterIndexes(project: ProjectDefinition, only: readonly string[]): number[] | null {
  const names = chapterNames(project);
  return only.length === 0 ? null : only.map((name) => chapterIndex(names, name));
}
