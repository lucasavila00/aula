// The plan of `preview`: which chapters it draws, the folder name of each, and, after a chapter is
// drawn, its frame window and its stills. The drawing of the PNG files is the caller's.

import type { ResolvedVideo } from "@beff/aula";
import { chapterNames, FPS } from "aula-engine";
import type { ChapterText, Narration, PlayedEmbed } from "aula-engine";
import { chapterIndex, openMoves, paragraphCue } from "./chapters.ts";
import { paragraphWindow, type Still, stillsOf } from "./stills.ts";

/** One chapter that `preview` draws: the whole chapter, or the paragraph of a line. */
export interface Target {
  index: number;
  name: string;
  /** The chapter module line, for `<chapter>:<line>`. */
  line: number | null | undefined;
}

/** The targets of `timeline` and `preview`: `<chapter>` or `<chapter>:<line>` (the paragraph that
 * holds that line of the chapter module); every chapter, with the title card, when none. */
export function chapterTargets(project: ResolvedVideo, given: readonly string[]): Target[] {
  const names = chapterNames(project);
  if (given.length === 0) return names.map((name, index) => ({ index, name, line: null }));
  return given.map((target) => {
    const m = /^(.*):([0-9]+)$/.exec(target);
    const index = chapterIndex(names, m?.[1] ?? target);
    return { index, name: names[index] ?? target, line: m?.[2] == null ? null : Number(m[2]) };
  });
}

/** The chapters of the targets, or null (every chapter) when no target is given. */
export const targetChapters = (targets: readonly Target[], given: readonly string[]): number[] | null | undefined =>
  given.length === 0 ? null : [...new Set(targets.map((t) => t.index))];

/** One drawing job of `preview`. */
export interface Job extends Target {
  /** The name of its folder: `<chapter>` or `<chapter>-L<line>`. */
  base: string;
  /** Its chapter text; null for the title card. */
  text: ChapterText | null | undefined;
  /** The local cue of the paragraph of its line; null for the whole chapter. */
  cue: number | null | undefined;
}

/** The jobs of `targets`, with the chapter texts `chapters` (chapter 1 first). Throws Problems for
 * a line in no paragraph. */
export function previewJobs(targets: readonly Target[], chapters: readonly ChapterText[]): Job[] {
  return targets.map((t) => {
    const base = t.line == null ? t.name : `${t.name}-L${String(t.line)}`;
    const text = t.index === 0 ? null : chapters[t.index - 1];
    if (t.index !== 0 && text == null) throw new Error(`no text of chapter ${t.name}`);
    const cue = text == null || t.line == null ? null : paragraphCue(text, t.name, t.line);
    return { ...t, base, text, cue };
  });
}

/** The pictures of a drawn job with `frames` frames of its scene: the frames `[from, to)` of its motion
 * stills, and its move stills (`starts`: the frame where each move started, `ChapterRun.moves`)
 * and the stills of its `embed` rows (`embeds`: the clips that play, `ChapterRun.embeds`). */
export function pictureStills(
  narration: Narration,
  job: Job,
  frames: number,
  starts: readonly number[],
  embeds: readonly PlayedEmbed[],
): { window: [number, number]; stills: Still[] } {
  const { text, cue } = job;
  const window: [number, number] =
    text == null || cue == null ? [0, frames] : paragraphWindow(narration, text, cue, frames, starts);
  const stills = stillsOf(narration, text, frames, starts, embeds).filter((s) => cue == null || s.cue === cue);
  return { window, stills };
}

/** One folder of review pictures: a picture at each tile's frame, named `<name>.png`, and the
 * contact sheets `sheet-NN.png` that tile them `cols`×`rows`. */
export interface TileGroup {
  folder: string;
  cols: number;
  rows: number;
  tiles: { name: string; frame: number; embed?: TileEmbed | null | undefined }[];
}

/** One contact sheet of a folder and its tiles: one task of the renderer, so that the sheets of a
 * chapter draw in parallel. `sheet` is the file name of the sheet, `sheet-NN.png`. */
export interface PicturePage {
  folder: string;
  cols: number;
  rows: number;
  sheet: string;
  tiles: TileGroup["tiles"];
}

/** The pages of `groups`: each `cols × rows` tiles of a folder, in order, make one sheet. A folder
 * with no tiles has no sheet. */
export function picturePages(groups: readonly TileGroup[]): PicturePage[] {
  return groups.flatMap(({ folder, cols, rows, tiles }) => {
    const per = cols * rows;
    return Array.from({ length: Math.ceil(tiles.length / per) }, (_, page) => ({
      folder,
      cols,
      rows,
      sheet: `sheet-${String(page).padStart(2, "0")}.png`,
      tiles: tiles.slice(page * per, (page + 1) * per),
    }));
  });
}

/** What a still of an `embed` item draws over its frame: the picture of a sound (its path from the
 * root of the run), or the lines of the card of a video. */
interface TileEmbed {
  picture: string | undefined | null;
  lines: string[];
}

/** What the still of an `embed` item draws: a sound shows its image (or the picture that stays);
 * a video shows a card with its note, its file and its length. */
function tileEmbed(still: Still): TileEmbed | undefined | null {
  const clip = still.embed;
  if (clip == null) return undefined;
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
        return embed == null ? { name: s.name, frame: s.frame } : { name: s.name, frame: s.frame, embed };
      }),
    },
    { folder: "motion", cols: 4, rows: 4, tiles: motion },
  ];
}

/** The poster of a video (#1642), `<video>/poster.png`: the last frame of chapter 1, the first
 * chapter after the title card (a title card would repeat the title under the poster, and every
 * poster would look the same), at `width`×`height`. A video with only its title card has the last
 * frame of the title card. The picture is drawn on the predicted clock, as `preview` draws. */
export const POSTER = { file: "poster.png", width: 640, height: 360 } as const;

/** The chapter of the poster of a video whose chapters (the title card not included) have the
 * texts `chapters`: the first chapter with no open move. A chapter with an open move is not drawn
 * yet (an animatic holds an empty picture), so a video with no such chapter has the title card. */
export const posterChapter = (chapters: readonly ChapterText[]): number => {
  const at = chapters.findIndex((text) => openMoves(text).length === 0);
  return at === -1 ? 0 : at + 1;
};

/** The frame of the poster in the chapter `chapter` of `frames` frames, narrated as `narration`:
 * the last frame of a chapter; in the title card, the end of its heading cue, when the title is
 * big in the middle (it docks after). */
export function posterFrame(chapter: number, narration: Narration, frames: number): number {
  const last = Math.max(frames - 1, 0);
  const heading = narration.cues[0];
  // The frames of a cue count the samples of its sound.
  const end = heading == null ? last : Math.floor((heading.endFrame / narration.sampleRate) * FPS);
  return chapter === 0 ? Math.min(end, last) : last;
}
