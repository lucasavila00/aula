// `check` of a project: its findings, its counts and the text of each chapter. The order pass
// needs no narration: each move belongs to its say, so its checks look at the pictures in the
// order of the moves. The CLI's `check` command then times the moves on the narrator's clock
// (`time`) with `lint: true`, as `timeline` and `preview` do.

import { checkChapter, checkLexicon, checkTitle, readChapter, type ProjectDefinition } from "@beff/aula-core";
import type { Either } from "@beff/aula-core/errors";
import { chapterNames, type Host } from "@beff/aula-core/run";
import { check as rules, unclearWords, unclearWordsFrom } from "@beff/aula-core/text";
import type { ChapterText, Location, Narration, ScriptCue, UnclearWord } from "@beff/aula-core/text";
import type { Capabilities } from "@beff/diy";
import {
  InMemoryRunStorage,
  type RunStorageCapability,
  runStorageCapabilities,
  type Timing,
  timeChapter,
} from "@beff/aula-narration";
import { chapterIndex, openCount } from "./chapters.ts";
import { error, isError, Problems, type Diagnostic } from "./diagnostics.ts";
import { type ScriptUnclear } from "./notes.ts";

/** The clock of the narrator: the times of the words of a cue, with no audio. */
export interface Clock {
  time(words: readonly string[]): Promise<Timing>;
}

/** The check clock: `Left` when the cue has no phonemes or no spoken sound (no catch). Pass diy
 * `runStorage` so one check can reuse G2P inside that run. */
export interface CheckClock {
  tryTime(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
  ): Promise<Either<"no-phonemes" | "no-spoken", Timing>>;
}

/** The location of a script cue's `place` (`file:line`), when it has one. */
function cueLocation(place: string | undefined): Location | undefined {
  if (place === undefined) return undefined;
  const colon = place.lastIndexOf(":");
  const line = Number(place.slice(colon + 1));
  return colon > 0 && Number.isInteger(line) ? { file: place.slice(0, colon), line, col: 0 } : undefined;
}

/** A cue-no-spoken finding for `cue` in chapter `index`. */
function cueNoSpoken(cue: ScriptCue, index: number, names: readonly string[]): Problems {
  const chapter = names[index] ?? `chapter ${String(index)}`;
  const location = cueLocation(cue.place);
  return new Problems([
    error(`cannot narrate ${cue.kind} in ${chapter}: ${JSON.stringify(cue.text)} has no spoken words`, {
      code: "cue-no-spoken",
      ...(location === undefined ? {} : { location }),
      hint: `give the ${cue.kind} words that the narrator can say`,
    }),
  ]);
}

/** The narration of chapters `only` (all when null) of `chapters` (the narration script) on the
 * clock of the narrator, with no audio. Throws Problems at the cue's line when a cue has no
 * spoken words. Does not phonemize the cue before `narrator.time`: that call already rejects a
 * cue with no spoken sound, and a second pass would run the tagger again on the same words. */
export async function clock(
  narrator: CheckClock,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null = null,
  names: readonly string[] = [],
): Promise<ReadonlyMap<number, Narration>> {
  const runStorage = new InMemoryRunStorage();
  const storage = runStorageCapabilities(runStorage);
  try {
    const narrations = new Map<number, Narration>();
    for (const [index, cues] of chapters.entries()) {
      if (only !== null && !only.includes(index)) continue;
      const timings: Timing[] = [];
      for (const cue of cues) {
        if (!cue.words.length) throw cueNoSpoken(cue, index, names);
        const timed = await narrator.tryTime(storage, cue.words);
        if (timed._tag === "Left") throw cueNoSpoken(cue, index, names);
        timings.push(timed.right);
      }
      narrations.set(index, timeChapter(cues, timings));
    }
    return narrations;
  } finally {
    runStorage.clear();
  }
}

/** The result of the check clock: the narrations and the unclear words of each cue (one list per
 * chapter, one list per cue). The unclear lists come from the cue phonemes on each `Timing`
 * (`time` builds them once and returns them). `aula check` passes `unclear` to `wordNotes`. */
export interface Clocked {
  narrations: ReadonlyMap<number, Narration>;
  unclear: ScriptUnclear;
}

/** The unclear words of one cue from the phonemes `time` already returned. When the clock has no
 * `cue` (a fake narrator in a test), fall back to `unclearWords`. */
function unclearFromTiming(words: readonly string[], timing: Timing): UnclearWord[] {
  const cue = timing.cue;
  if (cue === undefined) return unclearWords(words);
  return unclearWordsFrom(words, cue.unknowns, cue.alonePhonemes);
}

/** Like `clock`, and also the unclear words of each cue of `chapters` (for chapters `only`).
 * Each `narrator.tryTime` builds the cue phonemes once; this turns that value into the note lists.
 * One diy `runStorage` (`InMemoryRunStorage`) lives for this call and is cleared before return. */
export async function clockWithUnclear(
  narrator: CheckClock,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null = null,
  names: readonly string[] = [],
): Promise<Clocked> {
  const runStorage = new InMemoryRunStorage();
  const storage = runStorageCapabilities(runStorage);
  try {
    const narrations = new Map<number, Narration>();
    const unclear: UnclearWord[][][] = chapters.map((cues) => cues.map(() => []));
    for (const [index, cues] of chapters.entries()) {
      if (only !== null && !only.includes(index)) continue;
      const timings: Timing[] = [];
      const chapterUnclear: UnclearWord[][] = [];
      for (const cue of cues) {
        if (!cue.words.length) throw cueNoSpoken(cue, index, names);
        const timed = await narrator.tryTime(storage, cue.words);
        if (timed._tag === "Left") throw cueNoSpoken(cue, index, names);
        timings.push(timed.right);
        chapterUnclear.push(unclearFromTiming(cue.words, timed.right));
      }
      narrations.set(index, timeChapter(cues, timings));
      unclear[index] = chapterUnclear;
    }
    return { narrations, unclear };
  } finally {
    runStorage.clear();
  }
}

/** The narration of chapter `index`. */
export function narrationAt(narrations: ReadonlyMap<number, Narration>, index: number): Narration {
  const narration = narrations.get(index);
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
 * paragraph checks run then, one time. The order pass needs no narration. The CLI's `check`
 * command times the moves afterwards. It counts the open moves of chapters `only`. A chapter that
 * does not load is an error finding and is not run. The findings and the counts are those of
 * chapters `only`: the other chapters give only their counts, so the check of one chapter does not
 * report the half-written code of another. */
export function checkProject(project: ProjectDefinition, host: Host, only: readonly number[] | null): Checked {
  const reads = project.chapters.map((_, i) => readChapter(project, i + 1, { host }));
  const unloaded = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value === undefined) unloaded.set(i + 1, r.diagnostics);
  });
  const all = reads.map((r) => r.value ?? EMPTY);
  // The diagnostics of each chapter that loaded: its read, then the text rules. Call
  // `rules` once per chapter: the order pass keeps that list and does not call it again.
  const own = new Map<number, Diagnostic[]>();
  const textRules = new Map<number, Diagnostic[]>();
  reads.forEach((r, i) => {
    if (r.value !== undefined) {
      const checked = rules(r.value);
      textRules.set(i + 1, checked);
      own.set(i + 1, [...r.diagnostics, ...checked]);
    }
  });
  const targets = (only ?? chapterNames(project).map((_, i) => i)).filter((i) => !unloaded.has(i));
  const inScope = (index: number): boolean => only === null || only.includes(index);
  if (![...own].some(([index, d]) => inScope(index) && d.some(isError))) {
    for (const index of targets) {
      // The check runs the rows again: its diagnostics take the place of the read's.
      const run = checkChapter(project, index, { host });
      const text = all[index - 1];
      own.set(index, [...run.diagnostics, ...(index === 0 || text === undefined ? [] : (textRules.get(index) ?? []))]);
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
