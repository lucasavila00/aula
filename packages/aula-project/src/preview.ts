// The plan of `preview`: which chapters it draws, the folder name of each, and, after a chapter is
// drawn, its frame window, its stills and the text of its `moves.md`. The drawing of the PNG
// files is the caller's.

import type { ProjectDefinition } from "@beff/aula";
import { chapterNames, FPS } from "@beff/aula/run";
import type { ChapterText, Narration, PlayedEmbed } from "@beff/aula/text";
import { chapterIndex, paragraphCue, placeText } from "./chapters.ts";
import { wrongArgument } from "./diagnostics.ts";
import { paragraphWindow, type Still, stillsOf } from "./stills.ts";

/** One chapter that `preview` draws: the whole chapter, or the paragraph of a line. */
export interface Target {
  index: number;
  name: string;
  /** The chapter module line, for `<chapter>:<line>`. */
  line: number | null;
}

/** The targets of `preview`: `<chapter>` or `<chapter>:<line>`; every chapter when none. */
export function previewTargets(project: ProjectDefinition, given: readonly string[]): Target[] {
  const names = chapterNames(project);
  if (given.length === 0) return names.map((name, index) => ({ index, name, line: null }));
  return given.map((target) => {
    const m = /^(.*):([0-9]+)$/.exec(target);
    const index = chapterIndex(names, m?.[1] ?? target);
    if (index === 0 && m !== null) throw wrongArgument("the title card has no lines: give a chapter name with :<line>");
    return { index, name: names[index] ?? target, line: m?.[2] === undefined ? null : Number(m[2]) };
  });
}

/** The chapters of the targets, or null (every chapter) when no target is given. */
export const targetChapters = (targets: readonly Target[], given: readonly string[]): number[] | null =>
  given.length === 0 ? null : [...new Set(targets.map((t) => t.index))];

/** One drawing job of `preview`. */
export interface Job extends Target {
  /** The name of its folder: `<chapter>` or `<chapter>-L<line>`. */
  base: string;
  /** Its chapter text; null for the title card. */
  text: ChapterText | null;
  /** The local cue of the paragraph of its line; null for the whole chapter. */
  cue: number | null;
}

/** The jobs of `targets`, with the chapter texts `chapters` (chapter 1 first). Throws Problems for
 * a line in no paragraph. */
export function previewJobs(targets: readonly Target[], chapters: readonly ChapterText[]): Job[] {
  return targets.map((t) => {
    const base = t.line === null ? t.name : `${t.name}-L${String(t.line)}`;
    const text = t.index === 0 ? null : chapters[t.index - 1];
    if (text === undefined) throw new Error(`no text of chapter ${t.name}`);
    const cue = text === null || t.line === null ? null : paragraphCue(text, t.name, t.line);
    return { ...t, base, text, cue };
  });
}

/** The pictures of a drawn job with `frames` Lottie frames: the frames `[from, to)` of its motion
 * stills, and its move stills and the stills of its `embed` rows (`embeds`: the clips that play,
 * `ChapterRun.embeds`). */
export function pictureStills(
  narration: Narration,
  job: Job,
  frames: number,
  embeds: readonly PlayedEmbed[] = [],
): { window: [number, number]; stills: Still[] } {
  const { text, cue } = job;
  const window: [number, number] =
    text === null || cue === null ? [0, frames] : paragraphWindow(narration, text, cue, frames);
  const stills = stillsOf(narration, text, frames, embeds).filter((s) => cue === null || s.cue === cue);
  return { window, stills };
}

/** One folder of review pictures: a picture at each tile's frame, named `<name>.png`, and the
 * contact sheets `sheet-NN.png` that tile them `cols`×`rows`. */
export interface TileGroup {
  folder: string;
  cols: number;
  rows: number;
  tiles: { name: string; frame: number; embed?: TileEmbed }[];
}

/** What a still of an `embed` row draws over its frame: the picture of a sound (a path from the
 * project folder), or the lines of the card of a video. */
export interface TileEmbed {
  picture: string | undefined;
  lines: string[];
}

/** What the still of an `embed` row draws: a sound shows its image (or the picture that stays);
 * a video shows a card with its note, its file and its length. */
export function tileEmbed(still: Still): TileEmbed | undefined {
  const clip = still.embed;
  if (clip === undefined) return undefined;
  if (clip.kind === "sound") return { picture: clip.image, lines: [] };
  return { picture: undefined, lines: [still.note.replace(/^embed: /, ""), `${clip.path} · ${clip.length}`] };
}

/** The picture folders of a chapter: `stills/`, a still at the frame of each move, and `motion/`,
 * a motion still each half second of the frames `[from, to)` of `window` (frame
 * `floor(k × FPS / 2)`, named by its chapter second). Move stills miss defects mid-motion and the
 * final state, so reviews also look at the motion stills. */
export function pictureGroups(window: readonly [number, number], stills: readonly Still[]): TileGroup[] {
  const [from, to] = window;
  const motion: { name: string; frame: number }[] = [];
  for (let k = Math.ceil((from * 2) / FPS); Math.floor((k * FPS) / 2) < to; k++) {
    motion.push({ name: `t${(k / 2).toFixed(1).padStart(5, "0")}s`, frame: Math.floor((k * FPS) / 2) });
  }
  return [
    {
      folder: "stills",
      cols: 3,
      rows: 3,
      tiles: stills.map((s) => {
        const embed = tileEmbed(s);
        return embed === undefined ? { name: s.name, frame: s.frame } : { name: s.name, frame: s.frame, embed };
      }),
    },
    { folder: "motion", cols: 4, rows: 4, tiles: motion },
  ];
}

/** The text of `moves.md`: one line for each still, with its place, its second and its note. */
export function movesMarkdown(stills: readonly Still[]): string {
  return stills
    .map((still) => {
      const at = still.place ? placeText(still.place) : "title card";
      const clip = still.embed === undefined ? "" : ` (${still.embed.path}, ${still.embed.length})`;
      return `- ${at}, ${(still.frame / FPS).toFixed(1)} s: ${still.note}${clip} (stills/${still.name}.png)\n`;
    })
    .join("");
}
