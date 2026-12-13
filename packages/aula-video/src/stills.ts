// Review stills: one at each move (named by its chapter line), at the frames that the engine
// gives.

import { FPS } from "@beff/aula-core/run";
import {
  paragraphFrames,
  type ChapterText,
  type Embed,
  type Location,
  type Narration,
  type PlayedEmbed,
} from "@beff/aula-core/text";

/** One review still. */
export interface Still {
  /** `L<line>`, the line of the move in its chapter module (`title` for the title card). */
  name: string;
  /** The local cue: 0 the heading, n paragraph n. */
  cue: number;
  /** The move's `show` line. */
  place: Location | null | undefined;
  note: string;
  /** The frame of the chapter's scene (0 the chapter's first) of the still. */
  frame: number;
  /** For the still of an `embed` item: the clip that plays, and its length. The picture is the
   * held frame, with the image of the sound over it, or a card for a video. */
  embed?: { path: string; image: string | undefined | null; kind: Embed["kind"]; length: string } | null | undefined;
}

/** The length of a clip of `frames` frames, as the script and the timeline print it. */
export const clipLength = (frames: number): string => `${(frames / FPS).toFixed(1)} s`;

/** The stills of a chapter with narration `narration`, text `text` (null for the title card)
 * and `frames` frames of its scene. `starts` is the frame where each move started in the drawing
 * (`ChapterRun.moves`). A move's still is its end state: the last frame before the next move of
 * the chapter starts, or the last frame of the chapter. The title card gets one at 60 % of its
 * frames, while the title is big. Each `embed` item, in `embeds` (`ChapterRun.embeds`: the clips
 * that play, in the order of the timeline), gets one too, at the first frame of its clip. */
export function stillsOf(
  narration: Narration,
  text: ChapterText | null | undefined,
  frames: number,
  starts: readonly number[],
  embeds: readonly PlayedEmbed[] = [],
): Still[] {
  if (text == null) {
    return [{ name: "title", cue: 0, place: null, note: "title card", frame: Math.floor(0.6 * frames) }];
  }
  const narrated = paragraphFrames(narration, text).length;
  const entries = text.paragraphs.slice(0, narrated).flatMap((p, k) => p.moves.map((move) => ({ cue: k + 1, move })));
  const moves = entries.flatMap((entry, i) => {
    const start = starts[i];
    return start == null ? [] : [{ ...entry, start }];
  });
  const ofMoves = moves.flatMap(({ start, cue, move }, i): Still[] => {
    const next = moves[i + 1]?.start ?? frames;
    const name = `L${String(move.place.line).padStart(4, "0")}`;
    return [{ name, cue, place: move.place, note: move.note, frame: Math.max(start, next - 1) }];
  });
  const clips = text.paragraphs.flatMap((p, k) => p.embeds.map((embed) => ({ embed, cue: k + 1 })));
  const ofEmbeds = clips.flatMap(({ embed, cue }, i): Still[] => {
    const played = embeds[i];
    if (played == null) return [];
    const frame = Math.min(Math.round((played.start / narration.sampleRate) * FPS), Math.max(frames - 1, 0));
    const name = `E${String(embed.place?.line ?? 0).padStart(4, "0")}`;
    const note = `embed: ${embed.note}`;
    const length = clipLength(played.frames);
    const clip = { path: played.path, image: played.image, kind: played.kind, length };
    return [{ name, cue, place: embed.place ?? null, note, frame, embed: clip }];
  });
  return [...ofMoves, ...ofEmbeds].toSorted((a, b) => a.frame - b.frame);
}

/** The frame of the still of paragraph `cue` (1 is the first) of a chapter (#1262, #1265): the
 * last frame that shows only this paragraph's completed picture — after its last move has ended
 * and before the next move starts. `paragraphWindow` ends at the next paragraph's start (its cue,
 * or its first move when a lead starts that move before the cue: a J-cut), and the frame is also
 * clamped before that first move's start (`starts`, counted over the paragraphs before it) even
 * when the window ends later. The clamp matters when the next move starts during this paragraph's
 * last cue (its lead overlaps the end of the paragraph) or is clamped to the end of this
 * paragraph's last move: excluding the next move wins over completing this one, because a still
 * that shows the next move's first frames (an outline just starting, a tick) does not show this
 * paragraph. The last paragraph's still is the last frame of the chapter. A paragraph with no
 * move shows its held picture at that frame. */
export function paragraphStillFrame(
  narration: Narration,
  text: ChapterText,
  cue: number,
  frames: number,
  starts: readonly number[],
): number {
  const [, to] = paragraphWindow(narration, text, cue, frames, starts);
  const beforeNext = text.paragraphs.slice(0, cue).reduce((n, p) => n + p.moves.length, 0);
  const nextStart = text.paragraphs[cue]?.moves.length === 0 ? undefined : starts[beforeNext];
  return Math.max(0, Math.min(to - 1, ...(nextStart == null ? [] : [nextStart - 1])));
}

/** The still of each narrated paragraph of a chapter (#1265): its cue (1 is the first paragraph)
 * and the frame of `paragraphStillFrame`. */
export function paragraphStillFrames(
  narration: Narration,
  text: ChapterText,
  frames: number,
  starts: readonly number[],
): { cue: number; frame: number }[] {
  return Array.from({ length: paragraphFrames(narration, text).length }, (_, at) => ({
    cue: at + 1,
    frame: paragraphStillFrame(narration, text, at + 1, frames, starts),
  }));
}

/** The frames `[from, to)` of the scene of paragraph `cue` (1 is the first) of a chapter: from its
 * start to the start of the next paragraph, or to the end of the chapter (`frames`). A paragraph
 * starts at its cue, or at its first move when the lead of the move starts it earlier (`starts`:
 * the frame where each move started, `ChapterRun.moves`). */
export function paragraphWindow(
  narration: Narration,
  text: ChapterText,
  cue: number,
  frames: number,
  starts: readonly number[],
): [number, number] {
  const cues = paragraphFrames(narration, text);
  const startOf = (k: number): number | undefined | null => {
    const at = cues[k];
    if (at == null) return undefined;
    const before = text.paragraphs.slice(0, k).reduce((n, p) => n + p.moves.length, 0);
    const first = text.paragraphs[k]?.moves.length === 0 ? undefined : starts[before];
    return Math.min(at, first ?? at);
  };
  const start = startOf(cue - 1);
  if (start == null) throw new Error(`paragraph ${String(cue)} is not narrated`);
  return [start, startOf(cue) ?? frames];
}
