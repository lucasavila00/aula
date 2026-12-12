// `check` of a project: its findings, its counts and the text of each chapter. The order pass
// needs no narration: each move belongs to its say, so its checks look at the pictures in the
// order of the moves. The narrator's clock times the cues at the same time (`checkTimed`), and the
// CLI's `check` command then runs the moves on it with `lint: true`, as `timeline` and `preview` do.
// `aula check` times the cues on the predicted clock (#1362, `clockPredicted`): the duration
// predictor of aula-voice alone, whatever the voice of the run.

import { checkChapter, checkFonts, checkLexicon, checkTitle, readChapter, type AulaVideo } from "@beff/aula-core";
import { type Either, settled } from "@beff/aula-core/errors";
import { chapterNames, type Host } from "@beff/aula-core/run";
import { check as rules, narrationScript, unclearWords, unclearWordsFrom } from "@beff/aula-core/text";
import type { ChapterText, Location, Narration, ScriptCue, UnclearWord } from "@beff/aula-core/text";
import type { Capabilities } from "@beff/diy";
import {
  inScriptOrder,
  processRunStorage,
  type RunStorageCapability,
  runStorageCapabilities,
  type TextCue,
  type Timing,
  timeChapter,
} from "@beff/aula-narration";
import { chapterIndex, openCount } from "./chapters.ts";
import { error, isError, Problems, type Diagnostic } from "./diagnostics.ts";
import { type ScriptUnclear } from "./notes.ts";

/** The clock of the narrator: the times of the words of a cue, with no audio. */
export interface Clock {
  time(words: readonly string[], text?: TextCue): Promise<Timing>;
}

/** The check clock: `Left` when the cue has no phonemes or no spoken sound (no catch). Pass diy
 * `runStorage` so G2P of the same cue text can reuse a pure in-memory value. */
export interface CheckClock {
  tryTime(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
    text?: TextCue,
  ): Promise<Either<"no-phonemes" | "no-spoken", Timing>>;
}

/** The predicted clock of `aula check` (#1362): the times of the words of a cue from aula-voice's
 * duration predictor alone, whatever the voice of the run, with no sound. `Left` when the cue has
 * no phonemes or no spoken sound (no catch). Pass diy `runStorage` so G2P of the same cue text can
 * reuse a pure in-memory value. */
export interface PredictClock {
  predict(
    capabilities: Capabilities<RunStorageCapability>,
    words: readonly string[],
    text?: TextCue,
  ): Promise<Either<"no-phonemes" | "no-spoken", Timing>>;
}

/** The location of a script cue's `place` (`file:line`), when it has one. */
function cueLocation(place: string | undefined): Location | undefined {
  if (place === undefined) return undefined;
  const colon = place.lastIndexOf(":");
  const line = Number(place.slice(colon + 1));
  return colon > 0 && Number.isInteger(line) ? { file: place.slice(0, colon), line, col: 0 } : undefined;
}

/** The cue-no-spoken finding of `cue` in chapter `index`. */
function cueNoSpoken(cue: ScriptCue, index: number, names: readonly string[]): Diagnostic {
  const chapter = names[index] ?? `chapter ${String(index)}`;
  const location = cueLocation(cue.place);
  return error(`cannot narrate ${cue.kind} in ${chapter}: ${JSON.stringify(cue.text)} has no spoken words`, {
    code: "cue-no-spoken",
    ...(location === undefined ? {} : { location }),
    hint: `give the ${cue.kind} words that the narrator can say`,
  });
}

/** How one cue is timed: its clock, or null for a cue with no words. */
type TimeCue = (
  storage: Capabilities<RunStorageCapability>,
  cue: ScriptCue,
) => Promise<Either<"no-phonemes" | "no-spoken", Timing> | null>;

/** The timings of the cues of chapters `only` (all when null) of `chapters`, by chapter, and the
 * cue-no-spoken finding of each cue with no spoken words, by chapter, in the order of the script.
 * All the cues go to the narrator at once (`inScriptOrder`), so a narrator with threads times them
 * in parallel. */
async function timeCues(
  timeCue: TimeCue,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null,
  names: readonly string[],
): Promise<{ timings: Map<number, Timing[]>; unspoken: Map<number, Diagnostic[]> }> {
  const storage = runStorageCapabilities(processRunStorage);
  const cues = [...chapters.entries()]
    .filter(([index]) => only === null || only.includes(index))
    .flatMap(([index, chapter]) => chapter.map((cue) => ({ index, cue })));
  const timed = await inScriptOrder(cues, ({ cue }) => timeCue(storage, cue));
  const timings = new Map<number, Timing[]>();
  const unspoken = new Map<number, Diagnostic[]>();
  for (const [i, { index, cue }] of cues.entries()) {
    const time = timed[i];
    if (time === null || time === undefined || time._tag === "Left") {
      unspoken.set(index, [...(unspoken.get(index) ?? []), cueNoSpoken(cue, index, names)]);
      continue;
    }
    const list = timings.get(index) ?? [];
    list.push(time.right);
    timings.set(index, list);
  }
  return { timings, unspoken };
}

/** `narrator.tryTime` for the cues that have words. */
const tryTimeOf =
  (narrator: CheckClock): TimeCue =>
  (storage, cue) =>
    cue.words.length ? narrator.tryTime(storage, cue.words, cue) : Promise.resolve(null);

/** `source.predict` for the cues that have words. */
const predictOf =
  (source: PredictClock): TimeCue =>
  (storage, cue) =>
    cue.words.length ? source.predict(storage, cue.words, cue) : Promise.resolve(null);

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
  const { timings, unspoken } = await timeCues(tryTimeOf(narrator), chapters, only, names);
  const first = [...unspoken.values()].flat()[0];
  if (first !== undefined) throw new Problems([first]);
  const narrations = new Map<number, Narration>();
  for (const [index, cues] of chapters.entries()) {
    if (only !== null && !only.includes(index)) continue;
    narrations.set(index, timeChapter(cues, timings.get(index) ?? []));
  }
  return narrations;
}

/** The result of the check clock: the narrations and the unclear words of each cue (one list per
 * chapter, one list per cue). The unclear lists come from the cue phonemes on each `Timing`
 * (`time` builds them once and returns them). `aula check` passes `unclear` to `wordNotes`. A
 * cue with no spoken words stops the clock: `unspoken` has its finding, by chapter, and there are
 * no narrations. */
export interface Clocked {
  narrations: ReadonlyMap<number, Narration>;
  unclear: ScriptUnclear;
  unspoken: ReadonlyMap<number, Diagnostic[]>;
}

/** The unclear words of one cue from the phonemes `time` already returned. When the clock has no
 * `cue` (a fake narrator in a test), fall back to `unclearWords`. */
function unclearFromTiming(words: readonly string[], timing: Timing): UnclearWord[] {
  const cue = timing.cue;
  if (cue === undefined) return unclearWords(words);
  return unclearWordsFrom(words, cue.unknowns, cue.alonePhonemes);
}

/** `clockWithUnclear` with the cue timing `time`: the clock of the sound (`tryTime`) or the
 * predicted clock (`predict`, #1362). */
async function clockedWith(
  time: TimeCue,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null,
  names: readonly string[],
): Promise<Clocked> {
  const { timings, unspoken } = await timeCues(time, chapters, only, names);
  const narrations = new Map<number, Narration>();
  const unclear: UnclearWord[][][] = chapters.map((cues) => cues.map(() => []));
  if (unspoken.size > 0) return { narrations, unclear, unspoken };
  for (const [index, cues] of chapters.entries()) {
    if (only !== null && !only.includes(index)) continue;
    const chapterTimings = timings.get(index) ?? [];
    narrations.set(index, timeChapter(cues, chapterTimings));
    unclear[index] = cues.map((cue, i) => {
      const timing = chapterTimings[i];
      return timing === undefined ? [] : unclearFromTiming(cue.words, timing);
    });
  }
  return { narrations, unclear, unspoken };
}

/** Like `clock`, and also the unclear words of each cue of `chapters` (for chapters `only`).
 * Each `narrator.tryTime` builds the cue phonemes once; this turns that value into the note lists.
 * Diy `runStorage` is the process `InMemoryRunStorage` (pure cue-text keys; no end-of-run clear). */
export async function clockWithUnclear(
  narrator: CheckClock,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null = null,
  names: readonly string[] = [],
): Promise<Clocked> {
  return clockedWith(tryTimeOf(narrator), chapters, only, names);
}

/** Like `clockWithUnclear`, on the predicted clock (#1362): the cues are timed by aula-voice's
 * duration predictor alone, whatever the voice of the run. `aula check` uses it, so the check
 * makes no sound and runs no other voice. */
export async function clockPredicted(
  source: PredictClock,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null = null,
  names: readonly string[] = [],
): Promise<Clocked> {
  return clockedWith(predictOf(source), chapters, only, names);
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
  /** The findings of the video that no chapter gives: the fonts, the lexicon and the title. */
  video: Diagnostic[];
  /** The findings of each checked chapter (0 is the title card), by its index. */
  chapters: ReadonlyMap<number, readonly Diagnostic[]>;
  /** The indexes of the chapters that did not load. */
  unloaded: ReadonlySet<number>;
}

/** The narration script takes a text for each chapter: a chapter that did not load counts as
 * empty, so each chapter keeps its index. */
const EMPTY: ChapterText = {
  heading: "",
  headingSpoken: "",
  headingPlain: [],
  headingReaders: [],
  metaphor: "",
  paragraphs: [],
};

/** Lets the event loop run (`setImmediate` in the CLI): between two chapters of the order pass, the
 * pool starts its workers and sends them the cues. */
export type Pause = () => Promise<void>;

/** The order pass and the clock of a project, at the same time (#1167). */
export interface CheckedAndTimed<T> {
  checked: Checked;
  /** The narration script of every chapter (a chapter that did not load is empty). */
  cues: ScriptCue[][];
  /** The result of the clock, or null when the order pass has an error. */
  timed: T | null;
}

/** `check` on one project: reads every chapter (its text and text problems) and runs the text
 * rules on each chapter that loaded. With no error in chapters `only` (all when null), it gives
 * the narration script to `time` (the clock of the cues) and, while the clock runs, runs their
 * moves in order with no clock (`checkChapter`), with every engine and kit check: the paragraph
 * checks run then, one time. The order pass needs no narration, and it calls `pause` before each
 * chapter, so the cues go to the narrator during it. With an error, the result of the clock is
 * dropped (a failed clock too: the error of the order pass is the one to report), and `timed` is
 * null. It counts the open moves of chapters `only`. A chapter that does not load is an error
 * finding and is not run. The findings and the counts are those of chapters `only`: the other
 * chapters give only their counts, so the check of one chapter does not report the half-written
 * code of another. */
export async function checkTimed<T>(
  project: AulaVideo,
  host: Host,
  only: readonly number[] | null,
  pause: Pause,
  time: (cues: ScriptCue[][]) => Promise<T>,
): Promise<CheckedAndTimed<T>> {
  const reads: ReturnType<typeof readChapter>[] = [];
  for (let index = 1; index <= project.chapters.length; index++) {
    await pause();
    reads.push(readChapter(project, index, { host }));
  }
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
  const cues = narrationScript(project, all);
  const targets = (only ?? chapterNames(project).map((_, i) => i)).filter((i) => !unloaded.has(i));
  const inScope = (index: number): boolean => only === null || only.includes(index);
  let timing: Promise<Either<unknown, T>> | undefined;
  if (![...own].some(([index, d]) => inScope(index) && d.some(isError))) {
    // The narrator never gets a text with an error of the read (a paragraph that is too long).
    timing = settled(time(cues));
    for (const index of targets) {
      await pause();
      // The check runs the rows again: its diagnostics take the place of the read's.
      const run = checkChapter(project, index, { host });
      const text = all[index - 1];
      own.set(index, [...run.diagnostics, ...(index === 0 || text === undefined ? [] : (textRules.get(index) ?? []))]);
    }
  }
  const byChapter = [...unloaded, ...[...own].toSorted(([a], [b]) => a - b)];
  // The lexicon, the title and the fonts are the project's: their problems are in each check, once.
  const video = [
    ...checkFonts(project, { host }),
    ...checkLexicon(project, { host }),
    ...checkTitle(project, { host }),
  ];
  const reported = [...video, ...byChapter.flatMap(([index, d]) => (inScope(index) ? d : []))];
  const elsewhere = byChapter.flatMap(([index, d]) => (inScope(index) ? [] : d));
  const errors = reported.filter(isError).length;
  const otherErrors = elsewhere.filter(isError).length;
  const checked: Checked = {
    findings: reported,
    others: { errors: otherErrors, warnings: elsewhere.length - otherErrors },
    errors,
    warnings: reported.length - errors,
    open: openCount(all, targets),
    texts: all,
    video,
    chapters: new Map(byChapter.filter(([index]) => inScope(index))),
    unloaded: new Set(unloaded.keys()),
  };
  if (timing === undefined || errors > 0) return { checked, cues, timed: null };
  const timed = await timing;
  if (timed._tag === "Left") throw timed.left;
  return { checked, cues, timed: timed.right };
}

/** `checkTimed` with no clock: the order pass alone. */
export async function checkProject(
  project: AulaVideo,
  host: Host,
  only: readonly number[] | null,
  pause: Pause,
): Promise<Checked> {
  return (await checkTimed(project, host, only, pause, () => Promise.resolve(null))).checked;
}

/** The chapter indexes of the chapter names `only`: null (every chapter) when none is given. */
export function chapterIndexes(project: AulaVideo, only: readonly string[]): number[] | null {
  const names = chapterNames(project);
  return only.length === 0 ? null : only.map((name) => chapterIndex(names, name));
}
