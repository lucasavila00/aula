// How the tests of this package read the speech of a chapter.
import type { NarratedChapter } from "aula-engine/test";

/** The speech of each cue of `chapter` at its place in its narration (`speechStart`), with
 * silence between: the audio of a chapter with no wait, no clip and no music, at full level. */
export function spokenSamples(chapter: NarratedChapter): Float32Array {
  const samples = new Float32Array(chapter.narration.end);
  for (const [i, cue] of chapter.narration.cues.entries())
    samples.set(chapter.speeches[i]?.samples ?? [], cue.speechStart);
  return samples;
}
