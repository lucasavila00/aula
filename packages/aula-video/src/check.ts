// `check` of a project: what each of its passes gives and the text of each chapter. The order pass
// needs no narration: each move belongs to its say, so its checks look at the pictures in the
// order of the moves. The clock times the cues at the same time (`checkTimed`), and the CLI's
// `check` command then runs the moves on it with `lint: true`, as `timeline` and `preview` do.
// `check`, `timeline` and `preview` time the cues only on the predicted clock (#1362, #1384,
// `clockPredicted`): the duration predictor of aula-voice alone, whatever the voice of the run.

import { checkChapter, checkFonts, checkLexicon, checkTitle, readChapter, type ResolvedVideo } from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  type Either,
  type EngineClient,
  getEngineMemoized,
  type RunStorageCapability,
  settled,
  chapterNames,
  type Host,
  isError,
  check as textProblems,
  narrationScript,
  unclearWords,
  unclearWordsFrom,
  type ChapterText,
  type Narration,
  type NarrationLanguage,
  type ScriptCue,
  type UnclearWord,
  type Diagnostic,
  type ChapterFindings,
  type CheckedChapter,
  type OrderChecked,
  type DrawnTimeline,
  type Pace,
  Problems,
} from "aula-engine";

import { inScriptOrder, type TextCue, type Timing, timeChapter } from "aula-voice";

/** What the engine needs: aula's files and the values of the run. */
type EngineCapabilities = Capabilities<AssetsCapability | RunStorageCapability>;

/** The predicted clock of `check`, `timeline` and `preview` (#1362, #1384): the times of the
 * words of a cue from aula-voice's duration predictor alone, whatever the voice of the run, with
 * no sound. `Left` when the cue has no phonemes or no spoken sound (no catch). */
export interface PredictClock {
  predict(words: readonly string[], text: TextCue): Promise<Either<"no-phonemes" | "no-spoken", Timing>>;
}

/** How one cue is timed: its clock, or null for a cue with no words. */
type TimeCue = (cue: ScriptCue) => Promise<Either<"no-phonemes" | "no-spoken", Timing> | null | undefined>;

/** The timings of the cues of chapters `only` (all when null) of `chapters`, by chapter, and the
 * cue-no-spoken finding of each cue with no spoken words, by chapter, in the order of the script.
 * All the cues go to the narrator at once (`inScriptOrder`), so a narrator with threads times them
 * in parallel, before the engine (`engine`, which writes the findings) is read. */
async function timeCues(
  engine: Promise<EngineClient>,
  timeCue: TimeCue,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<{ timings: Map<number, Timing[]>; unspoken: Map<number, Diagnostic[]> }> {
  const cues = [...chapters.entries()]
    .filter(([index]) => only == null || only.includes(index))
    .flatMap(([index, chapter]) => chapter.map((cue) => ({ index, cue })));
  const timed = await inScriptOrder(
    cues,
    ({ cue }) => timeCue(cue),
    () => undefined,
  );
  const client = await engine;
  const timings = new Map<number, Timing[]>();
  const unspoken = new Map<number, Diagnostic[]>();
  for (const [i, { index, cue }] of cues.entries()) {
    const time = timed[i];
    if (time == null || time._tag === "Left") {
      unspoken.set(index, [...(unspoken.get(index) ?? []), client.engine.cueNoSpoken(cue, index)]);
      continue;
    }
    const list = timings.get(index) ?? [];
    list.push(time.right);
    timings.set(index, list);
  }
  return { timings, unspoken };
}

/** `source.predict` for the cues that have words. */
const predictOf =
  (source: PredictClock): TimeCue =>
  (cue) =>
    cue.words.length ? source.predict(cue.words, cue) : Promise.resolve(null);

/** The narration of chapters `only` (all when null) of `chapters` (the narration script) on the
 * predicted clock, with no audio. Throws Problems at the cue's line when a cue has no spoken
 * words. `aula preview` times its cues with it. */
export async function clock(
  capabilities: EngineCapabilities,
  source: PredictClock,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<ReadonlyMap<number, Narration>> {
  // The cues go to the narrator before the engine is read.
  const reading = getEngineMemoized(capabilities);
  const { timings, unspoken } = await timeCues(reading, predictOf(source), chapters, only);
  const engine = await reading;
  const first = [...unspoken.values()].flat()[0];
  if (first != null) throw new Problems([first]);
  const narrations = new Map<number, Narration>();
  for (const [index, cues] of chapters.entries()) {
    if (only != null && !only.includes(index)) continue;
    narrations.set(index, timeChapter(engine, cues, timings.get(index) ?? []));
  }
  return narrations;
}

/** The result of the predicted clock: the narrations and the unclear words of each cue (one list
 * per chapter, one list per cue). The unclear lists come from the cue phonemes on each `Timing`
 * (`predict` builds them once and returns them). `aula check` gives `unclear` to the engine's model of the check. A
 * cue with no spoken words stops the clock: `unspoken` has its finding, by chapter, and there are
 * no narrations. */
export interface Clocked {
  narrations: ReadonlyMap<number, Narration>;
  unclear: readonly (readonly (readonly UnclearWord[])[])[];
  unspoken: ReadonlyMap<number, Diagnostic[]>;
}

/** The unclear words of one cue in `language` from the phonemes `predict` already returned. When
 * the clock has no `cue` (a fake narrator in a test), fall back to `unclearWords`. */
function unclearFromTiming(
  engine: EngineClient,
  language: NarrationLanguage,
  words: readonly string[],
  timing: Timing,
): UnclearWord[] {
  const cue = timing.cue;
  if (cue == null) return unclearWords(engine, language, words);
  return unclearWordsFrom(engine, language, words, cue.unknowns, cue.alone);
}

/** The predicted clock with the cue timing `time` (`predict`, #1362). */
async function clockedWith(
  capabilities: EngineCapabilities,
  language: NarrationLanguage,
  time: TimeCue,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<Clocked> {
  // The cues go to the narrator before the engine is read.
  const reading = getEngineMemoized(capabilities);
  const { timings, unspoken } = await timeCues(reading, time, chapters, only);
  const engine = await reading;
  const narrations = new Map<number, Narration>();
  const unclear: UnclearWord[][][] = chapters.map((cues) => cues.map(() => []));
  if (unspoken.size > 0) return { narrations, unclear, unspoken };
  for (const [index, cues] of chapters.entries()) {
    if (only != null && !only.includes(index)) continue;
    const chapterTimings = timings.get(index) ?? [];
    narrations.set(index, timeChapter(engine, cues, chapterTimings));
    unclear[index] = cues.map((cue, i) => {
      const timing = chapterTimings[i];
      return timing == null ? [] : unclearFromTiming(engine, language, cue.words, timing);
    });
  }
  return { narrations, unclear, unspoken };
}

/** Like `clock`, on the predicted clock (#1362, #1384), and also the unclear words of each cue
 * of `chapters` (for chapters `only`) in `language`: the cues are timed by aula-voice's duration predictor
 * alone, whatever the voice of the run, so `check` and `timeline` make no sound and run no other
 * voice. Each `predict` builds the cue phonemes once; this turns that value into the note lists. */
export async function clockPredicted(
  capabilities: EngineCapabilities,
  language: NarrationLanguage,
  source: PredictClock,
  chapters: readonly ScriptCue[][],
  only: readonly number[] | null | undefined,
): Promise<Clocked> {
  return clockedWith(capabilities, language, predictOf(source), chapters, only);
}

/** The narration of chapter `index`. */
export function narrationAt(narrations: ReadonlyMap<number, Narration>, index: number): Narration {
  const narration = narrations.get(index);
  if (narration == null) throw new Error(`no narration of chapter ${String(index)}`);
  return narration;
}

/** What the passes of `check` on one project gave, and the text of each chapter. The engine joins
 * the findings and counts them (`video-check`, `order-check`). */
export interface Checked {
  texts: ChapterText[];
  /** The findings of the video that no chapter gives: the fonts, the lexicon, the title and the
   * lazy parts. */
  video: Diagnostic[];
  /** What the passes of each checked chapter gave (0 is the title card), by its index. */
  chapters: ReadonlyMap<number, ChapterFindings>;
  /** The indexes of the chapters that did not load. */
  unloaded: ReadonlySet<number>;
  /** True when a pass found an error: then there is no clock. */
  failed: boolean;
}

/** The findings of a chapter with no pass. */
export const NO_FINDINGS: ChapterFindings = { read: [], rules: [], timing: [], unspoken: [] };

/** The narration script takes a text for each chapter: a chapter that did not load or is not
 * checked counts as empty, so each chapter keeps its index. */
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
  timed: T | null | undefined;
}

/** `check` on one project: reads chapters `only` (all when null; their text and text problems)
 * and checks the text of each that loaded: the code of the other chapters does not run. With no error in chapters `only` (all when null), it gives
 * the narration script to `time` (the clock of the cues) and, while the clock runs, runs their
 * moves in order with no clock (`checkChapter`), with the engine's checks and the rules of the
 * theme: their play, paragraph and chapter hooks run then, one time. The order pass needs no narration, and it calls `pause` before each
 * chapter, so the cues go to the narrator during it. With an error, the result of the clock is
 * dropped (a failed clock too: the error of the order pass is the one to report), and `timed` is
 * null. A chapter that does not load is an error finding and is not run. The findings are those
 * of chapters `only`; the engine joins and counts them. With every chapter, the findings of the
 * video have `parts` too: the diagnostics of the lazy parts (the thumbnail, and a
 * chapter that loads with the entry), which the caller runs from the bundle (ADR 16). */
export async function checkTimed<T>(
  capabilities: EngineCapabilities,
  project: ResolvedVideo,
  host: Host,
  only: readonly number[] | null | undefined,
  pause: Pause,
  time: (cues: ScriptCue[][]) => Promise<T>,
  parts: readonly Diagnostic[],
): Promise<CheckedAndTimed<T>> {
  const engine = await getEngineMemoized(capabilities);
  const inScope = (index: number): boolean => only == null || only.includes(index);
  // Only the chapters `only` are read: the code of another chapter does not run.
  const reads = new Map<number, ReturnType<typeof readChapter>>();
  for (let index = 1; index <= project.chapters.length; index++) {
    if (!inScope(index)) continue;
    await pause();
    reads.set(index, readChapter(project, index, { host }));
  }
  const unloaded = new Set<number>();
  for (const [index, r] of reads) if (r.value == null) unloaded.add(index);
  const all = project.chapters.map((_, i) => reads.get(i + 1)?.value ?? EMPTY);
  // What the read of each chapter gave, and the rules of the text of each that loaded. The order
  // pass keeps the rules and does not run them again.
  const passes = new Map<number, ChapterFindings>();
  for (const [index, r] of reads) {
    passes.set(index, {
      ...NO_FINDINGS,
      read: r.diagnostics,
      rules: r.value == null ? [] : textProblems(engine, project.language, r.value),
    });
  }
  const cues = narrationScript(engine, project, all);
  const targets = (only ?? chapterNames(project).map((_, i) => i)).filter((i) => !unloaded.has(i));
  let timing: Promise<Either<unknown, T>> | undefined | null;
  // A chapter that did not load is not run: its error does not stop the order pass of the others.
  const loaded = [...passes].filter(([index]) => !unloaded.has(index)).map(([, f]) => f);
  if (!loaded.some((f) => [...f.read, ...f.rules].some(isError))) {
    // The narrator never gets a text with an error of the read (a paragraph that is too long).
    timing = settled(time(cues));
    for (const index of targets) {
      await pause();
      // The check runs the timeline again, on the text of the read: its diagnostics take the
      // place of the read's.
      const run = checkChapter(project, index, { host, text: reads.get(index)?.value });
      passes.set(index, { ...(passes.get(index) ?? NO_FINDINGS), order: run.diagnostics });
    }
  }
  // The lexicon, the title and the fonts are the project's: their problems are in each check, once.
  // The lazy parts are checked with the whole video, not with a chapter alone: the caller ran them
  // (`parts`, ADR 16).
  const video = [
    ...checkFonts(project, { host }),
    ...checkLexicon(project, { host }),
    ...checkTitle(project, { host }),
    ...(only == null ? parts : []),
  ];
  const failed = [...video, ...[...passes.values()].flatMap((f) => [...(f.order ?? f.read), ...f.rules])].some(isError);
  const checked: Checked = { texts: all, video, chapters: passes, unloaded, failed };
  if (timing == null || failed) return { checked, cues, timed: null };
  const timed = await timing;
  if (timed._tag === "Left") throw timed.left;
  return { checked, cues, timed: timed.right };
}

/** The findings of `checked` (the passes of the checked chapters of `project`), with what the
 * drawing of each chapter found (`timing`, by its index), and their counts: `aula preview` prints
 * them. */
export async function orderCheck(
  capabilities: EngineCapabilities,
  project: ResolvedVideo,
  checked: Checked,
  timing: ReadonlyMap<number, Diagnostic[]>,
): Promise<OrderChecked> {
  const engine = await getEngineMemoized(capabilities);
  const chapters = [...checked.chapters.keys()]
    .filter((index) => index > 0)
    .toSorted((a, b) => a - b)
    .map((index) => checkedChapter(project, checked, index, { timing: timing.get(index) ?? [] }));
  const titleCard = { ...(checked.chapters.get(0) ?? NO_FINDINGS), timing: timing.get(0) ?? [] };
  return engine.engine.orderCheck(checked.video, titleCard, chapters);
}

/** Chapter `index` of `checked` for the engine, with what its timed run gave. */
export function checkedChapter(
  project: ResolvedVideo,
  checked: Checked,
  index: number,
  run: {
    timing?: Diagnostic[] | null | undefined;
    unspoken?: Diagnostic[] | null | undefined;
    timeline?: DrawnTimeline | null | undefined;
    pace?: Pace | null | undefined;
  },
): CheckedChapter {
  const read = checked.texts[index - 1];
  const text = read != null && !checked.unloaded.has(index) ? read : undefined;
  const { timing, unspoken, timeline, pace } = run;
  return {
    name: chapterNames(project)[index] ?? "",
    ...(text == null ? {} : { text }),
    camera: project.chapters[index - 1]?.camera ?? "off",
    findings: {
      ...(checked.chapters.get(index) ?? NO_FINDINGS),
      ...(timing == null ? {} : { timing }),
      ...(unspoken == null ? {} : { unspoken }),
    },
    ...(timeline == null ? {} : { timeline }),
    ...(pace == null ? {} : { pace }),
  };
}
