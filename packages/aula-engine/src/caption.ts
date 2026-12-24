// The caption at a second: the one TypeScript rule of the captions (ADR 14). The engine makes the
// blocks (`video-chapter.captions`, crates/aula-engine/src/caption.rs); the player's caption line
// and its transcript find the block and the word at the clock with this.
import type { CaptionBlock } from "./generated/interfaces/aula-engine-engine.js";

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
