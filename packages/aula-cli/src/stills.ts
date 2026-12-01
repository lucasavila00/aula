// Review stills: one at each move (named by its chapter line), at the frames that the engine
// gives.

import type { Capabilities } from "@beff/diy";

import type { ChapterText, Location, Narration } from "@beff/aula/text";
import type { EngineCapability } from "./capabilities.ts";

/** Frames per second of the Lottie files. */
export const LOTTIE_FPS = 15;

/** One review still. */
export interface Still {
  /** `L<line>`, the line of the move in its chapter module (`title` for the title card). */
  name: string;
  /** The local cue: 0 the heading, n paragraph n. */
  cue: number;
  /** The move's `show` line. */
  place: Location | null;
  note: string;
  /** The chapter's Lottie frame (0 the chapter's first) of the still. */
  frame: number;
}

/** The stills of chapter `index`, which has the text `text` (null for the title card) and
 * `frames` Lottie frames. A move's still is its end state: the last frame before the next move of
 * the chapter starts, or the last frame of the chapter. The title card gets one at 60 % of its
 * frames, while the title is big. */
export function stillsOf(
  capabilities: Capabilities<EngineCapability>,
  narration: Narration,
  index: number,
  text: ChapterText | null,
  frames: number,
): Still[] {
  if (text === null) {
    return [{ name: "title", cue: 0, place: null, note: "title card", frame: Math.floor(0.6 * frames) }];
  }
  const paragraphs = capabilities.engine.moveFrames(narration, index, text);
  const moves = paragraphs.flatMap((p, k) =>
    Array.from(p.moves, (start, i) => ({ start, cue: k + 1, move: text.paragraphs[k]?.moves[i] })),
  );
  return moves.flatMap(({ start, cue, move }, i) => {
    if (move === undefined) return [];
    const next = moves[i + 1]?.start ?? frames;
    const name = `L${String(move.place.line).padStart(4, "0")}`;
    return [{ name, cue, place: move.place, note: move.note, frame: Math.max(start, next - 1) }];
  });
}

/** The Lottie frames `[from, to)` of paragraph `cue` (1 is the first) of chapter `index`: from
 * its start to the start of the next paragraph, or to the end of the chapter (`frames`). */
export function paragraphWindow(
  capabilities: Capabilities<EngineCapability>,
  narration: Narration,
  index: number,
  text: ChapterText,
  cue: number,
  frames: number,
): [number, number] {
  const paragraphs = capabilities.engine.moveFrames(narration, index, text);
  const start = paragraphs[cue - 1]?.start;
  if (start === undefined) throw new Error(`paragraph ${String(cue)} of chapter ${String(index)} is not narrated`);
  return [start, paragraphs[cue]?.start ?? frames];
}

/** Runs `task` on each item with at most `limit` at a time. Resolves when all ended; a task's
 * error goes up as it is. */
export async function parallel<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    for (let item = items[next++]; item !== undefined; item = items[next++]) await task(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
