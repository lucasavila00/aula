// A caption block of the page, and the caption at a second: the one TypeScript rule of the captions (ADR 13).
// crates/aula-caption makes the blocks; the player's caption line and its transcript find the block and the word at the
// clock with this.
import type { Time } from "./saved-video.ts";

/** A caption block: its start and end, its one or two lines, and its words with the start of the speech of each one (none in
 * an estimate). The sampler draws it from `shape`. */
export interface CaptionBlock {
  start: Time;
  end: Time;
  lines: string[];
  words: { text: string; start?: Time | null | undefined }[];
  shape: Int32Array;
}

/** The block of `blocks` at video second `seconds`, and its word there: the last one that starts
 * at or before it (-1 before its first word, or in an estimate, whose words have no start). Null
 * between two blocks. */
export function captionAt(
  blocks: readonly Pick<CaptionBlock, "start" | "end" | "words">[],
  seconds: number,
): { block: number; word: number } | null | undefined {
  const block = blocks.findIndex((b) => b.start.seconds <= seconds && seconds < b.end.seconds);
  if (block < 0) return null;
  const word = blocks[block]?.words.findLastIndex((w) => w.start != null && w.start.seconds <= seconds) ?? -1;
  return { block, word };
}
