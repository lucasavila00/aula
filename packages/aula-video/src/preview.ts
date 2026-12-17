// The plan of `preview`: which chapters it draws, the folder name of each, and, after a chapter is
// drawn, its frame window and its stills. The drawing of the PNG files is the caller's.

import type { ResolvedVideo } from "@beff/aula";
import { chapterNames, type ChapterText, type DrawnTimeline, type EngineClient } from "aula-engine";
import { chapterIndex, paragraphCue } from "./chapters.ts";
import { paragraphWindow, type Still, stillsOf } from "./stills.ts";

/** One chapter that `preview` draws: the whole chapter, or the paragraph of a line. */
export interface Target {
  index: number;
  name: string;
  /** The chapter module line, for `<chapter>:<line>`. */
  line: number | null | undefined;
}

/** The target of `preview` that draws the thumbnail of the video: `<out>/thumbnail.png`. */
const THUMBNAIL = "thumbnail";

/** The targets of `preview`: the chapters that it draws (`given` without `thumbnail`), and whether
 * it draws the thumbnail (when no target is given, or `thumbnail` is). */
export function previewTargets(given: readonly string[]): { chapters: string[]; thumbnail: boolean; only: boolean } {
  const chapters = given.filter((target) => target !== THUMBNAIL);
  const thumbnail = given.length === 0 || chapters.length < given.length;
  return { chapters, thumbnail, only: given.length > 0 && chapters.length === 0 };
}

/** The targets of `timeline` and `preview`: `<chapter>` or `<chapter>:<line>` (the paragraph that
 * holds that line of the chapter module); every chapter, with the title card, when none. */
export function chapterTargets(project: ResolvedVideo, given: readonly string[]): Target[] {
  const names = chapterNames(project);
  if (given.length === 0) return names.map((name, index) => ({ index, name, line: null }));
  return given.map((target) => {
    const m = /^(.*):([0-9]+)$/.exec(target);
    const index = chapterIndex(project.chapters.length, m?.[1] ?? target);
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
export function previewJobs(engine: EngineClient, targets: readonly Target[], chapters: readonly ChapterText[]): Job[] {
  return targets.map((t) => {
    const base = t.line == null ? t.name : `${t.name}-L${String(t.line)}`;
    const text = t.index === 0 ? null : chapters[t.index - 1];
    if (t.index !== 0 && text == null) throw new Error(`no text of chapter ${t.name}`);
    const cue = text == null || t.line == null ? null : paragraphCue(engine, text, t.name, t.line);
    return { ...t, base, text, cue };
  });
}

/** The pictures of a job drawn on `timeline`: the frames `[from, to)` of its motion stills, its
 * move stills and the stills of its `embed` rows. */
export function pictureStills(
  engine: EngineClient,
  timeline: DrawnTimeline,
  job: Job,
): { window: [number, number]; stills: Still[] } {
  const { text, cue } = job;
  const { narration, frames, moves } = timeline;
  const window: [number, number] =
    text == null || cue == null ? [0, frames] : paragraphWindow(engine, narration, text, cue, frames, [...moves]);
  const stills = stillsOf(engine, timeline, text).filter((s) => cue == null || s.cue === cue);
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
 * a motion still each half second of the frames `[from, to)` of `window` (the engine's
 * `motionFrames`, named by its chapter second). Move stills miss defects mid-motion and the
 * final state, so reviews also look at the motion stills. */
export function pictureGroups(
  engine: EngineClient,
  window: readonly [number, number],
  stills: readonly Still[],
): TileGroup[] {
  const [from, to] = window;
  const motion = engine.engine
    .motionFrames(from, to)
    .map(([frame, seconds]) => ({ name: `t${seconds.toFixed(1).padStart(5, "0")}s`, frame }));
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
