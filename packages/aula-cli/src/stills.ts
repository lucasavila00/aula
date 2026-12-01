// Review stills: one at each move (named by its chapter line), one every half second, and contact
// sheets (the renderer) that tile them with their names.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { Location, ChapterText } from "@beff/aula/text";
import type { FsCapability, RenderCapability, SpawnCapability } from "./capabilities.ts";
import { ffmpeg } from "./media.ts";
import type { Narration } from "./narration.ts";
import { chapterCues, speechStart } from "./narration.ts";
import type { NarrationCue } from "./parsers.ts";
import { exists } from "./project.ts";

const PAUSE: Readonly<Record<string, number>> = { ",": 3, ";": 5, ":": 5, ".": 7, "?": 7, "!": 7 };

/** The audio sample of character `index` of `cue` (as the engine's clock reads it): the start
 * of the word that holds it or follows it, from the word timings, or a character estimate
 * weighted by punctuation. */
function sampleAt(cue: NarrationCue, index: number): number {
  if (cue.words?.length) {
    for (const w of cue.words) {
      const length = Array.from(w.text).length;
      if ((w.char <= index && index < w.char + length) || w.char >= index) return w.start_frame;
    }
    return cue.end_frame;
  }
  const start = speechStart(cue);
  const weights = [0];
  let running = 0;
  for (const c of cue.text) {
    running += 1 + (PAUSE[c] ?? 0);
    weights.push(running);
  }
  const at = weights[Math.min(index, weights.length - 1)] ?? 0;
  return Math.trunc(start + (at / running) * (cue.end_frame - start));
}

type Paragraph = ChapterText["paragraphs"][number];

// The character index where move `m` of paragraph `p` starts: after the says before it.
function moveStart(p: Paragraph, m: Paragraph["moves"][number]): number {
  return p.says.slice(0, m.say).reduce((sum, s) => sum + Array.from(s.text).length + 1, 0);
}

/** One review still. */
export interface Still {
  /** `L<line>`, the line of the move in its chapter module (`title` for the title card). */
  name: string;
  /** The chapter (0 is the title card). */
  chapter: number;
  /** The local cue: 0 the heading, n paragraph n. */
  cue: number;
  /** The move's `show` line. */
  place: Location | null;
  note: string;
  /** Seconds from the start of the video. */
  seconds: number;
}

/** How long before the next move a move's still is: less than one frame at 5 fps. */
const BEFORE = 0.15;

/** One still per move of every chapter (`texts`, chapter 1 first), at the move's end state: just
 * before the next move of the chapter starts, or before the end of the chapter. The title card
 * gets one at 60 % of its speech. */
export function stillTimes(narration: Narration, texts: readonly ChapterText[]): Still[] {
  const rate = narration.sampleRate;
  const stills: Still[] = [];
  const title = chapterCues(narration, 0)[0];
  if (title) {
    const start = speechStart(title) / rate;
    const end = title.end_frame / rate;
    stills.push({
      name: "title",
      chapter: 0,
      cue: 0,
      place: null,
      note: "title card",
      seconds: start + 0.6 * (end - start),
    });
  }
  for (const [n, text] of texts.entries()) {
    const chapter = n + 1;
    const cues = chapterCues(narration, chapter);
    const moves = text.paragraphs.flatMap((p, k) => {
      const cue = cues[k + 1];
      if (!cue) return [];
      return p.moves.map((m) => ({ m, cue: k + 1, start: sampleAt(cue, moveStart(p, m)) / rate }));
    });
    const end = (narration.chapters[chapter]?.endFrame ?? 0) / rate;
    for (const [i, { m, cue, start }] of moves.entries()) {
      const next = moves[i + 1]?.start ?? end;
      stills.push({
        name: `L${String(m.place.line).padStart(4, "0")}`,
        chapter,
        cue,
        place: m.place,
        note: m.note,
        seconds: Math.max(start, next - BEFORE),
      });
    }
  }
  return stills;
}

/** The stills of one preview video: `seconds` from `start` (seconds from the start of the
 * narration), and at most the time of the video's last frame. `length` is the video's window in
 * seconds: `aula-render` samples `round(length * fps)` frames from it. */
export function videoStills<T extends { seconds: number }>(
  stills: readonly T[],
  start: number,
  length: number,
  fps: number,
): T[] {
  const last = Math.max(Math.round(length * fps) - 1, 0) / fps;
  return stills.map((still) => ({ ...still, seconds: Math.min(still.seconds - start, last) }));
}

// Empties `folder` (creating it) of the files that `keep` does not keep.
async function clear(
  capabilities: Capabilities<FsCapability>,
  folder: string,
  keep: (name: string) => boolean = () => false,
): Promise<void> {
  await capabilities.fs.mkdir(folder, { recursive: true });
  for (const entry of await capabilities.fs.readdir(folder, { withFileTypes: true })) {
    if (entry.isFile() && !keep(entry.name)) await capabilities.fs.rm(path.join(folder, entry.name));
  }
}

/** The PNG files of `folder`, sorted. */
async function pngs(capabilities: Capabilities<FsCapability>, folder: string): Promise<string[]> {
  if (!exists(capabilities, folder)) return [];
  return (await capabilities.fs.readdir(folder))
    .filter((n) => n.endsWith(".png"))
    .map((n) => path.join(folder, n))
    .toSorted();
}

/** Runs `task` on each item with at most `limit` at a time; `done(item, result)` runs as each
 * one finishes. Resolves when all ended; a task's error goes up as it is. */
export async function parallel<T, R>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<R>,
  done: (item: T, result: R) => void = () => undefined,
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let item = items[next++]; item !== undefined; item = items[next++]) done(item, await task(item));
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** Saves one still per `{name, seconds}` of `video` into `folder` (emptied first), `limit` at a
 * time. Returns the still paths. */
export async function grab(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  video: string,
  times: readonly { name: string; seconds: number }[],
  folder: string,
  limit: number,
): Promise<string[]> {
  await clear(capabilities, folder);
  await parallel(times, limit, async ({ name, seconds }) => {
    const png = path.join(folder, `${name}.png`);
    await ffmpeg(capabilities, ["-ss", Math.max(seconds, 0).toFixed(3), "-i", video, "-frames:v", "1", png]);
    // ffmpeg writes nothing, with no error, when the video has no frame at or after the time.
    if (!exists(capabilities, png)) {
      throw new Error(`ffmpeg wrote no still ${name}: ${video} has no frame at ${seconds.toFixed(3)} s`);
    }
  });
  return pngs(capabilities, folder);
}

/** Writes `sheet-NN.jpg` files that tile `frames` `cols`×`rows` with their names into `folder`
 * (old sheets removed); returns their paths. */
export async function tile(
  capabilities: Capabilities<FsCapability | RenderCapability>,
  frames: readonly string[],
  folder: string,
  cols: number,
  rows: number,
): Promise<string[]> {
  await clear(capabilities, folder, (name) => !(name.startsWith("sheet-") && name.endsWith(".jpg")));
  if (frames.length === 0) return [];
  return capabilities.render.sheets(frames, folder, cols, rows);
}

/** Stills every half second into `folder` (emptied first), named by chapter time `t<s>s.png`
 * from `offset`, with 4×4 sheets. `window` is `[start, length]` seconds of `video`. Move stills
 * miss defects mid-motion and the final state, so reviews also look at these. Returns the
 * sheet paths. */
export async function motion(
  capabilities: Capabilities<FsCapability | RenderCapability | SpawnCapability>,
  video: string,
  folder: string,
  offset: number,
  window: readonly [number, number] | null = null,
): Promise<string[]> {
  await clear(capabilities, folder);
  const args = window ? ["-ss", window[0].toFixed(3), "-t", window[1].toFixed(3)] : [];
  await ffmpeg(capabilities, [...args, "-i", video, "-vf", "fps=2", path.join(folder, "%04d.png")]);
  for (const file of await pngs(capabilities, folder)) {
    const number = Number(path.basename(file, ".png")) || 1;
    const seconds = offset + (number - 1) / 2;
    await capabilities.fs.rename(file, path.join(folder, `t${seconds.toFixed(1).padStart(5, "0")}s.png`));
  }
  return tile(capabilities, await pngs(capabilities, folder), folder, 4, 4);
}
