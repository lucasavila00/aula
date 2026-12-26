// The check of the chapters of a video. The program reads each chapter, runs it in order with no clock, times the
// narration and draws (`ChapterWork`). The order pass needs no narration: each move belongs to its say, so its checks look at
// the pictures in the order of the moves. This file adds the findings of the video.

import { checkFonts, checkLexicon, checkNarrator, type ResolvedVideo } from "@beff/aula";
import {
  type ChapterCheck,
  type ChapterDraws,
  type ChapterFindings,
  chapterNames,
  type ChapterText,
  type CheckedChapter,
  type CheckedChapters,
  type Diagnostic,
  type DrawKeeps,
  type DrawnTimeline,
  type Host,
  isError,
  type Pace,
  type ScriptCue,
  scriptCues,
  type UnclearWord,
  videoText,
} from "aula-engine";

import type { ChapterDraw } from "./chapter-work.ts";

/** Gets a line for each part of a long check that ended. Null: no one reads it. */
export type Working = ((line: string) => void) | null | undefined;

/** The work on the chapters of a video. It throws the errors of the video. */
export interface ChapterWork {
  /** Checks chapters, and draws them on the predicted times of their narration: `drawn` has the drawing of each chapter of
   * `call.draws`, and is empty after an error. */
  check(call: Omit<ChapterCheck, "cloud">, working: Working): Promise<CheckedChapters & { drawn: ChapterDraw[] }>;
  /** Draws chapters on a narration that the caller has. */
  draw(call: ChapterDraws): Promise<ChapterDraw[]>;
}

/** What the passes of `check` on one project gave, and the text of each chapter. The engine joins
 * the findings and counts them (`video-check`, `preview-end`). */
export interface Checked {
  /** The text of each checked chapter that loaded, by its index. */
  texts: ReadonlyMap<number, ChapterText>;
  /** The findings of the video that no chapter gives: the fonts, the lexicon, the title and the
   * lazy parts. */
  video: Diagnostic[];
  /** What the passes of each checked chapter gave (0 is the title card), by its index. */
  chapters: ReadonlyMap<number, ChapterFindings>;
  /** The narration script of every chapter: only an empty heading for one that did not load or is not checked. */
  cues: ScriptCue[][];
  /** The words of each cue whose reading is not clear. */
  unclear: UnclearWord[][][];
  /** Whether the chapters have their times: with an error, they have none. */
  timed: boolean;
  /** The drawing of each drawn chapter, by its index. */
  drawn: ReadonlyMap<number, ChapterDraw>;
}

/** The findings of a chapter with no pass. */
export const NO_FINDINGS: ChapterFindings = { read: [], rules: [], timing: [], unspoken: [] };

/** The text of a chapter that did not load or is not checked. */
export const NO_TEXT: ChapterText = { heading: "", headingParts: [], metaphor: "", paragraphs: [] };

/** What `checkChapters` checks and draws. */
interface CheckScope {
  /** The chapters to check: all when null. The code of the other chapters does not run. */
  only: readonly number[] | null | undefined;
  /** The chapters to draw. */
  draws: readonly number[];
  keeps: DrawKeeps;
}

/** Checks chapters of `project`, with the engine's checks and the rules of the theme: their play, paragraph and chapter hooks
 * run one time. With no error, it draws them on the predicted times of their narration. A chapter that does not load is an
 * error finding, and does not stop the order pass of the others. The findings are those of the chapters of `scope`, and those
 * of the video, with `parts` for a check of every chapter: the diagnostics of the lazy parts (the thumbnail, and a chapter
 * that loads with the entry), which the caller runs (ADR 16). */
export async function checkChapters(
  project: ResolvedVideo,
  host: Host,
  work: ChapterWork,
  { only, draws, keeps }: CheckScope,
  parts: readonly Diagnostic[],
  working: Working,
): Promise<Checked> {
  const own = [
    ...checkNarrator(project, { host }),
    ...checkFonts(project, { host }),
    ...checkLexicon(project, { host }),
  ];
  const lazy = only == null ? parts : [];
  const { chapters, script, timed, drawn } = await work.check(
    {
      video: project.id,
      language: project.language,
      text: videoText(project, [], host),
      count: project.chapters.length,
      chapters: only ?? chapterNames(project).map((_, index) => index),
      draws,
      keeps,
      failed: [...own, ...lazy].some(isError),
    },
    working,
  );
  return {
    texts: new Map(chapters.flatMap(({ chapter, text }) => (text == null ? [] : [[chapter, text]]))),
    video: [...own, ...script.lexicon, ...(script.texts[0] ?? []), ...lazy],
    chapters: new Map(
      chapters.map(({ chapter, read, rules, order, unspoken }) => [
        chapter,
        {
          read: [...read],
          rules: [...rules],
          ...(order == null ? {} : { order: [...order] }),
          timing: [],
          unspoken: [...unspoken],
        },
      ]),
    ),
    cues: scriptCues(script),
    unclear: script.unclear.map((chapter) => chapter.map((words) => [...words])),
    timed,
    drawn: new Map(draws.flatMap((chapter, at) => (drawn[at] == null ? [] : [[chapter, drawn[at]]]))),
  };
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
  const text = checked.texts.get(index);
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
